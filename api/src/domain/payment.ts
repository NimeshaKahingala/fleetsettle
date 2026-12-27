import { newId, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { Tx, Writer } from "../db/client.js";
import { isPeriodClosedViolation, isUniqueViolation } from "../db/pg-error.js";
import { PeriodClosedError } from "../errors/app-error.js";
import { resolvePeriodLinkage } from "../queries/accounting-period.js";
import {
  findOutstandingObligationsForParty,
  updateObligationSettled,
} from "../queries/obligation.js";
import {
  findPaymentAllocationsForPayment,
  findPaymentByRequestKey,
  insertPayment,
  insertPaymentAllocation,
} from "../queries/payment.js";
import { computeAllocationStep } from "./obligation-status.js";

export interface RecordPaymentInput {
  businessId: string;
  /**
   * F-2.2 (`received`, the original and still-default shape) or F-6.1
   * (`paid` — GAP-63: "pay the driver" has no trip-fee-specific path,
   * only this generic one, "categorised for what it is"). Both share one
   * table, one allocation routine and one `direction` CHECK (DM §10.2) —
   * only which obligation direction it settles differs.
   */
  direction: "received" | "paid";
  partyType: "customer" | "driver" | "partner";
  partyId: string;
  amountMinor: Minor;
  occurredOn: BusinessDate;
  userId: string;
  /**
   * GAP-274/GAP-271: the client's idempotency key for this collection. When a
   * second request carries the same key (a double-tap, or a retry after a
   * lost reply), the insert hits `payment_request_key_key` (migration 0043)
   * and this function returns the first payment's own result rather than
   * minting a second — the constraint is the guard, not a pre-check.
   */
  requestKey?: string;
}

export interface PaymentAllocationResult {
  obligationId: string;
  amountMinor: Minor;
}

export interface RecordedPayment {
  paymentId: string;
  allocations: PaymentAllocationResult[];
  unallocatedMinor: Minor;
}

/**
 * F-2.2/UC-11 and F-6.1/UC-50, one transaction: a `payment` plus its
 * `payment_allocation` rows, oldest-`due_on`-first (§6.5) — "two months
 * together, oldest first with a preview" is exactly this allocation, run
 * for real rather than only previewed. `direction` decides which of a
 * party's two obligation directions this settles — never both in one call,
 * which is what `createOffset` (F-6.4/W-2/INV-3) exists for instead.
 *
 * A surplus beyond every outstanding due is F-2.2's "overpayment held as
 * customer credit" (or, on the `paid` side, F-6.1's "goodwill/retainer with
 * no trip attached") — returned as `unallocatedMinor` rather than silently
 * dropped, though applying it forward against a future due is not wired yet
 * (recorded here rather than silently skipped, matching P4's convention).
 */
export async function recordPayment(
  writer: Writer,
  input: RecordPaymentInput,
): Promise<RecordedPayment> {
  try {
    return await writer.transaction(async (tx) => {
      const linkage = await resolvePeriodLinkage(tx, input.businessId, input.occurredOn);
      if (!linkage)
        throw new PeriodClosedError("No accounting period covers this business date yet");

      const paymentId = newId();
      await insertPayment(tx, {
        id: paymentId,
        businessId: input.businessId,
        direction: input.direction,
        partyType: input.partyType,
        ...(input.partyType === "customer" ? { partyCustomerId: input.partyId } : {}),
        ...(input.partyType === "driver" ? { partyDriverId: input.partyId } : {}),
        ...(input.partyType === "partner" ? { partyUserId: input.partyId } : {}),
        amountMinor: input.amountMinor,
        occurredOn: input.occurredOn,
        handledByUserId: input.userId,
        createdBy: input.userId,
        postedPeriodId: linkage.postedPeriodId,
        ...(linkage.belongsToPeriodId !== null
          ? { belongsToPeriodId: linkage.belongsToPeriodId }
          : {}),
        ...(input.requestKey !== undefined ? { requestKey: input.requestKey } : {}),
      });

      const { allocations, remaining } = await allocateAgainstOldest(
        tx,
        paymentId,
        input.businessId,
        input.partyType,
        input.partyId,
        input.direction === "received" ? "owed_to_us" : "owed_by_us",
        input.occurredOn,
        input.amountMinor,
      );

      return { paymentId, allocations, unallocatedMinor: remaining };
    });
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    // GAP-274/GAP-271: the same key already minted a payment — a double-tap or
    // a retry after a lost reply. Return that first payment's own result as
    // success rather than a second row or an error the user sees. The
    // violation only reaches here once the first transaction has committed
    // (Postgres blocks the duplicate insert until then), so the lookup always
    // finds it. CLAUDE.md → Writes: idempotency lives in the constraint.
    if (input.requestKey !== undefined && isUniqueViolation(err, "payment_request_key_key")) {
      const existing = await recordedPaymentForRequestKey(
        writer,
        input.businessId,
        input.requestKey,
      );
      if (existing) return existing;
    }
    throw err;
  }
}

/**
 * GAP-274: rebuild the `RecordedPayment` the first call returned, from the row
 * a duplicate request collided with. `findPaymentAllocationsForPayment`
 * returns live allocations newest-first; reversed here to the oldest-first
 * order the original response carried (§6.5). `unallocatedMinor` is the same
 * surplus-held-as-credit figure (DM §10.2: `amount_minor − Σ allocations`).
 */
async function recordedPaymentForRequestKey(
  writer: Writer,
  businessId: string,
  requestKey: string,
): Promise<RecordedPayment | undefined> {
  const existing = await findPaymentByRequestKey(writer, businessId, requestKey);
  if (!existing) return undefined;

  const rows = await findPaymentAllocationsForPayment(writer, existing.id);
  const allocations: PaymentAllocationResult[] = rows
    .slice()
    .reverse()
    .map((row) => ({ obligationId: row.obligationId, amountMinor: row.amountMinor as Minor }));
  const allocated = allocations.reduce((sum, a) => sum + a.amountMinor, 0n);

  return {
    paymentId: existing.id,
    allocations,
    unallocatedMinor: (existing.amountMinor - allocated) as Minor,
  };
}

async function allocateAgainstOldest(
  tx: Tx,
  paymentId: string,
  businessId: string,
  partyType: "customer" | "driver" | "partner",
  partyId: string,
  obligationDirection: "owed_to_us" | "owed_by_us",
  occurredOn: BusinessDate,
  amountMinor: Minor,
): Promise<{ allocations: PaymentAllocationResult[]; remaining: Minor }> {
  // GAP-5a: locked for the rest of this transaction — two concurrent
  // payments settling the same party's obligations must not both read the
  // same pre-write settledMinor and lose one of their updates.
  const obligations = await findOutstandingObligationsForParty(
    tx,
    businessId,
    partyType,
    partyId,
    obligationDirection,
    true,
  );

  const allocations: PaymentAllocationResult[] = [];
  let remaining: bigint = amountMinor;
  for (const ob of obligations) {
    if (remaining <= 0n) break;
    const step = computeAllocationStep(ob, remaining);
    if (!step) continue;
    const { takeMinor: take, newSettledMinor: newSettled, status } = step;

    await updateObligationSettled(tx, businessId, ob.id, { settledMinor: newSettled, status });
    await insertPaymentAllocation(tx, {
      id: newId(),
      paymentId,
      obligationId: ob.id,
      amountMinor: take,
      allocatedOn: occurredOn,
    });

    allocations.push({ obligationId: ob.id, amountMinor: take as Minor });
    remaining -= take;
  }

  return { allocations, remaining: remaining as Minor };
}
