import { newId, type BusinessDate } from "@fleetsettle/shared";
import { and, asc, eq, isNull, ne, notExists } from "drizzle-orm";
import type { Tx } from "../db/client.js";
import { payment, writeOffRecovery } from "../db/schema.js";
import {
  findPaymentAllocationsForObligation,
  insertPaymentAllocation,
  sumCreditOnPayments,
  voidPaymentAllocation,
  type PaymentAllocationWithPaymentRow,
} from "../queries/payment.js";
import {
  findOutstandingObligationsForParty,
  updateObligationSettled,
} from "../queries/obligation.js";
import { computeObligationStatus, stillOwed } from "./obligation-status.js";

/**
 * GAP-5b: on-write forward allocation. F-2.2/F-4.5 already describe an
 * unallocated payment surplus as "credit against the next due" — DM §10.2's
 * own convention, checked at Wave 1 and found already correct in shape,
 * only never actually applied by anything. This is that application,
 * called once, synchronously, from every `insertObligation` call site
 * (CLAUDE.md's "no cron is a prerequisite for a user action" — the same
 * reasoning D-9 already applies to the daily-lease horizon and D-13 to a
 * trip's hold expiry): the moment a new obligation exists for a party who
 * already has unapplied credit in the matching direction, it is settled
 * from that credit before anyone has to notice the credit was sitting
 * there and re-enter a payment for what was already collected.
 *
 * Locks every candidate payment row `FOR UPDATE` before reading its own
 * remaining credit (`amount_minor - SUM(live payment_allocation)`) — the
 * same GAP-5a shape, aimed the other way: two obligations racing to draw
 * on the same party's credit must serialise on the payment rows, not the
 * obligation rows this time, since a payment is the shared resource here.
 * `UNIQUE (payment_id, obligation_id)` (partial, `voided_at IS NULL`) is
 * the idempotency backstop, not the concurrency control — the lock is.
 *
 * Never a table it cannot draw on: `direction` must match exactly
 * (`received` credit only settles an `owed_to_us` obligation, `paid`
 * credit only an `owed_by_us` one) — the same pairing `recordPayment`
 * itself already enforces at the point a payment is taken.
 *
 * `outstandingMinor` is what is left to draw credit against — not always
 * the obligation's own `amount_minor`. `confirmDay`'s own daily-amount
 * obligation is the one call site that already settles part of itself at
 * creation (a driver's cash handed over on the spot, `settledMinor` set
 * directly, never 0); `alreadySettledMinor` carries that figure through so
 * the final `settledMinor` this function writes adds to it rather than
 * overwriting it, and `computeObligationStatus` sees the obligation's real
 * total (`outstandingMinor + alreadySettledMinor`, waivedMinor always 0 at
 * every call site this function is used from), not just the remainder.
 */
export interface CreditForwardResult {
  settledMinor: bigint;
  // "written_off" is unreachable here in practice — every call site passes
  // a brand-new obligation, never one carrying prior write-off history —
  // but computeObligationStatus's return type is unconditional, not
  // value-dependent, so this stays honest to it rather than narrowed by a cast.
  status: "pending" | "part_paid" | "paid" | "waived" | "written_off";
}

export async function applyCreditForward(
  tx: Tx,
  businessId: string,
  partyType: "customer" | "driver" | "partner",
  partyId: string,
  obligationDirection: "owed_to_us" | "owed_by_us",
  obligationId: string,
  outstandingMinor: bigint,
  allocatedOn: BusinessDate,
  alreadySettledMinor = 0n,
): Promise<CreditForwardResult> {
  const noCredit = {
    settledMinor: alreadySettledMinor,
    status: computeObligationStatus(
      outstandingMinor + alreadySettledMinor,
      alreadySettledMinor,
      0n,
    ),
  } as const;
  if (outstandingMinor <= 0n) return noCredit;

  const candidates = await lockCredit(tx, businessId, partyType, partyId, obligationDirection);
  const drawnFromCredit = await drawCredit(
    tx,
    candidates,
    obligationId,
    outstandingMinor,
    allocatedOn,
  );
  if (drawnFromCredit === 0n) return noCredit;

  const settledMinor = alreadySettledMinor + drawnFromCredit;
  const amountMinor = outstandingMinor + alreadySettledMinor;
  const status = computeObligationStatus(amountMinor, settledMinor, 0n);
  await updateObligationSettled(tx, businessId, obligationId, { settledMinor, status });
  return { settledMinor, status };
}

/**
 * Every payment this party's credit can be on, locked, oldest first. The one
 * answer to whose money may pay a due.
 *
 * INV-15: money back on a written-off debt is not on it. That payment settles no
 * due, so it looks like a surplus, but it pays for a loss already taken: spent
 * here as well, it would clear a second debt nobody paid.
 */
export async function lockCredit(
  tx: Tx,
  businessId: string,
  partyType: "customer" | "driver" | "partner",
  partyId: string,
  obligationDirection: "owed_to_us" | "owed_by_us",
): Promise<string[]> {
  const paymentDirection = obligationDirection === "owed_to_us" ? "received" : "paid";
  const partyColumn =
    partyType === "customer"
      ? payment.partyCustomerId
      : partyType === "driver"
        ? payment.partyDriverId
        : payment.partyUserId;

  const rows = await tx
    .select({ id: payment.id })
    .from(payment)
    .where(
      and(
        eq(payment.businessId, businessId),
        eq(payment.partyType, partyType),
        eq(partyColumn, partyId),
        eq(payment.direction, paymentDirection),
        // M-7: 'corrected' still carries real, drawable surplus — amount_minor
        // already holds the true remaining figure (DM §10.2/§14). Only
        // 'reversed' means none of this payment counts any more.
        ne(payment.status, "reversed"),
        notExists(
          tx
            .select({ id: writeOffRecovery.id })
            .from(writeOffRecovery)
            .where(
              and(eq(writeOffRecovery.paymentId, payment.id), isNull(writeOffRecovery.voidedAt)),
            ),
        ),
      ),
    )
    .orderBy(asc(payment.occurredOn), asc(payment.id))
    .for("update");
  return rows.map((row) => row.id);
}

/**
 * Pays as much of one due as these payments have credit for, and answers how
 * much that was. A payment has one live allocation per due
 * (`payment_allocation_live_pair`), so when one of them already pays part of this
 * due, that row is voided and a new one says the total (W-50). `already` is those
 * rows, and what their voiding is put down to.
 */
async function drawCredit(
  tx: Tx,
  candidates: string[],
  obligationId: string,
  outstandingMinor: bigint,
  allocatedOn: BusinessDate,
  already?: { rows: PaymentAllocationWithPaymentRow[]; reason: string; userId: string },
): Promise<bigint> {
  let remaining = outstandingMinor;
  for (const paymentId of candidates) {
    if (remaining <= 0n) break;

    const creditMinor = await sumCreditOnPayments(tx, [paymentId]);
    if (creditMinor <= 0n) continue;

    const take = remaining < creditMinor ? remaining : creditMinor;
    let amountMinor = take;
    const before = already?.rows.find((row) => row.paymentId === paymentId);
    if (already !== undefined && before !== undefined) {
      await voidPaymentAllocation(tx, before.id, {
        voidedReason: already.reason,
        voidedBy: already.userId,
      });
      amountMinor += before.amountMinor;
    }
    await insertPaymentAllocation(tx, {
      id: newId(),
      paymentId,
      obligationId,
      amountMinor,
      allocatedOn,
    });
    remaining -= take;
  }
  return outstandingMinor - remaining;
}

/**
 * F-2.6, GAP-310: a close can put a customer in credit while they still owe. No
 * new due will come to use it, so it is put against what they owe now: the same
 * credit, and the same dues it would have paid had it been there when each was
 * raised. That is every due of this customer, on any rental or trip, oldest
 * first, as a payment handed over today would pay them (F-2.2).
 */
export async function applyCreditToUnpaid(
  tx: Tx,
  input: {
    businessId: string;
    customerId: string;
    allocatedOn: BusinessDate;
    /** Kept on an earlier part payment that this one adds to. */
    reason: string;
    userId: string;
  },
): Promise<{ usedMinor: bigint; leftMinor: bigint }> {
  const { businessId, customerId } = input;
  const payments = await lockCredit(tx, businessId, "customer", customerId, "owed_to_us");
  const unpaid = await findOutstandingObligationsForParty(
    tx,
    businessId,
    "customer",
    customerId,
    "owed_to_us",
    true,
  );
  let usedMinor = 0n;
  for (const due of unpaid) {
    const drawn = await drawCredit(tx, payments, due.id, stillOwed(due), input.allocatedOn, {
      rows: await findPaymentAllocationsForObligation(tx, due.id),
      reason: input.reason,
      userId: input.userId,
    });
    if (drawn === 0n) continue;
    const settledMinor = due.settledMinor + drawn;
    await updateObligationSettled(tx, businessId, due.id, {
      settledMinor,
      status: computeObligationStatus(
        due.amountMinor,
        settledMinor,
        due.waivedMinor,
        due.writtenOffMinor,
      ),
    });
    usedMinor += drawn;
  }
  return { usedMinor, leftMinor: await sumCreditOnPayments(tx, payments) };
}
