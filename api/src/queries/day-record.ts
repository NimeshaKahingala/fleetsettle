import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, sql, type SQL } from "drizzle-orm";
import type { Reader, Tx, Writer } from "../db/client.js";
import {
  accountingPeriod,
  dailyLease,
  dayRecord,
  driver,
  obligation,
  vehicle,
} from "../db/schema.js";
import { IS_A_RENTAL_WITH_DAYS } from "./lease.js";

type WriteDb = Writer | Tx;
type ReadDb = Reader | Writer | Tx;

export interface DayRecordRow {
  id: string;
  dailyLeaseId: string;
  vehicleId: string;
  driverId: string;
  businessDate: string;
  state:
    "open" | "ran_paid_full" | "ran_paid_short" | "ran_unpaid" | "did_not_run" | "paused_for_trip";
  earnedMinor: bigint;
  expectedMinor: bigint;
  lostReason: string | null;
  note: string | null;
  /** GAP-118: read by confirmDay.ts alone, to refuse confirming a stale card a driver/arrangement change already voided. Never included in `toResponse` (handlers/day-record.ts) — not part of the wire contract. */
  voidedAt: string | null;
}

const COLUMNS = {
  id: dayRecord.id,
  dailyLeaseId: dayRecord.dailyLeaseId,
  vehicleId: dayRecord.vehicleId,
  driverId: dayRecord.driverId,
  businessDate: dayRecord.businessDate,
  state: dayRecord.state,
  earnedMinor: dayRecord.earnedMinor,
  expectedMinor: dayRecord.expectedMinor,
  lostReason: dayRecord.lostReason,
  note: dayRecord.note,
  voidedAt: dayRecord.voidedAt,
};

/**
 * GAP-281: a card a skip voided, when that skip has since been undone. It is
 * history, not an answer about the day, so the day is free to have a new card
 * beside it. Told from the skip itself, not from the wording of the reason: a
 * card voided for any other cause was not voided while the day was skipped.
 *
 * Names its columns in full because drizzle drops the table name inside a
 * one-table select, where `voided_at` would then mean the skip's own.
 */
export const VOIDED_BY_A_SKIP_SINCE_UNDONE = sql`EXISTS (
  SELECT 1 FROM lease_day_exception e
   WHERE e.daily_lease_id = day_record.daily_lease_id
     AND e.exception_date = day_record.business_date
     AND day_record.voided_at >= e.created_at AND day_record.voided_at < e.voided_at)`;

/**
 * GAP-277/F-5.1: what can make a day not its lease's own, whatever the
 * calendar's reservation says. Written once and used twice, so Home offers
 * exactly the days a confirm accepts.
 */
export interface DayKey {
  dailyLeaseId: SQL;
  vehicleId: SQL;
  businessDate: SQL;
}
/** The lease had ended, or not begun: the day belongs to whoever came after or before. */
const outsideItsLease = (k: DayKey) => sql`EXISTS (
  SELECT 1 FROM daily_lease dl
   WHERE dl.id = ${k.dailyLeaseId}
     AND (${k.businessDate} < dl.effective_from OR ${k.businessDate} > dl.effective_to))`;
/** The rental itself, because its days are only reserved from the night the job first sees it. */
const onARental = (k: DayKey) => sql`EXISTS (
  SELECT 1 FROM lease
   WHERE lease.vehicle_id = ${k.vehicleId} AND ${IS_A_RENTAL_WITH_DAYS}
     AND ${k.businessDate} >= lease.start_date
     AND (lease.end_date IS NULL OR ${k.businessDate} <= lease.end_date))`;
/**
 * The vehicle ran that day under another daily lease (F-4.7), so its money is
 * already recorded. "Did not run" there says only that the other driver did
 * not take it out: the day can still be recorded for this one.
 */
const ranUnderAnotherLease = (k: DayKey) => sql`EXISTS (
  SELECT 1 FROM day_record o
   WHERE o.vehicle_id = ${k.vehicleId} AND o.business_date = ${k.businessDate}
     AND o.daily_lease_id <> ${k.dailyLeaseId}
     AND o.voided_at IS NULL AND o.state LIKE 'ran_%')`;

/**
 * Whether a confirm would accept the day, as far as who has the vehicle goes.
 * A day only on hold is still the lease's (ST-5).
 */
export const dayIsItsLeasesOwn = (k: DayKey) => sql`NOT (
  ${outsideItsLease(k)} OR ${onARental(k)} OR ${ranUnderAnotherLease(k)}
  OR EXISTS (
    SELECT 1 FROM vehicle_day_allocation a
     WHERE a.vehicle_id = ${k.vehicleId} AND a.business_date = ${k.businessDate}
       AND a.voided_at IS NULL AND NOT a.is_hold AND a.source_id <> ${k.dailyLeaseId}))`;

/** An open card a confirm would accept: neither Home nor the close asks about any other. */
export const CARD_IS_ITS_LEASES_OWN = dayIsItsLeasesOwn({
  dailyLeaseId: sql`day_record.daily_lease_id`,
  vehicleId: sql`day_record.vehicle_id`,
  businessDate: sql`day_record.business_date`,
});

export interface DayConflicts {
  outsideItsLease: boolean;
  onARental: boolean;
  ranUnderAnotherLease: boolean;
}

/** One round trip for all three, read by a confirm once it holds the day (`claimDayForLease`). */
export async function readDayConflicts(
  tx: Tx,
  day: { dailyLeaseId: string; vehicleId: string; businessDate: string },
): Promise<DayConflicts> {
  const key: DayKey = {
    dailyLeaseId: sql`${day.dailyLeaseId}::uuid`,
    vehicleId: sql`${day.vehicleId}::uuid`,
    businessDate: sql`${day.businessDate}::date`,
  };
  const result = await tx.execute<{ outside: boolean; rental: boolean; ran: boolean }>(sql`
    SELECT ${outsideItsLease(key)} AS outside, ${onARental(key)} AS rental,
           ${ranUnderAnotherLease(key)} AS ran`);
  const row = result.rows[0];
  if (row === undefined) throw new Error("a SELECT of three facts returned no row");
  return {
    outsideItsLease: row.outside,
    onARental: row.rental,
    ranUnderAnotherLease: row.ran,
  };
}

/**
 * The day's card: the live one, or the voided one that still stands as the
 * day's answer (skipped now, or its lease ended). One live card for a lease
 * and day is DM §7's index, the natural key a confirm is idempotent on.
 *
 * Deliberately NOT filtered on `voided_at`: the caller has to tell "voided"
 * from "never had a card". A card whose skip was undone is left out (GAP-281).
 */
export async function findDayRecordByLeaseAndDate(
  db: ReadDb,
  dailyLeaseId: string,
  businessDate: string,
): Promise<DayRecordRow | undefined> {
  const rows = await db
    .select(COLUMNS)
    .from(dayRecord)
    .where(
      and(
        eq(dayRecord.dailyLeaseId, dailyLeaseId),
        eq(dayRecord.businessDate, businessDate),
        sql`NOT ${VOIDED_BY_A_SKIP_SINCE_UNDONE}`,
      ),
    )
    .orderBy(sql`${dayRecord.voidedAt} IS NOT NULL`)
    .limit(1);
  return rows[0] as DayRecordRow | undefined;
}

export interface NewDayRecord {
  id: string;
  businessId: string;
  dailyLeaseId: string;
  vehicleId: string;
  driverId: string;
  businessDate: string;
  state: DayRecordRow["state"];
  earnedMinor: bigint;
  expectedMinor: bigint;
  lostReason?: string;
  note?: string;
  postedPeriodId: string;
  belongsToPeriodId?: string;
}

/** F-4.2/F-4.4: the on-demand card — confirming a day with no row generates it, already in its confirmed state (never an intermediate `open` insert). */
export async function insertDayRecord(db: WriteDb, values: NewDayRecord): Promise<void> {
  await db.insert(dayRecord).values(values);
}

export interface ConfirmOpenDayRecordValues {
  state: DayRecordRow["state"];
  earnedMinor: bigint;
  expectedMinor: bigint;
  lostReason?: string;
  note?: string;
  postedPeriodId: string;
  belongsToPeriodId: string | null;
}

/**
 * GAP-3: P13's `generate-day-cards` cron pre-inserts a `day_record` in
 * `open` state for every scheduled day up to 90 days out — a placeholder,
 * not a confirmed fact. Confirming that day is an UPDATE of the existing
 * row, never a second INSERT (the `(daily_lease_id, business_date)` unique
 * index would reject that anyway). `state = 'open'` in the WHERE clause is
 * the idempotency guard itself: two concurrent confirms racing this exact
 * row have the second one's UPDATE re-evaluate the predicate against the
 * first's already-committed write and affect 0 rows — read by the caller as
 * "lost the race", the same "unique violation on an idempotent path is
 * success" rule the fresh-INSERT path already used, expressed here as an
 * empty result instead of a thrown constraint violation. `voided_at IS NULL`
 * beside it (GAP-282) because voiding leaves `state` at `open`: a card voided
 * between the caller's read and this write must take no money. Neither
 * `posted_period_id` nor `belongs_to_period_id` is guaranteed unchanged: the
 * placeholder captured whatever period was open at generation time, but a
 * day can sit unconfirmed long enough for that period to have since closed,
 * so both are re-set here to whatever `resolvePeriodLinkage` resolves *now*
 * — the same value a brand-new row would get, and exactly why this UPDATE
 * never conflicts with `assert_period_open()`: this never touches
 * `voided_at`, so 0006/0008's exception clears any UPDATE that leaves
 * `posted_period_id` where the trigger will find it (open, always, since
 * `resolvePeriodLinkage` never returns a closed one).
 */
export async function confirmOpenDayRecord(
  db: WriteDb,
  id: string,
  values: ConfirmOpenDayRecordValues,
): Promise<DayRecordRow | undefined> {
  const rows = await db
    .update(dayRecord)
    .set({
      state: values.state,
      earnedMinor: values.earnedMinor,
      expectedMinor: values.expectedMinor,
      lostReason: values.lostReason ?? null,
      note: values.note ?? null,
      postedPeriodId: values.postedPeriodId,
      belongsToPeriodId: values.belongsToPeriodId,
    })
    .where(and(eq(dayRecord.id, id), eq(dayRecord.state, "open"), isNull(dayRecord.voidedAt)))
    .returning(COLUMNS);
  return rows[0] as DayRecordRow | undefined;
}

/**
 * F-5.1's flagged gap: "a future trip has no day records to pause" — this is
 * the half of that sentence that DOES have something to pause. Only rows
 * still `open` move; a day already confirmed one way or another keeps its
 * own fact rather than being silently overwritten by the booking. One
 * bulk `UPDATE`, never a loop per day (IG §2: bounded Worker CPU).
 *
 * Scoped by `vehicleId` + date range, not a specific lease — unlike
 * `confirmOpenDayRecord`, this can reach a stale row a driver/arrangement
 * change (GAP-118) already voided for a now-superseded lease covering the
 * same vehicle and date. `voided_at IS NULL` keeps a freed day free.
 */
export async function pauseDayRecordsForTrip(
  db: WriteDb,
  vehicleId: string,
  startDate: string,
  endDate: string,
  tripId: string,
): Promise<void> {
  await db
    .update(dayRecord)
    .set({ state: "paused_for_trip", tripId })
    .where(
      and(
        eq(dayRecord.vehicleId, vehicleId),
        gte(dayRecord.businessDate, startDate),
        lte(dayRecord.businessDate, endDate),
        eq(dayRecord.state, "open"),
        isNull(dayRecord.voidedAt),
      ),
    );
}

/**
 * F-5.5/UC-45: "the daily arrangement resumes" — only the rows this trip itself
 * paused come back, never a day some other cause already touched.
 *
 * GAP-264: and only up to their own lease's last day. A lease can end while the
 * trip is still booked (F-4.8, F-4.7), and that close voids `open` cards alone,
 * so a card reopened past it was a day nobody drove that "Confirm all" would
 * record as paid. Those are voided here instead. In a closed month a void is
 * refused (0008), so such a card just stays paused: not live, and no reason to
 * block the cancellation.
 */
export async function resumeDayRecordsForTrip(
  db: WriteDb,
  tripId: string,
  voidedBy: string,
): Promise<void> {
  const paused = and(
    eq(dayRecord.tripId, tripId),
    eq(dayRecord.state, "paused_for_trip"),
    isNull(dayRecord.voidedAt),
  );
  // Locked, so a lease being ended at the same moment is seen ended, or waits.
  await db
    .select({ id: dailyLease.id })
    .from(dailyLease)
    .where(
      inArray(
        dailyLease.id,
        db.select({ id: dayRecord.dailyLeaseId }).from(dayRecord).where(paused),
      ),
    )
    .for("share");

  const pastLastDay = sql`EXISTS (
    SELECT 1 FROM daily_lease dl
     WHERE dl.id = ${dayRecord.dailyLeaseId} AND dl.effective_to < ${dayRecord.businessDate})`;
  await db
    .update(dayRecord)
    .set({ voidedAt: sql`now()`, voidedReason: "Daily lease ended before this day", voidedBy })
    .where(
      and(
        paused,
        pastLastDay,
        sql`NOT EXISTS (
          SELECT 1 FROM accounting_period ap
           WHERE ap.id = ${dayRecord.postedPeriodId} AND ap.status = 'closed')`,
      ),
    );
  await db
    .update(dayRecord)
    .set({ state: "open", tripId: null })
    .where(and(paused, sql`NOT ${pastLastDay}`));
}

/** What a card says when the vehicle was out that day, whatever was paid for it. */
const RAN: DayRecordRow["state"][] = ["ran_paid_full", "ran_paid_short", "ran_unpaid"];
/** What a card says once somebody has answered for the day: it ran, or it did not. */
const RECORDED: DayRecordRow["state"][] = [...RAN, "did_not_run"];

/** Whether the lease has a live card for the day that already says what happened. */
export const dayIsRecorded = (k: DayKey) => sql`EXISTS (
  SELECT 1 FROM day_record r
   WHERE r.daily_lease_id = ${k.dailyLeaseId} AND r.business_date = ${k.businessDate}
     AND r.voided_at IS NULL
     AND r.state IN (${sql.join(
       RECORDED.map((state) => sql`${state}`),
       sql`, `,
     )}))`;

/** Voiding leaves `state` as it was, so a caller that can be handed a voided card asks about that itself. */
export const isRecorded = (card: Pick<DayRecordRow, "state">): boolean =>
  RECORDED.includes(card.state);

export type VehicleCardRow = Pick<
  DayRecordRow,
  "dailyLeaseId" | "driverId" | "businessDate" | "state"
>;

/**
 * Every live card of a vehicle between two dates, whichever daily lease it is
 * on. A driver change dated back leaves a day that ran with the driver before,
 * on a lease that now ends sooner (F-4.7), so which lease covers a date does
 * not say who had the vehicle (GAP-314). A day can have two, one from each
 * lease, but the vehicle ran on one of them at most (`ranUnderAnotherLease`).
 */
export async function listLiveCardsForVehicle(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
  from: string,
  to: string,
): Promise<VehicleCardRow[]> {
  const rows = await db
    .select({
      dailyLeaseId: dayRecord.dailyLeaseId,
      driverId: dayRecord.driverId,
      businessDate: dayRecord.businessDate,
      state: dayRecord.state,
    })
    .from(dayRecord)
    .where(
      and(
        eq(dayRecord.businessId, businessId),
        eq(dayRecord.vehicleId, vehicleId),
        gte(dayRecord.businessDate, from),
        lte(dayRecord.businessDate, to),
        isNull(dayRecord.voidedAt),
      ),
    )
    .orderBy(asc(dayRecord.businessDate));
  return rows as VehicleCardRow[];
}

/** F-4.7: the card of the day the vehicle ran, if it did. "Did not run" is no such card: somebody else may have had the vehicle. */
export const cardThatRan = <T extends Pick<DayRecordRow, "state">>(
  cards: readonly T[],
): T | undefined => cards.find((card) => RAN.includes(card.state));

/**
 * GAP-396: the first of these days the vehicle ran for a driver, on whichever
 * daily lease it was recorded. Asked of the card, because the calendar may have
 * nothing for that day: the next driver's days can be other ones (F-4.7).
 */
export async function findFirstDayRan(
  db: ReadDb,
  vehicleId: string,
  from: string,
  to: string | null,
): Promise<{ dailyLeaseId: string; businessDate: string } | undefined> {
  const rows = await db
    .select({ dailyLeaseId: dayRecord.dailyLeaseId, businessDate: dayRecord.businessDate })
    .from(dayRecord)
    .where(
      and(
        eq(dayRecord.vehicleId, vehicleId),
        gte(dayRecord.businessDate, from),
        to !== null ? lte(dayRecord.businessDate, to) : undefined,
        inArray(dayRecord.state, RAN),
        isNull(dayRecord.voidedAt),
      ),
    )
    .orderBy(asc(dayRecord.businessDate))
    .limit(1);
  return rows[0];
}

export interface LeaseCardRow extends Pick<DayRecordRow, "businessDate" | "state"> {
  /** The card is in a month already closed, where voiding it is refused (0008). */
  inClosedMonth: boolean;
}

/** GAP-396: a daily lease's live cards from a date on, in the order of their days. */
export async function listLiveCardsFrom(
  db: ReadDb,
  dailyLeaseId: string,
  from: string,
): Promise<LeaseCardRow[]> {
  const rows = await db
    .select({
      businessDate: dayRecord.businessDate,
      state: dayRecord.state,
      inClosedMonth: sql<boolean>`${accountingPeriod.status} = 'closed'`,
    })
    .from(dayRecord)
    .innerJoin(accountingPeriod, eq(accountingPeriod.id, dayRecord.postedPeriodId))
    .where(
      and(
        eq(dayRecord.dailyLeaseId, dailyLeaseId),
        gte(dayRecord.businessDate, from),
        isNull(dayRecord.voidedAt),
      ),
    )
    .orderBy(asc(dayRecord.businessDate));
  return rows as LeaseCardRow[];
}

/** GAP-396: the days before a date whose live card of this daily lease nobody has recorded. */
export async function listOpenCardDaysBefore(
  db: ReadDb,
  dailyLeaseId: string,
  before: string,
): Promise<string[]> {
  const rows = await db
    .select({ businessDate: dayRecord.businessDate })
    .from(dayRecord)
    .where(
      and(
        eq(dayRecord.dailyLeaseId, dailyLeaseId),
        lt(dayRecord.businessDate, before),
        eq(dayRecord.state, "open"),
        isNull(dayRecord.voidedAt),
      ),
    )
    .orderBy(asc(dayRecord.businessDate));
  return rows.map((row) => row.businessDate);
}

/** F-4.8 (GAP-264): whether a day after `afterDate` already says what happened — confirmed, or did not run. A card still open, or paused for a trip, does not. */
export async function hasRecordedDayAfter(
  db: ReadDb,
  dailyLeaseId: string,
  afterDate: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: dayRecord.id })
    .from(dayRecord)
    .where(
      and(
        eq(dayRecord.dailyLeaseId, dailyLeaseId),
        gt(dayRecord.businessDate, afterDate),
        inArray(dayRecord.state, RECORDED),
        isNull(dayRecord.voidedAt),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/**
 * F-1.2 (GAP-292): the same question of the vehicle, whichever daily lease the
 * day was recorded under. A driver change dated back leaves a recorded day with
 * the driver before, whose lease then ends sooner than that day (F-4.7), so no
 * lease's own dates can be asked.
 */
export async function hasRecordedDayOnVehicleFrom(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
  from: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: dayRecord.id })
    .from(dayRecord)
    .where(
      and(
        eq(dayRecord.businessId, businessId),
        eq(dayRecord.vehicleId, vehicleId),
        gte(dayRecord.businessDate, from),
        inArray(dayRecord.state, RECORDED),
        isNull(dayRecord.voidedAt),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/**
 * GAP-118: the day_record half of freeing a closed lease's future
 * occupancy — `releaseDailyLeaseAllocationsAfter` (queries/dailyLease.ts)
 * frees the calendar; this frees the "needs confirming" cards a driver or
 * arrangement change leaves stale. `state = 'open'` only, deliberately
 * narrower than "every future row": a card `paused_for_trip` sits under an
 * open trip that already blocked an arrangement change from reaching this
 * point (`findOpenTripForVehicle`) and `changeDailyLeaseDriver` names no
 * such guard of its own — voiding a day genuinely still in a trip's hands
 * is a different, unaddressed question this fix does not answer, so it is
 * left untouched rather than guessed at. A terminal state (already ran, or
 * confirmed as lost) is a fact that already happened and stays exactly as
 * confirmed, the same "history renders as it did" rule W-58 gives a
 * soft-deleted parent.
 */
export async function voidFutureOpenDayRecordsForLease(
  db: WriteDb,
  dailyLeaseId: string,
  afterDate: string,
  voidedReason: string,
  voidedBy: string,
): Promise<void> {
  await db
    .update(dayRecord)
    .set({ voidedAt: sql`now()`, voidedReason, voidedBy })
    .where(
      and(
        eq(dayRecord.dailyLeaseId, dailyLeaseId),
        gt(dayRecord.businessDate, afterDate),
        eq(dayRecord.state, "open"),
        isNull(dayRecord.voidedAt),
      ),
    );
}

/**
 * F-4.3/GAP-2: "future cards use the new one" — a rate change re-prices
 * every already-materialised but not-yet-confirmed card from its own
 * effective date forward, the same `state = 'open'`/`voided_at IS NULL`
 * narrowing `voidFutureOpenDayRecordsForLease` uses (a confirmed day is a
 * fact and keeps its own figure; `confirmDay` itself re-resolves the rate
 * in force at confirm time regardless, so a card confirmed between this
 * write and the change taking effect was never at risk either way). `gte`,
 * not `gt`: `effectiveFrom` is the first date the new rate is actually in
 * force. A card paused for a trip is re-priced too: cancelling the trip reopens
 * it, and "Confirm all" records what the card says. In a closed month too, for
 * both: the card is unrecorded, the day will be recorded late (W-35), and one
 * day by itself is recorded at the amount in force whatever the card says.
 */
export async function repriceFutureOpenDayRecords(
  db: WriteDb,
  dailyLeaseId: string,
  effectiveFrom: string,
  expectedMinor: bigint,
): Promise<void> {
  await db
    .update(dayRecord)
    .set({ expectedMinor })
    .where(
      and(
        eq(dayRecord.dailyLeaseId, dailyLeaseId),
        gte(dayRecord.businessDate, effectiveFrom),
        inArray(dayRecord.state, ["open", "paused_for_trip"]),
        isNull(dayRecord.voidedAt),
      ),
    );
}

/**
 * GAP-20: the single-date sibling of `voidFutureOpenDayRecordsForLease` —
 * used when a manager skips a date that already has a card generated ahead
 * of it (P13's rolling horizon). `state = 'open'` only, the same narrowing
 * that function already documents: a day already confirmed is a real event
 * and stays exactly as confirmed (the domain layer refuses the exception
 * outright in that case, never reaching this). Returns the voided row's id
 * so the caller can tell "nothing to void" from "voided" without a second
 * read.
 */
export async function voidOpenDayRecordForDate(
  db: WriteDb,
  dailyLeaseId: string,
  businessDate: string,
  voidedReason: string,
  voidedBy: string,
): Promise<{ id: string } | undefined> {
  const rows = await db
    .update(dayRecord)
    .set({ voidedAt: sql`now()`, voidedReason, voidedBy })
    .where(
      and(
        eq(dayRecord.dailyLeaseId, dailyLeaseId),
        eq(dayRecord.businessDate, businessDate),
        eq(dayRecord.state, "open"),
        isNull(dayRecord.voidedAt),
      ),
    )
    .returning({ id: dayRecord.id });
  return rows[0];
}

export interface DriverViewDayRow {
  businessDate: string;
  state: DayRecordRow["state"];
  earnedMinor: bigint;
  receivedMinor: bigint;
  lostReason: string | null;
}

/**
 * F-6.8/UC-59: the linked driver's own days, including excused ones (§7.9).
 * `earned_minor` lives on `day_record` itself; `received` is assembled from
 * each day's own `obligation` (source `day_record`/its id, P3's own join),
 * bulk-fetched in one query rather than one round trip per day (IG §2). A
 * `did_not_run` day has no obligation at all (INV-6) — a real zero, not a
 * missing figure (W-56).
 *
 * `voided_at IS NULL`: a day GAP-118 voided off this driver, because a
 * change moved it to someone else before it ran, is not this driver's day
 * any more — showing it here would tell a driver he earned a day he never
 * actually covered.
 *
 * GAP-197: newest-first, explicitly — without an `ORDER BY`, Postgres has
 * no obligation to return rows in `business_date` order at all, and in
 * practice didn't (a live pass saw 24-28 Aug, then 10-21 Aug, then 23
 * before 22). `DriverActivitySections` renders this list unsorted on the
 * client (matches the advances/deposits/offsets sections rendered beside
 * it in the same component, all newest-first) and on the printed
 * statement (`DriverStatementScreen`), so the order has to be guaranteed
 * here, not assumed from insertion order or fixed twice in two places.
 */
export async function listDayRecordsForDriver(
  db: ReadDb,
  businessId: string,
  driverId: string,
  from: string,
  to: string,
): Promise<DriverViewDayRow[]> {
  const rows = await db
    .select({
      id: dayRecord.id,
      businessDate: dayRecord.businessDate,
      state: dayRecord.state,
      earnedMinor: dayRecord.earnedMinor,
      lostReason: dayRecord.lostReason,
    })
    .from(dayRecord)
    .where(
      and(
        eq(dayRecord.businessId, businessId),
        eq(dayRecord.driverId, driverId),
        gte(dayRecord.businessDate, from),
        lte(dayRecord.businessDate, to),
        isNull(dayRecord.voidedAt),
      ),
    )
    .orderBy(desc(dayRecord.businessDate));
  if (rows.length === 0) return [];

  const dayRecordIds = rows.map((r) => r.id);
  const obligationRows = await db
    .select({ sourceId: obligation.sourceId, settledMinor: obligation.settledMinor })
    .from(obligation)
    .where(
      and(eq(obligation.sourceType, "day_record"), inArray(obligation.sourceId, dayRecordIds)),
    );
  const settledByDayRecord = new Map(obligationRows.map((r) => [r.sourceId, r.settledMinor]));

  return rows.map((r) => ({
    businessDate: r.businessDate,
    state: r.state as DayRecordRow["state"],
    earnedMinor: r.earnedMinor,
    // eslint-disable-next-line no-restricted-syntax -- a did_not_run day (INV-6) has no obligation at all; 0 is the fact for that day, not a stand-in for data we don't have (W-56)
    receivedMinor: settledByDayRecord.get(r.id) ?? 0n,
    lostReason: r.lostReason,
  }));
}

export interface UnconfirmedDayRecordRow {
  id: string;
  dailyLeaseId: string;
  vehicleId: string;
  vehicleRegistration: string;
  driverId: string;
  driverName: string;
  businessDate: string;
  expectedMinor: bigint;
}

/**
 * Home item 4 (UI §3.2): days scheduled but never confirmed, strictly
 * before `today` — a parameter the caller derives via `businessToday()`,
 * never a server-evaluated date literal (CLAUDE.md → Time). Today's own
 * card is item 3 and the two never interleave (§3.2). `state = 'open'` is
 * most of the filter, but not all of it since GAP-118: a driver/arrangement
 * change voids a stale future card without touching its `state`, so
 * `voided_at IS NULL` is what actually keeps a freed day off this list —
 * without it, a card belonging to a lease nobody can act on any more reads
 * to the manager as something still needing a tap.
 */
export async function listUnconfirmedDayRecordsForBusiness(
  db: ReadDb,
  businessId: string,
  today: string,
): Promise<UnconfirmedDayRecordRow[]> {
  const rows = await db
    .select({
      id: dayRecord.id,
      dailyLeaseId: dayRecord.dailyLeaseId,
      vehicleId: dayRecord.vehicleId,
      vehicleRegistration: vehicle.registration,
      driverId: dayRecord.driverId,
      driverName: driver.name,
      businessDate: dayRecord.businessDate,
      expectedMinor: dayRecord.expectedMinor,
    })
    .from(dayRecord)
    .innerJoin(vehicle, eq(vehicle.id, dayRecord.vehicleId))
    .innerJoin(driver, eq(driver.id, dayRecord.driverId))
    .where(
      and(
        eq(dayRecord.businessId, businessId),
        eq(dayRecord.state, "open"),
        lt(dayRecord.businessDate, today),
        isNull(dayRecord.voidedAt),
        CARD_IS_ITS_LEASES_OWN,
      ),
    )
    .orderBy(asc(dayRecord.businessDate));
  return rows;
}

/**
 * F-4.6/GAP-262: this lease's cards on the dates "Confirm all" named, whatever
 * their state, so the caller can tell a day already dealt with from one that
 * has no card. Each row's `expectedMinor` is already kept current by a rate
 * change's own reprice (`repriceFutureOpenDayRecords`).
 */
export async function listDayRecordsForLeaseOnDates(
  db: ReadDb,
  dailyLeaseId: string,
  dates: string[],
): Promise<DayRecordRow[]> {
  const rows = await db
    .select(COLUMNS)
    .from(dayRecord)
    .where(
      and(
        eq(dayRecord.dailyLeaseId, dailyLeaseId),
        inArray(dayRecord.businessDate, dates),
        sql`NOT ${VOIDED_BY_A_SKIP_SINCE_UNDONE}`,
      ),
    );
  return rows as DayRecordRow[];
}

export interface VehicleWithPendingWork {
  vehicleId: string;
}

/**
 * GAP-34/U-3: "vehicle defaults to the one with something pending" — no
 * last-touched-vehicle column exists in this schema, so this reuses the one
 * concrete "pending" fact already tracked against a vehicle: the same
 * unconfirmed-day definition `listUnconfirmedDayRecordsForBusiness` above
 * uses for Home item 4, oldest first (the one that has waited longest is
 * the one that most needs the tap). `undefined` when nothing is pending —
 * the caller's own fallback ("first vehicle in the list") is unaffected.
 */
export async function findVehicleWithOldestUnconfirmedDay(
  db: ReadDb,
  businessId: string,
  today: string,
): Promise<VehicleWithPendingWork | undefined> {
  const rows = await db
    .select({ vehicleId: dayRecord.vehicleId })
    .from(dayRecord)
    .innerJoin(vehicle, eq(vehicle.id, dayRecord.vehicleId))
    .where(
      and(
        eq(dayRecord.businessId, businessId),
        eq(dayRecord.state, "open"),
        lt(dayRecord.businessDate, today),
        isNull(dayRecord.voidedAt),
        CARD_IS_ITS_LEASES_OWN,
        eq(vehicle.lifecycle, "active"),
      ),
    )
    .orderBy(asc(dayRecord.businessDate))
    .limit(1);
  return rows[0];
}
