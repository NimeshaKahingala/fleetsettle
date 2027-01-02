import { addDays, inclusiveDays, split, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { OdometerSource } from "@fleetsettle/shared/schemas";
import type { Reader, Writer } from "../db/client.js";
import { isPeriodClosedViolation, isUniqueViolation } from "../db/pg-error.js";
import { NotFoundError, PeriodClosedError, ValidationError } from "../errors/app-error.js";
import {
  findBillingPeriodCoveringDate,
  findBillingPeriodsForLease,
  truncateBillingPeriodForClosure,
} from "../queries/billing-period.js";
import { findBusinessSettings } from "../queries/business.js";
import {
  findDepositForBusiness,
  findDepositForLease,
  sumDepositMovements,
  updateDepositStatus,
  type DepositRow,
} from "../queries/driver-money.js";
import { listOpenIncidentsForLease } from "../queries/incident.js";
import {
  deleteLeaseAllocationAfter,
  findLeaseForBusiness,
  updateLeaseStatus,
} from "../queries/lease.js";
import {
  findBillingPeriodRentObligation,
  findOutstandingObligationsForParty,
  type OutstandingObligation,
} from "../queries/obligation.js";
import { findPaymentAllocationsForObligation } from "../queries/payment.js";
import { applyAdjustmentTx } from "./adjustment.js";
import { takeAddedLeaseDays } from "./lease-days.js";
import { applyCreditToUnpaid } from "./credit-forward.js";
import { endedBefore } from "./cancelled-rental.js";
import { assessMileageTx, readingAlreadyThere } from "./mileage.js";
import { stillOwed } from "./obligation-status.js";
import {
  findRecordedDisposal,
  recordDepositMovementTx,
  type RecordDepositMovementInput,
} from "./deposit.js";
import { rentDueIdsOf, takeRentDueToNothing, type RentTakenOff } from "./rent-not-owed.js";
import { giveBackAll, giveBackOver, lockDuesAndTheirMoney } from "./rent-paid-ahead.js";
import { saveOnce } from "./request-key.js";

/**
 * F-2.6/UC-16 "Close the lease" — a wizard with a running order (W-26), so
 * this module is four separate entry points against the lease's own
 * `status` state machine (`active → closing → closed`) rather than one
 * giant call: `closeLease` (steps 1–3), `getLeaseClosureSummary` (step 4,
 * INV-18), `settleLeaseDeposit` (step 6), `closeOutLease` (step 7). Step 5
 * (the return condition set, W-30) is not built here — it needs R2, which
 * this codebase does not have yet (TRACKER.md).
 */

/**
 * GAP-141 (19 Aug 2026 live QA pass, F-4): `lease.final_period_treatment`'s
 * own CHECK constraint (DM §16.0) only accepts `full_period`/`days_used`/
 * `agreed_figure` — verified directly against the live QA schema
 * (`pg_get_constraintdef`) before writing this, since only `days_used`
 * happens to match `CloseLeaseInput["finalPeriodMode"]` verbatim; the other
 * two would have failed the write with a raw constraint violation.
 */
const FINAL_PERIOD_TREATMENT: Record<CloseLeaseInput["finalPeriodMode"], string> = {
  full: "full_period",
  days_used: "days_used",
  agreed: "agreed_figure",
};

export interface CloseLeaseInput {
  businessId: string;
  leaseId: string;
  closingDate: BusinessDate;
  finalPeriodMode: "full" | "days_used" | "agreed";
  agreedAmountMinor?: Minor;
  note?: string;
  closingOdometerKm?: number;
  odometerSource?: OdometerSource;
  userId: string;
  /** Injected — `businessToday()` (IG §4.5). GAP-346: how much of the days a late closing date adds is reserved. */
  today: BusinessDate;
}

export interface ClosedLeaseFinalPeriod {
  billingPeriodId: string;
  obligationId: string | null;
  periodEnd: string;
  daysCount: number;
  allowanceKm: number | null;
  amountMinor: Minor;
}

export interface ClosedLease {
  finalPeriod: ClosedLeaseFinalPeriod;
  /** Rent already raised for periods after the closing date, now owed by nobody. Nothing, most of the time. */
  laterRent: RentTakenOff;
  /** What was given back and is still the customer's credit, once whatever they owed was paid from it. */
  creditMinor: Minor;
  /** What of their credit went to dues they still owed, the closing reading's charge among them. */
  creditUsedMinor: Minor;
  /** What had been taken from a deposit for those later periods, and is held again. */
  depositPutBackMinor: Minor;
  /** Losses already recorded on those later periods, which stand. */
  laterRentWrittenOffMinor: Minor;
  laterRentLostMinor: Minor;
}

/**
 * Steps 1–3. "Stop the clock" is `lease.status → 'closing'` plus its
 * `end_date` — `generateNextBillingPeriodTx`'s own guard (`status !==
 * 'active'` throws) is what makes that the *entire* mechanism for "no
 * further dues generate," never a second check here.
 *
 * "Decide the final period" adjusts the *obligation* the covering billing
 * period already raised (`applyAdjustmentTx`, F-2.4's own mechanism) — the
 * billing period's own `rent_amount_minor` is never touched (W-25: fixed,
 * regardless of days). `allowance_km` and the generated `days_count` are
 * shortened to the days actually covered when the closure lands before the
 * period's natural end, so mileage measured against a truncated period
 * cannot draw on days that were never used.
 *
 * GAP-310: every period that begins after the closing date is one the customer
 * never had, so its rent due is taken to nothing, whatever the final period is
 * charged at. The night a period ends, the next one's rent is already raised, so
 * an ordinary next-morning close has one. Money already paid towards what is
 * taken off, on those periods or on this one, becomes the customer's credit in
 * the same transaction (`rent-paid-ahead.ts`).
 *
 * GAP-346: a closing date after the agreed last day gives the rental more days,
 * so `takeAddedLeaseDays` refuses it over a booked trip. The rental is read
 * under a lock because that answer depends on the last day it had.
 *
 * "Final mileage" is F-2.3's own engine, in the same transaction: what is given
 * back can only be put against everything the customer owes, and the figure left
 * can only be reported, once this charge exists. So a reading that is refused
 * refuses the close.
 */
export async function closeLease(writer: Writer, input: CloseLeaseInput): Promise<ClosedLease> {
  try {
    return await writer.transaction(async (tx) => {
      const l = await findLeaseForBusiness(tx, input.businessId, input.leaseId, true);
      if (!l) throw new NotFoundError("No such lease in this business");
      if (l.status !== "active") {
        throw new ValidationError("Only an active lease can be closed");
      }

      const period = await findBillingPeriodCoveringDate(tx, input.leaseId, input.closingDate);
      if (!period) {
        throw new ValidationError(
          "No billing period covers this closing date yet — generate it first",
        );
      }

      const originalDaysCount = period.daysCount;
      const daysUsed = inclusiveDays(period.periodStart as BusinessDate, input.closingDate);
      const isEarlyClosure = input.closingDate < period.periodEnd;
      const newDaysCount = isEarlyClosure ? daysUsed : originalDaysCount;
      const newAllowanceKm =
        l.mileageDailyLimitKm !== null ? l.mileageDailyLimitKm * newDaysCount : undefined;

      if (isEarlyClosure) {
        await truncateBillingPeriodForClosure(tx, period.id, input.closingDate, newAllowanceKm);
      }

      const later = (await findBillingPeriodsForLease(tx, l.id)).filter(
        (p) => p.periodStart > input.closingDate,
      );
      const rent = await findBillingPeriodRentObligation(tx, period.id);
      const dues = await lockDuesAndTheirMoney(tx, input.businessId, l.customerId, [
        ...(rent !== undefined ? [rent.id] : []),
        ...(await rentDueIdsOf(tx, later)),
      ]);
      const obligationRow = dues.find((due) => due.id === rent?.id);

      // Before any rent is given back, so that what is given back goes to the
      // oldest due and not to this one for being the newest.
      /** Credit they already had, which pays the closing reading's charge as it is raised. */
      let usedOnReadingMinor = 0n;
      if (input.closingOdometerKm !== undefined) {
        const read = await assessMileageTx(tx, {
          businessId: input.businessId,
          leaseId: input.leaseId,
          readingKm: input.closingOdometerKm,
          readOn: input.closingDate,
          source: input.odometerSource ?? "at_return",
          userId: input.userId,
        });
        if (read.created && read.obligationId !== null) {
          const paidBy = await findPaymentAllocationsForObligation(tx, read.obligationId);
          usedOnReadingMinor = paidBy.reduce((sum, a) => sum + a.amountMinor, 0n);
        }
      }

      let creditMinor = 0n;
      /** Makes room for a lower charge than has already been paid for this month. */
      const giveBackDownTo = async (due: (typeof dues)[number], chargeMinor: bigint) => {
        const back = await giveBackOver(tx, {
          businessId: input.businessId,
          due,
          chargeMinor,
          reason: `The rental ended on ${input.closingDate} and this month was charged less than was paid`,
          userId: input.userId,
        });
        creditMinor += back.creditMinor;
      };
      let finalAmountMinor = period.rentAmountMinor as Minor;

      if (obligationRow) {
        finalAmountMinor = obligationRow.amountMinor as Minor;

        if (input.finalPeriodMode === "days_used" && daysUsed < originalDaysCount) {
          // M-3, 31 Aug 2026: `agreed_discount`, not `goodwill` — charging for
          // the days actually used is a contractual entitlement, not a gift.
          // `sumGoodwillGiven` (queries/reports.ts) sums
          // waiver/auto_waiver/goodwill for UC-77's annual total, so every
          // pro-rated closure was inflating the one number that report exists
          // to produce, by exactly the days-not-used discount every closure
          // like this legitimately owes. Computed against `obligationRow`'s
          // own current `amountMinor`, not `period.rentAmountMinor` — the
          // obligation may already carry an earlier adjustment, and proration
          // against the period's own static figure would silently ignore it.
          const [proratedRentMinor] = split(obligationRow.amountMinor as Minor, [
            BigInt(daysUsed),
            BigInt(originalDaysCount - daysUsed),
          ]);
          const reduceBy = obligationRow.amountMinor - (proratedRentMinor as bigint);
          if (reduceBy > 0n) {
            await giveBackDownTo(obligationRow, proratedRentMinor as bigint);
            const applied = await applyAdjustmentTx(tx, {
              businessId: input.businessId,
              obligationId: obligationRow.id,
              adjustmentType: "agreed_discount",
              amountMinor: reduceBy as Minor,
              sign: -1,
              reason: input.note ?? "Charged for the days actually used (F-2.6 closure)",
              occurredOn: input.closingDate,
              userId: input.userId,
            });
            finalAmountMinor = applied.obligation.amountMinor as Minor;
          }
        } else if (input.finalPeriodMode === "agreed") {
          if (input.agreedAmountMinor === undefined) {
            throw new ValidationError("agreedAmountMinor is required for the 'agreed' mode");
          }
          const diff = input.agreedAmountMinor - obligationRow.amountMinor;
          if (diff !== 0n) {
            await giveBackDownTo(obligationRow, input.agreedAmountMinor);
            const applied = await applyAdjustmentTx(tx, {
              businessId: input.businessId,
              obligationId: obligationRow.id,
              adjustmentType: diff < 0n ? "agreed_discount" : "extra_charge",
              amountMinor: (diff < 0n ? -diff : diff) as Minor,
              sign: diff < 0n ? -1 : 1,
              reason: input.note ?? "An agreed final-period figure (F-2.6 closure)",
              occurredOn: input.closingDate,
              userId: input.userId,
            });
            finalAmountMinor = applied.obligation.amountMinor as Minor;
          }
        }
        // "full" mode: the obligation stays exactly as originally raised.
      }

      const ended = endedBefore(input.closingDate);
      const notHad = [];
      for (const due of dues) {
        if (due.id === obligationRow?.id) continue;
        const { businessId, userId } = input;
        notHad.push(await giveBackAll(tx, { businessId, due, reason: ended, userId }));
      }
      const laterRent = await takeRentDueToNothing(tx, {
        businessId: input.businessId,
        dues: notHad.map((month) => month.due),
        reason: ended,
        today: input.today,
        userId: input.userId,
      });

      await updateLeaseStatus(
        tx,
        input.leaseId,
        "closing",
        input.closingDate,
        FINAL_PERIOD_TREATMENT[input.finalPeriodMode],
      );
      await takeAddedLeaseDays(tx, {
        businessId: input.businessId,
        leaseId: l.id,
        vehicleId: l.vehicleId,
        previousEndDate: l.endDate as BusinessDate | null,
        endDate: input.closingDate,
        change: "closed",
        today: input.today,
        userId: input.userId,
      });

      const givenBack = notHad.reduce((sum, m) => sum + m.creditMinor, creditMinor);
      const credit =
        givenBack > 0n
          ? await applyCreditToUnpaid(tx, {
              businessId: input.businessId,
              customerId: l.customerId,
              allocatedOn: input.today,
              reason: `More of this payment was put here when the rental was closed on ${input.closingDate}`,
              userId: input.userId,
            })
          : { usedMinor: 0n, leftMinor: 0n };
      // A close that gives nothing back has nothing to say about their credit.
      const usedMinor = givenBack > 0n ? usedOnReadingMinor + credit.usedMinor : 0n;

      return {
        finalPeriod: {
          billingPeriodId: period.id,
          obligationId: obligationRow?.id ?? null,
          periodEnd: isEarlyClosure ? input.closingDate : period.periodEnd,
          daysCount: newDaysCount,
          allowanceKm: newAllowanceKm ?? null,
          amountMinor: finalAmountMinor,
        },
        laterRent,
        // They may have had credit before. Only what this close gave back is its to report.
        creditMinor: (credit.leftMinor < givenBack ? credit.leftMinor : givenBack) as Minor,
        creditUsedMinor: usedMinor as Minor,
        depositPutBackMinor: notHad.reduce((sum, m) => sum + m.depositMinor, 0n) as Minor,
        laterRentWrittenOffMinor: notHad.reduce(
          (sum, m) => sum + m.due.writtenOffMinor,
          0n,
        ) as Minor,
        laterRentLostMinor: notHad.reduce((sum, m) => sum + m.lostMinor, 0n) as Minor,
      };
    });
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    if (isUniqueViolation(err, "odometer_reading_lease_id_read_on_key")) {
      throw readingAlreadyThere();
    }
    throw err;
  }
}

export interface LeaseClosureSummary {
  unpaidObligations: OutstandingObligation[];
  totalUnpaidMinor: Minor;
  openIncidents: { id: string; occurredOn: string; status: string }[];
}

/**
 * Step 4/INV-18: "show everything outstanding before releasing anything."
 * Every one of "unpaid dues from earlier billing periods," "this billing
 * period's amount" and "excess mileage" is the same thing from the data's
 * own point of view — an `owed_to_us` obligation against this customer that
 * is not yet settled — so this is one list, oldest-due first, rather than
 * three separately assembled ones. INV-18 itself is enforced by this
 * endpoint simply existing to be called (and being called) before
 * `settleLeaseDeposit`, not by a stored flag — the same "it does not block,
 * it refuses to let you do it blind" reading UC-16 gives it.
 */
export async function getLeaseClosureSummary(
  reader: Reader,
  businessId: string,
  leaseId: string,
): Promise<LeaseClosureSummary> {
  const l = await findLeaseForBusiness(reader, businessId, leaseId);
  if (!l) throw new NotFoundError("No such lease in this business");

  const unpaidObligations = await findOutstandingObligationsForParty(
    reader,
    businessId,
    "customer",
    l.customerId,
    "owed_to_us",
  );
  // GAP-203/H-1/D2: a written-off portion is never collectible.
  const totalUnpaidMinor = unpaidObligations.reduce((sum, o) => sum + stillOwed(o), 0n) as Minor;

  const openIncidents = await listOpenIncidentsForLease(reader, businessId, leaseId);

  return {
    unpaidObligations,
    totalUnpaidMinor,
    openIncidents: openIncidents.map((i) => ({
      id: i.id,
      occurredOn: i.occurredOn,
      status: i.status,
    })),
  };
}

export interface SettleLeaseDepositInput {
  businessId: string;
  leaseId: string;
  action: "refund" | "retain" | "hold" | "apply";
  /** Required for "retain" — a portion, never assumed to be everything held. */
  amountMinor?: Minor;
  /** Required for "retain" (a reason for keeping someone's money, W-26). */
  reason?: string;
  occurredOn: BusinessDate;
  userId: string;
  /** GAP-279: a repeat with the same key returns the first settlement (migration 0049). Nothing carries it for "hold", which moves no money. */
  requestKey?: string;
}

export interface SettledLeaseDeposit {
  depositId: string;
  status: DepositRow["status"];
  heldMinor: Minor;
  holdReleaseDate: string | null;
}

/**
 * Step 6/W-29/W-44: refund in full, retain a portion, apply against what is
 * owed, or hold for the configured window.
 *
 * GAP-6: "apply" sweeps the deposit's held balance against the customer's
 * own outstanding `owed_to_us` obligations, oldest-`due_on`-first (§6.5,
 * the same discipline `getLeaseClosureSummary`'s own INV-18 list already
 * reads), one `recordDepositMovementTx` call per obligation touched — each
 * `deposit_movement` row names exactly one `obligation_id`, so settling N
 * obligations from one deposit is N rows, not one. Deliberately not
 * `recordPayment`'s `allocateAgainstOldest`: that mints a `payment` row for
 * cash arriving now, and this is money already held — reusing it verbatim
 * would manufacture a payment for money that never moved. Any balance left
 * once every outstanding obligation is cleared stays held, available for a
 * follow-up "refund" call; `recordDepositMovementTx` is what actually caps
 * each application at what remains outstanding on its own obligation.
 * **The whole sweep is one transaction, obligations locked `forUpdate`**
 * (GAP-5a discipline) — N separate commits would leave a partial apply
 * behind if a later iteration threw, and an unlocked read could over-settle
 * under a concurrent write.
 *
 * GAP-232: "retain" of *part* leaves the deposit `held` with the rest still
 * in it — a follow-up "refund", "hold" or another "retain" disposes of what
 * remains (`recordDepositMovementTx`'s `depositStatusFor`). Only a retain of
 * everything left settles it as `retained`.
 *
 * Requires the lease to already be past step 1 (`status !== 'active'`) —
 * the same "stop the clock first" ordering UC-16 itself insists on, read
 * off the lease's own state rather than a second flag.
 */
export async function settleLeaseDeposit(
  writer: Writer,
  input: SettleLeaseDepositInput,
): Promise<SettledLeaseDeposit> {
  return saveOnce(
    input.requestKey,
    async (requestKey) => {
      const of = { via: "settle-deposit", leaseId: input.leaseId } as const;
      const saved = await findRecordedDisposal(writer, { ...input, of }, requestKey);
      if (!saved) return undefined;
      return {
        depositId: saved.deposit.id,
        status: saved.deposit.status,
        heldMinor: saved.heldMinor,
        holdReleaseDate: saved.deposit.holdReleaseDate,
      };
    },
    () => disposeOfLeaseDeposit(writer, input),
  );
}

async function disposeOfLeaseDeposit(
  writer: Writer,
  input: SettleLeaseDepositInput,
): Promise<SettledLeaseDeposit> {
  const l = await findLeaseForBusiness(writer, input.businessId, input.leaseId);
  if (!l) throw new NotFoundError("No such lease in this business");
  if (l.status === "active") {
    throw new ValidationError("Close the lease (step 1) before settling its deposit");
  }

  const dep = await findDepositForLease(writer, input.businessId, input.leaseId);
  if (!dep) throw new NotFoundError("No deposit was taken on this lease");
  if (dep.status !== "held") {
    throw new ValidationError(`This deposit is already ${dep.status}`);
  }

  if (input.action === "hold") {
    const settings = await findBusinessSettings(writer, input.businessId);
    const holdDays = settings?.depositHoldDays ?? 30;
    const holdReleaseDate = addDays(input.occurredOn, holdDays);
    // GAP-236: the status check above is an unlocked read — a refund landing
    // between it and this write would be overwritten, leaving an emptied
    // deposit `hold_window` on the release list. So the row is locked (the
    // same parent lock every deposit movement takes, GAP-178) and re-checked
    // here, and an empty deposit is never put on hold at all.
    const heldMinor = await writer.transaction(async (tx) => {
      const locked = await findDepositForBusiness(tx, input.businessId, dep.id, true);
      if (!locked) throw new NotFoundError("No deposit was taken on this lease");
      if (locked.status !== "held") {
        throw new ValidationError(`This deposit is already ${locked.status}`);
      }
      const held = await sumDepositMovements(tx, dep.id);
      if (held <= 0n) throw new ValidationError("Nothing is held on this deposit to hold");
      await updateDepositStatus(tx, dep.id, "hold_window", holdReleaseDate);
      return held;
    });
    return {
      depositId: dep.id,
      status: "hold_window",
      heldMinor: heldMinor as Minor,
      holdReleaseDate,
    };
  }

  if (input.action === "refund") {
    // GAP-237: the balance is read under the deposit's own lock, in the same
    // transaction as the refund, and a deposit with nothing in it is refused
    // cleanly — a zero refund amount otherwise fails `deposit_movement`'s
    // `CHECK (amount_minor > 0)` as a raw 500 (the guard GAP-230's review
    // gave `releaseHeldDeposit`, missing here).
    const result = await writer.transaction(async (tx) => {
      const locked = await findDepositForBusiness(tx, input.businessId, dep.id, true);
      if (!locked) throw new NotFoundError("No deposit was taken on this lease");
      if (locked.status !== "held") {
        throw new ValidationError(`This deposit is already ${locked.status}`);
      }
      const heldBefore = await sumDepositMovements(tx, dep.id);
      if (heldBefore <= 0n) {
        throw new ValidationError("Nothing is held on this deposit to refund");
      }
      return recordDepositMovementTx(tx, {
        businessId: input.businessId,
        depositId: dep.id,
        movementType: "refunded",
        amountMinor: heldBefore as Minor,
        occurredOn: input.occurredOn,
        userId: input.userId,
        via: "settle-deposit",
        ...(input.requestKey !== undefined ? { requestKey: input.requestKey } : {}),
      });
    });
    return {
      depositId: dep.id,
      status: result.deposit.status,
      heldMinor: result.heldMinor,
      holdReleaseDate: null,
    };
  }

  if (input.action === "apply") {
    // The whole sweep is one transaction, obligations locked for its
    // duration (GAP-5a discipline) — a failure partway (period closed, a
    // concurrent write tripping the outstanding guard) must not leave some
    // obligations settled and others not. `heldBefore` is read inside the
    // transaction too — reading it via `writer` beforehand would let a
    // concurrent deposit movement make `remaining` stale by the time the
    // loop below spends it.
    const lastResult = await writer.transaction(async (tx) => {
      // Second-round review of GAP-232 (3): the deposit is locked first, then
      // the balance read, then the obligations locked — the same order the
      // generic record, the void and `releaseHeldDeposit`'s apply take, so a
      // settle-apply racing a void of an earlier `applied` movement queues
      // rather than deadlocks.
      await findDepositForBusiness(tx, input.businessId, dep.id, true);
      const heldBefore = await sumDepositMovements(tx, dep.id);
      if (heldBefore <= 0n) {
        throw new ValidationError("Nothing is held on this deposit to apply");
      }

      const unpaidObligations = await findOutstandingObligationsForParty(
        tx,
        input.businessId,
        "customer",
        l.customerId,
        "owed_to_us",
        true,
      );

      let remaining = heldBefore;
      let firstId: string | undefined;
      let last: Awaited<ReturnType<typeof recordDepositMovementTx>> | undefined;
      for (const ob of unpaidObligations) {
        if (remaining <= 0n) break;
        // GAP-203/H-1/D2: a written-off portion is never collectible.
        const outstanding = stillOwed(ob);
        if (outstanding <= 0n) continue;

        const take = (remaining < outstanding ? remaining : outstanding) as Minor;
        const movement = await recordDepositMovementTx(tx, {
          businessId: input.businessId,
          depositId: dep.id,
          movementType: "applied",
          amountMinor: take,
          occurredOn: input.occurredOn,
          obligationId: ob.id,
          userId: input.userId,
          via: "settle-deposit",
          ...(firstId !== undefined ? { appliedWithId: firstId } : {}),
          ...(firstId === undefined && input.requestKey !== undefined
            ? { requestKey: input.requestKey }
            : {}),
        });
        firstId ??= movement.movementId;
        last = movement;
        remaining -= take;
      }
      return last;
    });

    if (lastResult === undefined) {
      throw new ValidationError("Nothing is currently owed for this deposit to apply against");
    }
    return {
      depositId: dep.id,
      status: lastResult.deposit.status,
      heldMinor: lastResult.heldMinor,
      holdReleaseDate: null,
    };
  }

  // "retain"
  if (input.amountMinor === undefined) {
    throw new ValidationError("amountMinor is required to retain part of a deposit");
  }
  const retained: RecordDepositMovementInput = {
    businessId: input.businessId,
    depositId: dep.id,
    movementType: "retained",
    amountMinor: input.amountMinor,
    occurredOn: input.occurredOn,
    ...(input.reason !== undefined ? { reason: input.reason } : {}),
    userId: input.userId,
    via: "settle-deposit",
    ...(input.requestKey !== undefined ? { requestKey: input.requestKey } : {}),
  };
  const result = await writer.transaction((tx) => recordDepositMovementTx(tx, retained));
  return {
    depositId: dep.id,
    status: result.deposit.status,
    heldMinor: result.heldMinor,
    holdReleaseDate: null,
  };
}

export interface CloseOutLeaseInput {
  businessId: string;
  leaseId: string;
  userId: string;
}

/**
 * Step 7: "car marked available" — this lease's own future occupancy,
 * beyond the day it actually closed on, freed the same way F-5.5 frees a
 * cancelled trip's (`deleteAllocationDaysForTrip`). The final statement is
 * `getLeaseClosureSummary` above, read once more after settlement; the
 * closing WhatsApp message needs P14 and is not sent here.
 */
export async function closeOutLease(writer: Writer, input: CloseOutLeaseInput): Promise<void> {
  const l = await findLeaseForBusiness(writer, input.businessId, input.leaseId);
  if (!l) throw new NotFoundError("No such lease in this business");
  if (l.status !== "closing") {
    throw new ValidationError("Only a lease already stopped (step 1) can be closed out");
  }

  await writer.transaction(async (tx) => {
    await updateLeaseStatus(tx, input.leaseId, "closed");
    await deleteLeaseAllocationAfter(tx, input.leaseId, l.endDate ?? l.startDate, input.userId);
  });
}
