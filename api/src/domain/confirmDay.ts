import { newId, nextOccurrenceOfWeekday, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { Tx, Writer } from "../db/client.js";
import { isPeriodClosedViolation, isUniqueViolation } from "../db/pg-error.js";
import {
  DayAlreadyRecordedError,
  DayHeldByBookingError,
  DayNotYetEligibleError,
  DayRecordVoidedError,
  NotFoundError,
  PeriodClosedError,
} from "../errors/app-error.js";
import { resolvePeriodLinkage } from "../queries/accounting-period.js";
import {
  confirmOpenDayRecord,
  findDayRecordByLeaseAndDate,
  insertDayRecord,
  listDayRecordsForLeaseOnDates,
  readDayConflicts,
  type DayRecordRow,
} from "../queries/day-record.js";
import {
  findDailyLeaseRateForDate,
  listLiveExceptionDatesForLease,
} from "../queries/dailyLease.js";
import { findDriverSettlementConfig, type DriverSettlementConfig } from "../queries/driver.js";
import { findDayRecordObligation, insertObligation } from "../queries/obligation.js";
import { insertPayment, insertPaymentAllocation } from "../queries/payment.js";
import {
  insertAllocationDaysIdempotent,
  lockDailyLeaseEnd,
  lockDayHolders,
} from "../queries/scheduled.js";
import { namedDays, planBulkConfirm } from "./bulk-confirm-plan.js";
import { applyCreditForward } from "./credit-forward.js";
import { whoHasEachDay } from "./day-holder.js";
import { computeObligationStatus } from "./obligation-status.js";
import type { LostReason } from "@fleetsettle/shared/schemas";

export type ConfirmDayAction =
  | { kind: "paid_in_full" }
  | { kind: "something_else"; earnedMinor: Minor; receivedMinor: Minor }
  | { kind: "did_not_run"; lostReason: LostReason };

export interface ConfirmDayInput {
  businessId: string;
  dailyLeaseId: string;
  vehicleId: string;
  driverId: string;
  businessDate: BusinessDate;
  expectedMinor: Minor;
  userId: string;
  note?: string;
  action: ConfirmDayAction;
}

export interface ConfirmDayResult {
  dayRecord: DayRecordRow;
  receivedMinor: Minor;
  /** false on the idempotent no-op path — a second tap changes nothing (CLAUDE.md → Writes). */
  created: boolean;
}

/**
 * GAP-135/PR#186 review. Fetched **once per confirm call, not once per
 * day**: `confirmDaysBulk` carries a single `driverId` for the whole batch,
 * so resolving inside `confirmDayInTx` would issue one read per day for a
 * config that cannot change between them (the same N+1 shape GAP-132
 * removed from the archive check).
 */
async function resolveDriverSettlementConfig(
  tx: Tx,
  driverId: string,
): Promise<DriverSettlementConfig> {
  const config = await findDriverSettlementConfig(tx, driverId);
  return config ?? { rhythm: "daily", weekday: null };
}

/**
 * GAP-135/DM D-5/F-4.5/UC-78. "A weekly settler is not in arrears on
 * Thursday" — the daily-amount obligation this driver owes us is due on
 * the next occurrence of his agreed settlement weekday on or after
 * `dueOn`, not on `dueOn` itself. Rhythm governs this direction only
 * (`owed_to_us`): what we owe *him* (`driver_fee`, `trip.ts`) is our
 * obligation to pay, not his rhythm to settle, and stays due on the date
 * it was earned.
 *
 * A driver with no config yet (never resolved, or created before this
 * existed) derives as `'daily'` — the column's own DEFAULT, and the same
 * fallback `dueOn` already was before this derivation existed.
 */
function deriveEffectiveDueOn(
  dueOn: BusinessDate,
  settlement: DriverSettlementConfig,
): BusinessDate {
  if (settlement.rhythm === "weekly" && settlement.weekday !== null) {
    return nextOccurrenceOfWeekday(dueOn, settlement.weekday);
  }
  return dueOn;
}

/**
 * GAP-316: what every confirm does before it reads anything about a day, once
 * however many days it names. A move, an end and a driver change lock the daily
 * lease and then look for its reservations and cards, so on a day with neither
 * they found nothing to wait for and the day was recorded on a lease that no
 * longer had it. Taken first, as they take it, so either their change is seen
 * here or the recorded day is seen there.
 *
 * `FOR SHARE`, as the day-card job takes it: enough to make all three wait. A
 * stronger lock would also stop a trip being cancelled, which holds the day
 * when it asks for the lease, and the two would deadlock.
 */
async function beginConfirming(
  tx: Tx,
  input: { dailyLeaseId: string; driverId: string },
): Promise<DriverSettlementConfig> {
  await lockDailyLeaseEnd(tx, input.dailyLeaseId);
  return await resolveDriverSettlementConfig(tx, input.driverId);
}

/** Reads back the row a lost race just wrote — used by both the genuinely-already-confirmed path and the 0-rows-affected UPDATE path below. */
async function asNoOpResult(
  tx: Tx,
  dailyLeaseId: string,
  businessDate: string,
): Promise<ConfirmDayResult> {
  const row = await findDayRecordByLeaseAndDate(tx, dailyLeaseId, businessDate);
  if (!row) {
    throw new Error("day_record missing immediately after losing its own confirm race");
  }
  // GAP-282: lost to a void, not to another confirm. Its `state` still reads
  // `open`, so answering with it would call an unrecorded day recorded.
  if (row.voidedAt) throw new DayRecordVoidedError();
  if (row.state === "paused_for_trip") throw new DayHeldByBookingError(businessDate);
  const obligationRow = await findDayRecordObligation(tx, row.id);
  return {
    dayRecord: row,
    // eslint-disable-next-line no-restricted-syntax -- a did_not_run day (INV-6) has no obligation at all; 0 is the fact for that day, not a stand-in for data we don't have (W-56)
    receivedMinor: (obligationRow?.settledMinor ?? 0n) as Minor,
    created: false,
  };
}

/**
 * GAP-277/F-5.1: money may only be recorded on a day that is still the daily
 * lease's own. A trip or a rental that has the day refuses it; a hold does not,
 * because it reserves the calendar without suppressing the daily card (ST-5).
 *
 * The lease itself is already locked (`beginConfirming`). A day with no card is
 * then reserved for it, so there is always a row to lock: `one_arrangement_per_vehicle_day` makes a booking arriving at the
 * same moment either finish first and be seen here, or wait for this. The skip
 * is read again for the same reason; the handler's own read was earlier.
 *
 * The calendar is not the only word on it. A rental's days are reserved only
 * from the night the job first sees it, a lease can have ended before the day,
 * and the vehicle can already have run that day for the driver before (F-4.7).
 */
async function claimDayForLease(tx: Tx, input: ConfirmDayInput, hasCard: boolean): Promise<void> {
  if (!hasCard) {
    await insertAllocationDaysIdempotent(tx, [
      {
        id: newId(),
        businessId: input.businessId,
        vehicleId: input.vehicleId,
        businessDate: input.businessDate,
        arrangement: "B",
        sourceType: "daily_lease",
        sourceId: input.dailyLeaseId,
      },
    ]);
  }
  const rows = await lockDayHolders(tx, input.vehicleId, [input.businessDate]);
  const holder = whoHasEachDay(rows).get(input.businessDate);
  const conflicts = await readDayConflicts(tx, input);
  if (conflicts.ranUnderAnotherLease) throw new DayAlreadyRecordedError(input.businessDate);
  if (conflicts.outsideItsLease) throw new DayRecordVoidedError();
  if (conflicts.onARental) throw new DayHeldByBookingError(input.businessDate);
  if (holder && holder.sourceId !== input.dailyLeaseId) {
    // Another daily lease's day is not a booking, and must not be called one.
    if (holder.sourceType === "daily_lease") throw new DayRecordVoidedError();
    throw new DayHeldByBookingError(input.businessDate);
  }
  if (!hasCard) {
    const { dailyLeaseId, businessDate } = input;
    const skipped = await listLiveExceptionDatesForLease(
      tx,
      dailyLeaseId,
      businessDate,
      businessDate,
    );
    if (skipped.has(businessDate)) throw new DayRecordVoidedError();
  }
}

/**
 * F-4.2/F-4.4, one transaction: `day_record`, its `obligation`, and — when
 * anything was actually received — a `payment` and its `payment_allocation`.
 * Exactly the "four inserts" F-4.2 describes; `obligation.settled_minor` and
 * `status` are computed once, correctly, from the given figures, so there is
 * never a follow-up UPDATE to either of those two rows.
 *
 * Idempotent on `(daily_lease_id, business_date)` (DM §7's unique index) —
 * but "a row already exists" is not the same fact as "this day is already
 * confirmed". P13's `generate-day-cards` pre-inserts a `day_record` in
 * `open` state for every scheduled day up to 90 days out, so by the time a
 * manager actually taps a button the row almost always already exists
 * (GAP-3: this was a silent no-op through exactly that state until it was
 * found live — the tap discarded, no obligation, no payment, nothing
 * written, the card left reading "Confirmed / Rs 0"). Only a row already in
 * a terminal state — anything but `open` — is a genuine no-op, read back
 * and returned as-is. An `open` row is the write path: an UPDATE of that
 * same row via `confirmOpenDayRecord`, never a second INSERT (the unique
 * index would reject that), re-resolving `posted_period_id`/
 * `belongs_to_period_id` at confirm time rather than trusting whatever the
 * cron captured at generation time, in case the day sat unconfirmed long
 * enough for that period to have since closed.
 */
/**
 * The transaction body proper, factored out so `confirmDaysBulk`
 * (F-4.6/GAP-2) can run several of these against one shared `tx` — a
 * Postgres savepoint per day rather than a new top-level transaction, so
 * the outer "one transaction, a partial failure confirms nothing" still
 * holds across the whole batch. `confirmDay` below is just this plus the
 * single-call transaction wrapper and its own race-recovery catch.
 */
async function confirmDayInTx(
  tx: Tx,
  input: ConfirmDayInput,
  settlement: DriverSettlementConfig,
): Promise<ConfirmDayResult> {
  const existing = await findDayRecordByLeaseAndDate(tx, input.dailyLeaseId, input.businessDate);

  // GAP-118: a driver/arrangement change voids a stale future card
  // rather than mutating it (migration 0022) — this can only be reached
  // by a client still holding the superseded lease id (a calendar/
  // unconfirmed-list fetch from before the change; both now exclude
  // voided rows, so a fresh fetch never offers this id again). Checked
  // ahead of the `state !== "open"` no-op branch below: a voided row's
  // `state` is untouched by voiding, so it would otherwise read as an
  // ordinary already-confirmed no-op and this fact would never surface.
  if (existing?.voidedAt) {
    throw new DayRecordVoidedError();
  }

  // Excused for the trip, not recorded. Answering 200 would say it was.
  if (existing?.state === "paused_for_trip") {
    throw new DayHeldByBookingError(input.businessDate);
  }

  if (existing && existing.state !== "open") {
    const obligationRow = await findDayRecordObligation(tx, existing.id);
    return {
      dayRecord: existing,
      // eslint-disable-next-line no-restricted-syntax -- a did_not_run day (INV-6) has no obligation at all; 0 is the fact for that day, not a stand-in for data we don't have (W-56)
      receivedMinor: (obligationRow?.settledMinor ?? 0n) as Minor,
      created: false,
    };
  }

  const linkage = await resolvePeriodLinkage(tx, input.businessId, input.businessDate);
  if (!linkage) {
    throw new PeriodClosedError("No accounting period covers this business date yet");
  }

  await claimDayForLease(tx, input, existing !== undefined);

  const dayRecordId = existing?.id ?? newId();

  if (input.action.kind === "did_not_run") {
    if (existing) {
      const updated = await confirmOpenDayRecord(tx, existing.id, {
        state: "did_not_run",
        earnedMinor: 0n,
        expectedMinor: input.expectedMinor,
        lostReason: input.action.lostReason,
        ...(input.note !== undefined ? { note: input.note } : {}),
        postedPeriodId: linkage.postedPeriodId,
        belongsToPeriodId: linkage.belongsToPeriodId,
      });
      if (!updated) return await asNoOpResult(tx, input.dailyLeaseId, input.businessDate);
    } else {
      await insertDayRecord(tx, {
        id: dayRecordId,
        businessId: input.businessId,
        dailyLeaseId: input.dailyLeaseId,
        vehicleId: input.vehicleId,
        driverId: input.driverId,
        businessDate: input.businessDate,
        state: "did_not_run",
        earnedMinor: 0n,
        expectedMinor: input.expectedMinor,
        lostReason: input.action.lostReason,
        ...(input.note !== undefined ? { note: input.note } : {}),
        postedPeriodId: linkage.postedPeriodId,
        ...(linkage.belongsToPeriodId !== null
          ? { belongsToPeriodId: linkage.belongsToPeriodId }
          : {}),
      });
    }
    return {
      dayRecord: {
        id: dayRecordId,
        dailyLeaseId: input.dailyLeaseId,
        vehicleId: input.vehicleId,
        driverId: input.driverId,
        businessDate: input.businessDate,
        state: "did_not_run",
        earnedMinor: 0n,
        expectedMinor: input.expectedMinor,
        lostReason: input.action.lostReason,
        note: input.note ?? null,
        voidedAt: null,
      },
      receivedMinor: 0n as Minor,
      created: true,
    };
  }

  const earnedMinor =
    input.action.kind === "paid_in_full" ? input.expectedMinor : input.action.earnedMinor;
  const receivedMinor =
    input.action.kind === "paid_in_full" ? input.expectedMinor : input.action.receivedMinor;

  const state: DayRecordRow["state"] =
    receivedMinor === 0n
      ? "ran_unpaid"
      : receivedMinor < earnedMinor
        ? "ran_paid_short"
        : "ran_paid_full";
  const obligationStatus = computeObligationStatus(earnedMinor, receivedMinor, 0n);

  if (existing) {
    const updated = await confirmOpenDayRecord(tx, existing.id, {
      state,
      earnedMinor,
      expectedMinor: input.expectedMinor,
      ...(input.note !== undefined ? { note: input.note } : {}),
      postedPeriodId: linkage.postedPeriodId,
      belongsToPeriodId: linkage.belongsToPeriodId,
    });
    if (!updated) return await asNoOpResult(tx, input.dailyLeaseId, input.businessDate);
  } else {
    await insertDayRecord(tx, {
      id: dayRecordId,
      businessId: input.businessId,
      dailyLeaseId: input.dailyLeaseId,
      vehicleId: input.vehicleId,
      driverId: input.driverId,
      businessDate: input.businessDate,
      state,
      earnedMinor,
      expectedMinor: input.expectedMinor,
      ...(input.note !== undefined ? { note: input.note } : {}),
      postedPeriodId: linkage.postedPeriodId,
      ...(linkage.belongsToPeriodId !== null
        ? { belongsToPeriodId: linkage.belongsToPeriodId }
        : {}),
    });
  }

  const obligationId = newId();
  const periodFields = {
    postedPeriodId: linkage.postedPeriodId,
    ...(linkage.belongsToPeriodId !== null ? { belongsToPeriodId: linkage.belongsToPeriodId } : {}),
  };
  await insertObligation(tx, {
    id: obligationId,
    businessId: input.businessId,
    direction: "owed_to_us",
    partyType: "driver",
    partyDriverId: input.driverId,
    kind: "daily_amount",
    sourceType: "day_record",
    sourceId: dayRecordId,
    vehicleId: input.vehicleId,
    amountMinor: earnedMinor,
    settledMinor: receivedMinor,
    waivedMinor: 0n,
    dueOn: input.businessDate,
    effectiveDueOn: deriveEffectiveDueOn(input.businessDate, settlement),
    status: obligationStatus,
    ...periodFields,
  });

  if (receivedMinor > 0n) {
    const paymentId = newId();
    await insertPayment(tx, {
      id: paymentId,
      businessId: input.businessId,
      direction: "received",
      partyType: "driver",
      partyDriverId: input.driverId,
      amountMinor: receivedMinor,
      occurredOn: input.businessDate,
      handledByUserId: input.userId,
      createdBy: input.userId,
      ...periodFields,
    });
    await insertPaymentAllocation(tx, {
      id: newId(),
      paymentId,
      obligationId,
      amountMinor: receivedMinor,
      allocatedOn: input.businessDate,
    });
  }

  // GAP-5b: whatever today's own cash-on-the-spot payment above didn't
  // cover, this driver's own unapplied credit (an earlier overpayment)
  // settles the rest — the remainder, not earnedMinor itself, since
  // settledMinor already carries receivedMinor from creation.
  const stillOutstanding = earnedMinor - receivedMinor;
  if (stillOutstanding > 0n) {
    await applyCreditForward(
      tx,
      input.businessId,
      "driver",
      input.driverId,
      "owed_to_us",
      obligationId,
      stillOutstanding,
      input.businessDate,
      receivedMinor,
    );
  }

  return {
    dayRecord: {
      id: dayRecordId,
      dailyLeaseId: input.dailyLeaseId,
      vehicleId: input.vehicleId,
      driverId: input.driverId,
      businessDate: input.businessDate,
      state,
      earnedMinor,
      expectedMinor: input.expectedMinor,
      lostReason: null,
      note: input.note ?? null,
      voidedAt: null,
    },
    receivedMinor,
    created: true,
  };
}

/**
 * `today` is the business timezone's. A day still to come has nothing to record
 * (GAP-277); today itself does.
 *
 * What the day is expected to earn is read here and never taken from the
 * caller, whose own read would be from before the lock: a confirm that waited
 * for a change of the daily lease amount would record the old one (GAP-316).
 */
export async function confirmDay(
  writer: Writer,
  input: Omit<ConfirmDayInput, "expectedMinor"> & { today: BusinessDate },
): Promise<ConfirmDayResult> {
  if (input.businessDate > input.today) {
    throw new DayNotYetEligibleError(
      [input.businessDate],
      input.today,
      "This day has not come yet, so nothing was recorded. Refresh and try again",
    );
  }
  const attempt = () =>
    writer.transaction(async (tx) => {
      const settlement = await beginConfirming(tx, input);
      const rate = await findDailyLeaseRateForDate(tx, input.dailyLeaseId, input.businessDate);
      if (!rate) throw new NotFoundError("No rate is in force for this daily lease on this date");
      const expectedMinor = rate.dailyLeaseAmountMinor as Minor;
      return await confirmDayInTx(tx, { ...input, expectedMinor }, settlement);
    });
  try {
    try {
      return await attempt();
    } catch (err) {
      // The card did not exist when this looked and does now: another confirm
      // landed first, or (GAP-276) the card itself was just made. Only looking
      // again tells which. A recorded day is the no-op it always was; a card
      // still open is confirmed, where answering with it would have reported a
      // tap as recorded that wrote nothing (GAP-3's own shape).
      if (!isUniqueViolation(err, "day_record_daily_lease_id_business_date_key")) throw err;
      return await attempt();
    }
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    throw err;
  }
}

export interface ConfirmDaysBulkInput {
  businessId: string;
  dailyLeaseId: string;
  vehicleId: string;
  driverId: string;
  /** GAP-262: the days the person saw and tapped "Confirm all" over. No other day is recorded. */
  dates: BusinessDate[];
  /** The business timezone's today. Only ever refuses a named day; never adds one. */
  today: BusinessDate;
  userId: string;
}

export interface ConfirmDaysBulkResult {
  confirmed: ConfirmDayResult[];
}

/**
 * F-4.6/UC-38/GAP-2, one transaction: "the stack shows every open day,
 * oldest first … Confirm all — one action." Each named day still open is
 * confirmed at its own expected amount (§6.5's `paid_in_full`, applied per
 * day) via `confirmDayInTx`, oldest first, sharing this one outer
 * transaction — a failure on any day rolls every day in the batch back.
 *
 * **GAP-262: only the days named.** This used to record every open day before
 * the server's today, so a request sent before midnight and handled after it
 * recorded a day the person had not seen. `planBulkConfirm` is the rule.
 *
 * **A `did_not_run` day cannot be bulk-confirmed** (W-4): this never calls
 * that action, so a day needing a reason simply stays open and is left for
 * F-4.4 to handle individually.
 */
export async function confirmDaysBulk(
  writer: Writer,
  input: ConfirmDaysBulkInput,
): Promise<ConfirmDaysBulkResult> {
  const named = namedDays(input.dates, input.today);
  try {
    return await writer.transaction(async (tx) => {
      const settlement = await beginConfirming(tx, input);
      const cards = await listDayRecordsForLeaseOnDates(tx, input.dailyLeaseId, named);

      const confirmed: ConfirmDayResult[] = [];
      for (const day of planBulkConfirm(named, cards)) {
        confirmed.push(
          await confirmDayInTx(
            tx,
            {
              businessId: input.businessId,
              dailyLeaseId: input.dailyLeaseId,
              vehicleId: input.vehicleId,
              driverId: input.driverId,
              businessDate: day.businessDate,
              expectedMinor: day.expectedMinor,
              userId: input.userId,
              action: { kind: "paid_in_full" },
            },
            settlement,
          ),
        );
      }
      return { confirmed };
    });
  } catch (err) {
    if (isPeriodClosedViolation(err)) throw new PeriodClosedError();
    throw err;
  }
}
