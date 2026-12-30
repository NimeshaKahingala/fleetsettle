import {
  addCalendarMonths,
  addDays,
  inclusiveDays,
  newId,
  type BusinessDate,
} from "@fleetsettle/shared";
import type { Tx, Writer } from "../db/client.js";
import { applyCreditForward } from "./credit-forward.js";
import { isPeriodClosedViolation, isUniqueViolation } from "../db/pg-error.js";
import { NotFoundError, PeriodClosedError, ValidationError } from "../errors/app-error.js";
import { resolvePeriodLinkage } from "../queries/accounting-period.js";
import {
  findBillingPeriodByLeaseAndSeq,
  findLatestBillingPeriodForLease,
  insertBillingPeriod,
  type BillingPeriodRow,
} from "../queries/billing-period.js";
import { findLeaseForBusiness } from "../queries/lease.js";
import { findBillingPeriodRentObligation, insertObligation } from "../queries/obligation.js";
import { listLeasesDueForNextBillingPeriod } from "../queries/scheduled.js";

export interface GenerateNextBillingPeriodInput {
  businessId: string;
  leaseId: string;
  /** Injected, `businessToday()` (IG §4.5). No period is added while the latest one still covers it. */
  today: BusinessDate;
}

export interface GeneratedBillingPeriod {
  billingPeriod: BillingPeriodRow;
  obligationId: string | null;
  created: boolean;
}

/**
 * The transactional core, callable either standalone (wrapped below) or
 * composed into a larger transaction (`startLease`'s first period, at lease
 * creation). Never catches — the caller decides what a unique violation on
 * `(lease_id, seq)` means for its own transaction boundary.
 *
 * The period boundaries are computed from the lease's own anchor date, not
 * chained off the previous period's end — `addCalendarMonths` is what makes
 * §7.3's 31 / 28 / 31 / 30 reproducible arithmetic rather than accumulated
 * drift (W-40).
 *
 * GAP-350, F-2.1: no period is created while the latest still covers `today`;
 * that one is the answer, `created: false`. "Latest + 1" alone made a second
 * call bill a month that had not begun. A lease several periods behind still
 * gets one per call.
 *
 * The lock on the lease row is not what stops a duplicate: this check, the
 * unique `(lease_id, seq)` and the caller's recovery would do that without it.
 * It is for a cancel, close or renew at the same moment. Without it this could
 * read the lease as it was before one of them, and bill a rental that has just
 * been closed, or at the rent it had before.
 *
 * Locks, in this order: the lease row, while holding nothing else (a starting
 * lease's own row is still nobody else's); a share of the customer and a key
 * share of the vehicle, by the inserts; the customer's payments. Whoever holds
 * one of the last three in a way this has to wait for never waits for a lease.
 */
export async function generateNextBillingPeriodTx(
  tx: Tx,
  input: GenerateNextBillingPeriodInput,
  // M-2, 31 Aug 2026: an optional out-parameter, written before the INSERT
  // that might collide — `generateNextBillingPeriod`'s own catch needs the
  // exact seq *this call* attempted, not a freshly re-derived "latest" once
  // it retries (see that function's own comment for why the two can
  // disagree). Still "never catches" in the sense its own doc comment
  // means: this function makes no decision about what a violation means,
  // it only leaves a trail for whichever caller does.
  attemptedSeqOut?: { seq: number },
): Promise<GeneratedBillingPeriod> {
  const lease = await findLeaseForBusiness(tx, input.businessId, input.leaseId, true);
  if (!lease) throw new NotFoundError("No such lease in this business");
  if (lease.status !== "active") {
    throw new ValidationError("This lease is not active — no further billing periods generate");
  }

  const latest = await findLatestBillingPeriodForLease(tx, input.leaseId);
  if (latest && latest.periodEnd >= input.today) {
    const rent = await findBillingPeriodRentObligation(tx, latest.id);
    return { billingPeriod: latest, obligationId: rent?.id ?? null, created: false };
  }
  const seq = latest ? latest.seq + 1 : 1;
  if (attemptedSeqOut) attemptedSeqOut.seq = seq;

  const anchor = lease.startDate as BusinessDate;
  const periodStart = addCalendarMonths(anchor, seq - 1);
  const periodEnd = addDays(addCalendarMonths(anchor, seq), -1);
  const daysCount = inclusiveDays(periodStart, periodEnd);

  const allowanceKm =
    lease.mileageDailyLimitKm !== null ? lease.mileageDailyLimitKm * daysCount : undefined;

  const linkage = await resolvePeriodLinkage(tx, input.businessId, periodStart);
  if (!linkage) throw new PeriodClosedError("No accounting period covers this business date yet");

  const billingPeriodId = newId();
  await insertBillingPeriod(tx, {
    id: billingPeriodId,
    leaseId: input.leaseId,
    seq,
    periodStart,
    periodEnd,
    rentAmountMinor: lease.rentAmountMinor,
    ...(allowanceKm !== undefined ? { allowanceKm } : {}),
  });

  const obligationId = newId();
  await insertObligation(tx, {
    id: obligationId,
    businessId: input.businessId,
    direction: "owed_to_us",
    partyType: "customer",
    partyCustomerId: lease.customerId,
    kind: "rent",
    sourceType: "billing_period",
    sourceId: billingPeriodId,
    vehicleId: lease.vehicleId,
    amountMinor: lease.rentAmountMinor,
    settledMinor: 0n,
    waivedMinor: 0n,
    dueOn: periodStart,
    effectiveDueOn: periodStart,
    status: "pending",
    postedPeriodId: linkage.postedPeriodId,
    ...(linkage.belongsToPeriodId !== null ? { belongsToPeriodId: linkage.belongsToPeriodId } : {}),
  });

  // GAP-5b: this customer's own unapplied payment credit (F-2.2's "held as
  // credit against the next due") settles the new month's rent on the spot.
  await applyCreditForward(
    tx,
    input.businessId,
    "customer",
    lease.customerId,
    "owed_to_us",
    obligationId,
    lease.rentAmountMinor,
    periodStart,
  );

  return {
    billingPeriod: {
      id: billingPeriodId,
      leaseId: input.leaseId,
      seq,
      periodStart,
      periodEnd,
      daysCount,
      rentAmountMinor: lease.rentAmountMinor,
      allowanceKm: allowanceKm ?? null,
    },
    obligationId,
    created: true,
  };
}

/**
 * F-2.1/UC-10/W-24/W-40: the next `billing_period` for this lease, plus the
 * rent due it raises — "a billing period on its own owes nobody anything"
 * (F-2.1's own note on the invisible step). P13's cron calls this exact
 * function on a schedule, and either path re-firing is a no-op, not a
 * duplicate due: `generateNextBillingPeriodTx` answers with the period that
 * covers today, and `(lease_id, seq)` (DM §6) refuses the same one twice.
 *
 * **No caller reaches the unique-violation recovery below any more; it is kept
 * as a backstop.** Since GAP-350 every one holds the lease row first, so two of
 * them never try the same seq. It is for a writer that does not take the lock.
 *
 * M-2, 31 Aug 2026: the recovery below reads back the *colliding* seq from
 * `attemptedSeqOut`, not a freshly re-derived `latest.seq + 1`. Re-deriving
 * it here was the bug: by the time this catch runs, the winner of the race
 * has already committed, so `findLatestBillingPeriodForLease` now returns
 * *their* row — one seq later than this call's own attempt — and asking
 * for `latest.seq + 1` looks for a row that was never written, rethrowing
 * the original violation as a 500. **`latest.seq` alone is not the fix
 * either** — `rollDueBillingPeriods` can commit several periods for this
 * same lease in one run, so by the time this retry reads "latest" again it
 * may already be several seqs ahead of the one that actually collided with
 * *this* call. Only the seq this call itself computed, before its own
 * `INSERT` ever ran, is guaranteed to be the right one to look up.
 */
export async function generateNextBillingPeriod(
  writer: Writer,
  input: GenerateNextBillingPeriodInput,
): Promise<GeneratedBillingPeriod> {
  const attempted: { seq: number } = { seq: 0 };
  try {
    return await writer.transaction((tx) => generateNextBillingPeriodTx(tx, input, attempted));
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    if (isUniqueViolation(err, "billing_period_lease_id_seq_key") && attempted.seq > 0) {
      const existing = await findBillingPeriodByLeaseAndSeq(writer, input.leaseId, attempted.seq);
      if (existing) {
        const obligationRow = await findBillingPeriodRentObligation(writer, existing.id);
        return { billingPeriod: existing, obligationId: obligationRow?.id ?? null, created: false };
      }
    }
    throw err;
  }
}

export interface RolledBillingPeriod {
  leaseId: string;
  billingPeriodId: string;
  seq: number;
}

/**
 * `generate-billing-periods` (TS §4): every active lease whose latest period
 * has already ended, caught up via the same `generateNextBillingPeriod` a
 * manual `POST .../billing-period` call already uses — one function, two
 * callers, never a second implementation of the period-boundary arithmetic.
 * A lease more than one period behind (the cron missed several days) rolls
 * forward repeatedly here, bounded at 24 periods (two years) so a genuine
 * data problem on one lease loops finitely rather than forever; one lease
 * failing is collected rather than aborting every other lease's own catch-up.
 *
 * The list is read once and may be old by the time a lease is reached, as when
 * two runs overlap. A lease somebody else has caught up is left as it is, and
 * only periods this run created are reported as rolled.
 */
export async function rollDueBillingPeriods(
  writer: Writer,
  today: BusinessDate,
): Promise<{ rolled: RolledBillingPeriod[]; errors: { leaseId: string; message: string }[] }> {
  const due = await listLeasesDueForNextBillingPeriod(writer, today);
  const rolled: RolledBillingPeriod[] = [];
  const errors: { leaseId: string; message: string }[] = [];

  for (const l of due) {
    try {
      let periodEnd = "";
      let guard = 0;
      while (periodEnd < today && guard < 24) {
        const result = await generateNextBillingPeriod(writer, {
          businessId: l.businessId,
          leaseId: l.id,
          today,
        });
        if (result.created) {
          rolled.push({
            leaseId: l.id,
            billingPeriodId: result.billingPeriod.id,
            seq: result.billingPeriod.seq,
          });
        }
        periodEnd = result.billingPeriod.periodEnd;
        guard += 1;
      }
    } catch (err) {
      errors.push({ leaseId: l.id, message: err instanceof Error ? err.message : String(err) });
    }
  }

  return { rolled, errors };
}
