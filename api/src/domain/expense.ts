import { newId, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { BorneBy, ExpenseCategory, OdometerSource } from "@fleetsettle/shared/schemas";
import type { Reader, Writer } from "../db/client.js";
import { findActiveLeaseForVehicle } from "../queries/lease.js";
import { findCurrentDailyLeaseForVehicle } from "../queries/dailyLease.js";
import { cardThatRan, listLiveCardsForVehicle } from "../queries/day-record.js";
import { resolvePeriodLinkage, type PeriodLinkage } from "../queries/accounting-period.js";
import {
  findExpenseByRequestKey,
  findExpenseForBusiness,
  insertExpense,
  voidExpenseRow,
  type NewExpense,
} from "../queries/expense.js";
import { insertOdometerReading } from "../queries/odometer-reading.js";
import { findVehicleArrangementAsOf } from "../queries/vehicle.js";
import { insertAttachment, listLiveAttachmentsForCopy } from "../queries/attachment.js";
import { findLiveLoanPaymentByExpenseId } from "../queries/vehicle-loan.js";
import { assertSameEntry, noChecks, saveOnce } from "./request-key.js";
import { isPeriodClosedViolation, isUniqueViolation } from "../db/pg-error.js";
import {
  ExpenseAlreadyVoidedError,
  NotFoundError,
  PeriodClosedError,
  ReplacesTargetAlreadyReplacedError,
  ReplacesTargetNotVoidedError,
  ValidationError,
  VoidBlockedError,
} from "../errors/app-error.js";

/**
 * UC §6.7's default-owner matrix: every cost has a default, derived from the
 * category and the vehicle's arrangement, never asked (W-7). `driver cost`
 * has no row here — arrangement B's driver cost is the daily lease amount
 * itself (P3's `day_record`/`obligation`), never an `expense` category.
 * Categories the matrix is silent on (crew_food, permits, office, legal,
 * messaging, other) default to `us`, the same as the matrix's own overhead
 * rows (tyres/servicing/repairs/insurance/licence).
 */
const BORNE_BY_MATRIX: Partial<Record<ExpenseCategory, Record<"A" | "B" | "C", BorneBy>>> = {
  fuel: { A: "customer", B: "driver", C: "us" },
  tolls: { A: "customer", B: "driver", C: "us" },
  fines: { A: "customer", B: "driver", C: "us" },
  cleaning: { A: "customer", B: "us", C: "us" },
};

export interface ResolvedBorneBy {
  borneBy: BorneBy;
  borneByDriverId?: string;
  borneByCustomerId?: string;
}

/**
 * §6.7's matrix, resolved against the vehicle's arrangement **as of
 * `spentOn`** (GAP-56) — U-8 makes catch-up the ordinary case, not the
 * exception, so a fuel fill entered days or weeks late must resolve against
 * who held the vehicle *then*, not whoever holds it today. Fixes a real
 * money bug: reachable with one lease and no arrangement change at all — a
 * cost dated before a new customer's lease started, entered after it did,
 * was previously assigned to that new customer.
 *
 * "Customer's while he has it, ours between rentals" (cleaning, §6.7) is the
 * general fallback applied to every category defaulting to `customer`/`driver`:
 * no active lease or daily lease as of `spentOn` to name means nobody held
 * the vehicle then, so the cost can only sensibly default to `us`.
 *
 * GAP-314: a day the vehicle ran is the driver's it was recorded for, even
 * when a driver change dated back has since moved the lease's end before it
 * (F-4.7). Only a day that did not run, or is not recorded, is asked of the
 * daily leases' own dates.
 */
export async function resolveBorneByDefault(
  reader: Reader,
  businessId: string,
  vehicleId: string,
  category: ExpenseCategory,
  spentOn: BusinessDate,
): Promise<ResolvedBorneBy> {
  const arrangement = await findVehicleArrangementAsOf(reader, vehicleId, spentOn);
  const row = arrangement ? BORNE_BY_MATRIX[category]?.[arrangement] : undefined;
  if (row === undefined || row === "us") return { borneBy: "us" };

  if (row === "customer") {
    const active = await findActiveLeaseForVehicle(reader, vehicleId, spentOn);
    if (!active) return { borneBy: "us" };
    return { borneBy: "customer", borneByCustomerId: active.customerId };
  }

  const cards = await listLiveCardsForVehicle(reader, businessId, vehicleId, spentOn, spentOn);
  const current =
    cardThatRan(cards) ?? (await findCurrentDailyLeaseForVehicle(reader, vehicleId, spentOn));
  if (!current) return { borneBy: "us" };
  return { borneBy: "driver", borneByDriverId: current.driverId };
}

export interface CreateExpenseInput {
  businessId: string;
  vehicleId?: string;
  tripId?: string;
  incidentId?: string;
  category: ExpenseCategory;
  amountMinor: Minor;
  spentOn: BusinessDate;
  borneBy: BorneBy;
  borneByDriverId?: string;
  borneByCustomerId?: string;
  /** The person did not say who bears it and the three above are the server's answer. A repeat has to leave it out too; what the answer would be by then is not compared. */
  borneByAssumed?: true;
  paidByUserId: string;
  /**
   * GAP-207/NM-5: the real authenticated actor, and a third fact distinct
   * from the two W-48 already insists on keeping apart. `borne_by` is whose
   * cost it ultimately is; `paid_by` (`paidByUserId`) is whose pocket the
   * cash actually came from — two independent fields, not two halves of one,
   * which is the whole point of W-48's manager-buys-the-driver's-fuel case.
   * `actorUserId` is neither: it is who typed the record in, which
   * `expense.created_by` records for the audit trail (F-8.6). Collapsing it
   * into `paidByUserId` let a record appear to have been entered by someone
   * who never touched the request.
   */
  actorUserId: string;
  litres?: number;
  odometerReadingKm?: number;
  odometerSource?: OdometerSource;
  note?: string;
  replacesId?: string;
  /** GAP-274: a repeat with the same key returns the first expense (migration 0043). */
  requestKey?: string;
}

export interface CreatedExpense {
  expenseId: string;
  odometerReadingId: string | null;
  /** As saved, which for a repeat need not be what would be worked out now. */
  borneBy: BorneBy;
  borneByDriverId: string | null;
  borneByCustomerId: string | null;
}

/**
 * F-3.1/F-3.2/F-3.3, UC-60/UC-66/UC-72. A single insert — `expense` needs no
 * partner obligation from this phase: `paid_by_user_id` not being "the
 * business's own cash" is what should increase what the business owes that
 * partner (F-3.1's "no extra step"), but partner current accounts are P7's
 * table, not yet built. Recorded here rather than silently assumed.
 *
 * GAP-60/D-16: `replacesId`, when set, is F-8.5's "replace" half — void the
 * mistake, then record the correct one through this same endpoint, naming
 * what it corrects. The target must belong to this business and already be
 * voided (checked before the insert, in the same transaction the period
 * check already opened); the partial unique index on `replaces_id`
 * (migration 0025) is the constraint that stops a second reply pointing at
 * the same voided row, the same "constraint, not code" shape every other
 * race guard in this file's neighbours already uses.
 *
 * GAP-30/F-3.3: `odometerReadingKm`/`odometerSource`, when both given,
 * write a real `odometer_reading` row in the same transaction rather than
 * only on the expense (INV-19/W-18 — a reading always carries its source),
 * the identical shape `bookTrip`'s opening reading and `startLease`'s
 * handover reading already use. The wire schema's own refine guarantees
 * `vehicleId` is present whenever a reading is; `expense.odometer_reading_id`
 * is what `listUsBoughtFuelFills` (queries/reports.ts, UC-72) has been
 * reading with nothing ever writing it.
 */
/**
 * `createExpense` and `replaceExpense` both build the identical `NewExpense`
 * values, differing only in the new row's own id and its `replacesId` (from
 * the body on create, optional; always the corrected row's own id on
 * replace) — extracted so the field list can't drift between the two
 * insert sites the way a hand-maintained list elsewhere in this schema
 * already has once (CLAUDE.md → Writes).
 */
function buildNewExpenseValues(
  id: string,
  input: {
    businessId: string;
    vehicleId?: string;
    tripId?: string;
    incidentId?: string;
    category: ExpenseCategory;
    amountMinor: Minor;
    spentOn: BusinessDate;
    borneBy: BorneBy;
    borneByDriverId?: string;
    borneByCustomerId?: string;
    paidByUserId: string;
    litres?: number;
    note?: string;
    actorUserId: string;
  },
  linkage: PeriodLinkage,
  odometerReadingId: string | undefined,
  replacesId: string | undefined,
  requestKey: string | undefined,
): NewExpense {
  return {
    id,
    businessId: input.businessId,
    ...(input.vehicleId !== undefined ? { vehicleId: input.vehicleId } : {}),
    ...(input.tripId !== undefined ? { tripId: input.tripId } : {}),
    ...(input.incidentId !== undefined ? { incidentId: input.incidentId } : {}),
    category: input.category,
    amountMinor: input.amountMinor,
    spentOn: input.spentOn,
    borneBy: input.borneBy,
    ...(input.borneByDriverId !== undefined ? { borneByDriverId: input.borneByDriverId } : {}),
    ...(input.borneByCustomerId !== undefined
      ? { borneByCustomerId: input.borneByCustomerId }
      : {}),
    paidByUserId: input.paidByUserId,
    ...(input.litres !== undefined ? { litres: input.litres } : {}),
    ...(odometerReadingId !== undefined ? { odometerReadingId } : {}),
    ...(input.note !== undefined ? { note: input.note } : {}),
    postedPeriodId: linkage.postedPeriodId,
    ...(linkage.belongsToPeriodId !== null ? { belongsToPeriodId: linkage.belongsToPeriodId } : {}),
    createdBy: input.actorUserId,
    ...(replacesId !== undefined ? { replacesId } : {}),
    ...(requestKey !== undefined ? { requestKey } : {}),
  };
}

/** GAP-274: what the first request recorded, for a repeat of it. */
async function findCreatedExpense(
  writer: Writer,
  input: CreateExpenseInput,
  requestKey: string,
): Promise<CreatedExpense | undefined> {
  const saved = await findExpenseByRequestKey(writer, input.businessId, requestKey);
  if (!saved) return undefined;
  // `litres` is stored to two decimals, so it is compared to that precision.
  const sameLitres =
    saved.litres === null || input.litres === undefined
      ? saved.litres === (input.litres ?? null)
      : // eslint-disable-next-line no-restricted-syntax -- litres of fuel, not money
        Math.abs(saved.litres - input.litres) < 0.006;
  // Who bears it is compared as it was sent, when the row says what that was:
  // a cost with a key from before migration 0049 does not.
  const sentWithout = saved.requestDetails?.borneByAssumed;
  const leftOut = sentWithout !== undefined && input.borneByAssumed === true;
  assertSameEntry(
    {
      ...saved,
      litres: sameLitres ? (input.litres ?? null) : saved.litres,
      ...(sentWithout === true
        ? { borneBy: null, borneByDriverId: null, borneByCustomerId: null }
        : {}),
    },
    {
      vehicleId: input.vehicleId,
      tripId: input.tripId,
      incidentId: input.incidentId,
      category: input.category,
      amountMinor: input.amountMinor,
      spentOn: input.spentOn,
      borneBy: leftOut ? null : input.borneBy,
      borneByDriverId: leftOut ? null : input.borneByDriverId,
      borneByCustomerId: leftOut ? null : input.borneByCustomerId,
      paidByUserId: input.paidByUserId,
      note: input.note,
      replacesId: input.replacesId,
      odometerReadingKm: input.odometerReadingKm,
      odometerSource: input.odometerSource,
      litres: input.litres,
    },
  );
  return {
    expenseId: saved.id,
    odometerReadingId: saved.odometerReadingId,
    borneBy: saved.borneBy,
    borneByDriverId: saved.borneByDriverId,
    borneByCustomerId: saved.borneByCustomerId,
  };
}

export async function createExpense(
  writer: Writer,
  input: CreateExpenseInput,
  checks = noChecks,
): Promise<CreatedExpense> {
  return saveOnce(
    input.requestKey,
    (requestKey) => findCreatedExpense(writer, input, requestKey),
    async () => {
      await checks();
      return insertNewExpense(writer, input);
    },
  );
}

async function insertNewExpense(
  writer: Writer,
  input: CreateExpenseInput,
): Promise<CreatedExpense> {
  const expenseId = newId();
  let odometerReadingId: string | undefined;
  try {
    // withActor (db/client.ts) only attributes writes that open a real
    // transaction — a bare top-level insert never runs one, and its own
    // audit_log row would silently carry a NULL changed_by (found while
    // proving F-8.6 against this exact write). Wrapped here even though
    // nothing else needs the atomicity.
    await writer.transaction(async (tx) => {
      // GAP-178/B5: resolved inside the transaction that writes against it.
      // Read outside, the period can close between the check and the insert
      // and the row lands stamped with a month that is now settled.
      const linkage = await resolvePeriodLinkage(tx, input.businessId, input.spentOn);
      if (!linkage)
        throw new PeriodClosedError("No accounting period covers this business date yet");

      if (input.replacesId !== undefined) {
        const target = await findExpenseForBusiness(tx, input.businessId, input.replacesId);
        if (!target) throw new NotFoundError("No such expense in this business");
        if (target.voidedAt === null) throw new ReplacesTargetNotVoidedError();
      }

      if (
        input.odometerReadingKm !== undefined &&
        input.odometerSource !== undefined &&
        input.vehicleId !== undefined
      ) {
        odometerReadingId = newId();
        await insertOdometerReading(tx, {
          id: odometerReadingId,
          businessId: input.businessId,
          vehicleId: input.vehicleId,
          readingKm: input.odometerReadingKm,
          readOn: input.spentOn,
          source: input.odometerSource,
        });
      }

      await insertExpense(tx, {
        ...buildNewExpenseValues(
          expenseId,
          input,
          linkage,
          odometerReadingId,
          input.replacesId,
          input.requestKey,
        ),
        ...(input.requestKey !== undefined
          ? { requestDetails: { borneByAssumed: input.borneByAssumed === true } }
          : {}),
      });
    });
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    if (isUniqueViolation(err, "expense_replaces_id_key")) {
      throw new ReplacesTargetAlreadyReplacedError();
    }
    throw err;
  }

  return {
    expenseId,
    odometerReadingId: odometerReadingId ?? null,
    borneBy: input.borneBy,
    borneByDriverId: input.borneByDriverId ?? null,
    borneByCustomerId: input.borneByCustomerId ?? null,
  };
}

export interface VoidExpenseInput {
  businessId: string;
  expenseId: string;
  reason: string;
  userId: string;
}

export interface VoidedExpense {
  id: string;
  voidedAt: string;
}

/**
 * Copilot review, PR #182: `voidExpense`/`replaceExpense` are the generic
 * paths a manager reaches from any cost row — but a `finance` expense is
 * `recordLoanPayment`/`settleVehicleLoan`'s own split (domain/vehicle-loan.ts),
 * and only `voidLoanPayment` knows how to cascade a correction to it (the
 * linked expense, the linked partner payout, and the payment itself,
 * together). Going through either generic path instead leaves
 * `loan_payment.expense_id` pointing at a dead row with no cascade and, on
 * a replace, a replacement invisible to loan reporting. Checked as a
 * pre-check on a Reader, the same shape `existing` above already uses —
 * safe because a loan payment's `expense_id` is set once, at its own
 * creation, never attached to a pre-existing expense afterwards, so there
 * is no race to win between this check and the transaction it guards.
 */
async function assertExpenseNotFinanceLinked(
  writer: Writer,
  businessId: string,
  expenseId: string,
): Promise<void> {
  const payment = await findLiveLoanPaymentByExpenseId(writer, businessId, expenseId);
  if (payment) {
    throw new VoidBlockedError(
      "Cannot correct here — this expense is a loan payment's own finance charge. " +
        "Void or correct the loan payment instead.",
      [{ kind: "loan_payment", id: payment.id }],
    );
  }
}

/**
 * F-8.5/UC-96/W-50: "wrong vehicle... fuel logged against the wrong trip" —
 * void it, with a reason, then record the corrected version through the
 * ordinary create endpoint. Void, never delete, and `posted_period_id`
 * stays untouched — but a void is still a new reversal fact, and since
 * migration 0008 (GAP-35) `assert_period_open()` treats the `voided_at`
 * NULL → NOT NULL transition as a post in its own right: voiding an
 * expense from a now-closed period is refused, the same as creating one
 * would be. Voiding a *current-period* expense whose period later closes is
 * unaffected — the void already happened before the close.
 */
export async function voidExpense(writer: Writer, input: VoidExpenseInput): Promise<VoidedExpense> {
  const existing = await findExpenseForBusiness(writer, input.businessId, input.expenseId);
  if (!existing) throw new NotFoundError("No such expense in this business");
  if (existing.voidedAt !== null) throw new ExpenseAlreadyVoidedError();
  await assertExpenseNotFinanceLinked(writer, input.businessId, input.expenseId);

  try {
    // See createExpense's own comment — withActor only attributes writes
    // inside a real transaction.
    const voided = await writer.transaction((tx) =>
      voidExpenseRow(tx, input.expenseId, {
        voidedReason: input.reason,
        voidedBy: input.userId,
      }),
    );
    // GAP-190/N2: the pre-check above ran on a Reader before this
    // transaction opened — a concurrent void can still win the race, in
    // which case voidExpenseRow's own WHERE now returns nothing rather than
    // clobbering the first void's voided_reason/voided_by.
    if (!voided) throw new ExpenseAlreadyVoidedError();
    return { id: input.expenseId, voidedAt: voided.voidedAt };
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    throw err;
  }
}

export interface ReplaceExpenseInput {
  businessId: string;
  /** The mistake — voided by this same write, never a separate call (INV-36/W-61). */
  expenseId: string;
  vehicleId?: string;
  tripId?: string;
  incidentId?: string;
  category: ExpenseCategory;
  amountMinor: Minor;
  spentOn: BusinessDate;
  borneBy: BorneBy;
  borneByDriverId?: string;
  borneByCustomerId?: string;
  paidByUserId: string;
  actorUserId: string;
  litres?: number;
  odometerReadingKm?: number;
  odometerSource?: OdometerSource;
  note?: string;
  reason: string;
}

export interface ReplacedExpense {
  id: string;
  odometerReadingId: string | null;
}

/**
 * GAP-224/F-8.5: "Edit" on the client, void-and-replace underneath, one
 * transaction. Two callers driving this same mechanism separately (void,
 * wait for 200, then POST the replacement) is a reachable half-done state
 * — the second call fails on a dropped connection and the money is simply
 * gone, voided with nothing standing in its place. This closes that gap by
 * construction: `resolvePeriodLinkage` guards the whole transaction, so
 * editing a closed month's expense fails exactly the same way voiding one
 * already does (`PERIOD_CLOSED`), before anything is written on either
 * side. `voidExpenseRow`'s own `WHERE voided_at IS NULL` still guards a
 * concurrent double-edit racing this one; migration 0025's
 * `expense_replaces_id_key` still guards two edits racing each other to
 * replace the same row.
 *
 * Receipts (INV-32/W-50): a photo already attached to the mistake is
 * evidence of what was originally claimed and stays there, on the now-void
 * row (`ExpenseCostRow` already keeps a voided row's receipts visible for
 * exactly this reason). This copies each *live* attachment onto the new
 * row too, so the corrected record carries its own copy of what was
 * already proven rather than starting empty and asking the manager to
 * re-attach every receipt in the middle of fixing a typo. `r2_key` is
 * `UNIQUE` (migration 0001) — two attachment rows can never point at the
 * same object, so this is a real R2 copy (read the original bytes, write
 * them under a fresh key), not a second row aliasing the first's key. The
 * copy happens *before* the transaction opens (R2 has no part in the
 * database's atomicity, and `uploadAttachment`'s own shape is R2 write
 * first, then insert) — a copy that fails to insert (the transaction
 * rejects the edit, e.g. `PERIOD_CLOSED`) is cleaned up in the `catch`
 * below rather than left as an object nothing will ever reference, the
 * same diligence `uploadAttachment` already applies to its own failed
 * inserts.
 */
export async function replaceExpense(
  writer: Writer,
  bucket: R2Bucket,
  input: ReplaceExpenseInput,
): Promise<ReplacedExpense> {
  const existing = await findExpenseForBusiness(writer, input.businessId, input.expenseId);
  if (!existing) throw new NotFoundError("No such expense in this business");
  if (existing.voidedAt !== null) throw new ExpenseAlreadyVoidedError();
  await assertExpenseNotFinanceLinked(writer, input.businessId, input.expenseId);
  // GAP-226 (Copilot review, PR #182): the schema can't reject `category:
  // "finance"` outright the way createExpenseRequestSchema does — a replace
  // of an *already* finance-linked row legitimately echoes that category
  // back, and the check above already 409s that case before this line
  // runs. What must still be refused is turning an *unlinked* expense into
  // one — the same create-time hole (packages/shared/src/schemas/expense.ts),
  // reachable here because assertExpenseNotFinanceLinked only inspects the
  // *existing* row's linkage, never the incoming payload's category.
  if (input.category === "finance") {
    throw new ValidationError(
      "finance is generated by the loan-payment flow, never chosen directly",
    );
  }

  const liveReceipts = await listLiveAttachmentsForCopy(
    writer,
    input.businessId,
    "expense",
    input.expenseId,
  );
  const copiedReceipts: {
    r2Key: string;
    kind: string;
    contentType: string;
    sizeBytes: number;
  }[] = [];
  try {
    for (const receipt of liveReceipts) {
      const object = await bucket.get(receipt.r2Key);
      // Defensive only — every live attachment row's object should exist
      // (nothing in this codebase deletes a live R2 object). Skips rather
      // than fails the whole edit: a missing receipt copy is a lost
      // convenience, not a money bug, and the original stays attached to
      // the voided row regardless.
      if (!object) continue;
      const bytes = await object.arrayBuffer();
      const newR2Key = crypto.randomUUID();
      await bucket.put(newR2Key, bytes, { httpMetadata: { contentType: receipt.contentType } });
      copiedReceipts.push({
        r2Key: newR2Key,
        kind: receipt.kind,
        contentType: receipt.contentType,
        sizeBytes: receipt.sizeBytes,
      });
    }
  } catch (err) {
    // Copilot review, PR #181: a `bucket.put` failing partway through
    // (receipt 3 of 5, say) used to leave receipts 1–2's already-written
    // objects orphaned — this loop had no cleanup of its own, only the
    // transaction below did. Every object copied before the failure is
    // cleaned up here too, the identical diligence the transaction's own
    // `catch` already applies one step later.
    await Promise.all(copiedReceipts.map((receipt) => bucket.delete(receipt.r2Key)));
    throw err;
  }

  const newExpenseId = newId();
  let odometerReadingId: string | undefined;
  try {
    await writer.transaction(async (tx) => {
      // GAP-178/B5's own reasoning: resolved inside the transaction that
      // writes against it, not before — the period can close between a
      // pre-check and the insert.
      const linkage = await resolvePeriodLinkage(tx, input.businessId, input.spentOn);
      if (!linkage)
        throw new PeriodClosedError("No accounting period covers this business date yet");

      // GAP-190/N2's guard: a concurrent void (or a second edit) racing
      // this one loses here, not silently.
      const voided = await voidExpenseRow(tx, input.expenseId, {
        voidedReason: input.reason,
        voidedBy: input.actorUserId,
      });
      if (!voided) throw new ExpenseAlreadyVoidedError();

      if (
        input.odometerReadingKm !== undefined &&
        input.odometerSource !== undefined &&
        input.vehicleId !== undefined
      ) {
        odometerReadingId = newId();
        await insertOdometerReading(tx, {
          id: odometerReadingId,
          businessId: input.businessId,
          vehicleId: input.vehicleId,
          readingKm: input.odometerReadingKm,
          readOn: input.spentOn,
          source: input.odometerSource,
        });
      }

      await insertExpense(
        tx,
        // A replace is an edit, not a fresh create — its own idempotency is
        // `expense_replaces_id_key` (two edits racing to replace one row),
        // so it never carries a request key of its own.
        buildNewExpenseValues(
          newExpenseId,
          input,
          linkage,
          odometerReadingId,
          input.expenseId,
          undefined,
        ),
      );

      for (const receipt of copiedReceipts) {
        await insertAttachment(tx, {
          id: newId(),
          businessId: input.businessId,
          kind: receipt.kind,
          r2Key: receipt.r2Key,
          contentType: receipt.contentType,
          sizeBytes: receipt.sizeBytes,
          subjectType: "expense",
          subjectId: newExpenseId,
          uploadedBy: input.actorUserId,
        });
      }
    });
  } catch (err) {
    // The transaction never committed — every object copied above would
    // otherwise be an orphan nothing ever references.
    await Promise.all(copiedReceipts.map((receipt) => bucket.delete(receipt.r2Key)));
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    if (isUniqueViolation(err, "expense_replaces_id_key")) {
      throw new ReplacesTargetAlreadyReplacedError();
    }
    throw err;
  }

  return { id: newExpenseId, odometerReadingId: odometerReadingId ?? null };
}
