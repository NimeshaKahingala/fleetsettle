import { and, asc, desc, eq, gt, isNull, lte, or, gte, sql } from "drizzle-orm";
import type { Reader, Tx, Writer } from "../db/client.js";
import {
  dailyLease,
  dailyLeaseRate,
  driver,
  leaseDayException,
  vehicle,
  vehicleDayAllocation,
} from "../db/schema.js";
import { dayIsItsLeasesOwn, dayIsRecorded, type DayKey } from "./day-record.js";

type WriteDb = Writer | Tx;
type ReadDb = Reader | Writer | Tx;

export interface NewDailyLease {
  id: string;
  businessId: string;
  vehicleId: string;
  driverId: string;
  patternType: "every_day" | "alternate" | "weekdays";
  patternWeekdays?: number[];
  effectiveFrom: string;
  effectiveTo?: string;
}

export async function insertDailyLease(db: WriteDb, values: NewDailyLease): Promise<void> {
  await db.insert(dailyLease).values(values);
}

export interface NewDailyLeaseRate {
  id: string;
  dailyLeaseId: string;
  dailyLeaseAmountMinor: bigint;
  effectiveFrom: string;
  effectiveTo?: string | null;
}

export async function insertDailyLeaseRate(db: WriteDb, values: NewDailyLeaseRate): Promise<void> {
  await db.insert(dailyLeaseRate).values(values);
}

export interface DailyLeaseRow {
  id: string;
  vehicleId: string;
  driverId: string;
  patternType: "every_day" | "alternate" | "weekdays";
  patternWeekdays: number[] | null;
  effectiveFrom: string;
  effectiveTo: string | null;
}

const COLUMNS = {
  id: dailyLease.id,
  vehicleId: dailyLease.vehicleId,
  driverId: dailyLease.driverId,
  patternType: dailyLease.patternType,
  patternWeekdays: dailyLease.patternWeekdays,
  effectiveFrom: dailyLease.effectiveFrom,
  effectiveTo: dailyLease.effectiveTo,
};

/**
 * GAP-292/GAP-293: a last day agreed ahead does not mean the lease has ended.
 * It has days on or after `date` until that last day has passed, and it is
 * running on `date` when it has also started by then.
 */
const hasDaysOnOrAfter = (date: string) =>
  or(isNull(dailyLease.effectiveTo), gte(dailyLease.effectiveTo, date));
const isRunningOn = (date: string) =>
  and(lte(dailyLease.effectiveFrom, date), hasDaysOnOrAfter(date));

/**
 * §6.7's borne-by default for arrangement B — "the driver" is whoever held
 * the vehicle's daily lease on `asOf` (GAP-56), by `effectiveFrom`/`effectiveTo`,
 * not just "still open": none found as of that date falls back to `us`, the
 * same as arrangement A with no active lease then. GAP-25 means no
 * `daily_lease` is ever actually closed today, so in practice this still
 * only ever matches the one open row — but resolving by date rather than
 * `effectiveTo IS NULL` alone means the fix doesn't need revisiting once
 * GAP-25 lands and a vehicle can have more than one, historically.
 */
export async function findCurrentDailyLeaseForVehicle(
  db: ReadDb,
  vehicleId: string,
  asOf: string,
): Promise<{ driverId: string } | undefined> {
  const rows = await db
    .select({ driverId: dailyLease.driverId })
    .from(dailyLease)
    .where(and(eq(dailyLease.vehicleId, vehicleId), isRunningOn(asOf)))
    .limit(1);
  return rows[0];
}

/** F-4.7/GAP-62/GAP-25: the first write that ever closes a `daily_lease` row — `effective_to` had no setter anywhere before this. Must land before the replacement's `INSERT` in the same transaction: the EXCLUDE constraint is not deferred, so the old range has to stop overlapping first. */
export async function endDailyLeaseRow(
  db: WriteDb,
  dailyLeaseId: string,
  effectiveTo: string,
): Promise<void> {
  await db.update(dailyLease).set({ effectiveTo }).where(eq(dailyLease.id, dailyLeaseId));
}

/**
 * GAP-118: a closed lease's own future occupancy, freed the same way
 * `deleteLeaseAllocationAfter` (queries/lease.ts) frees arrangement A's and
 * `deleteAllocationDaysForTrip` (queries/trip.ts) frees a cancelled trip's —
 * D-11/W-58, voided, never deleted. Must run before the replacement lease's
 * `materializeDailyLeaseHorizon` call in the same transaction:
 * a day another lease still has reserved is not the new lease's, and it would
 * be passed over.
 * `voidedReason` is a parameter, not hardcoded — this has two real callers
 * (a driver change, F-4.7; an arrangement change moving off B, F-1.2) and
 * they are two different facts, the same reasoning `voidExpenseRow` gives
 * for taking its own reason as an argument.
 */
export async function releaseDailyLeaseAllocationsAfter(
  db: WriteDb,
  dailyLeaseId: string,
  afterDate: string,
  voidedReason: string,
  voidedBy: string,
): Promise<void> {
  await db
    .update(vehicleDayAllocation)
    .set({ voidedAt: sql`now()`, voidedReason, voidedBy })
    .where(
      and(
        eq(vehicleDayAllocation.sourceType, "daily_lease"),
        eq(vehicleDayAllocation.sourceId, dailyLeaseId),
        gt(vehicleDayAllocation.businessDate, afterDate),
        isNull(vehicleDayAllocation.voidedAt),
      ),
    );
}

/**
 * GAP-20: the single-date sibling of `releaseDailyLeaseAllocationsAfter` —
 * used when a manager skips a date that already has an allocation reserved
 * ahead of it. `vehicle_day_allocation` carries no `posted_period_id`, so
 * unlike the paired `day_record` void this never risks `PERIOD_CLOSED`.
 */
export async function voidAllocationForDailyLeaseDate(
  db: WriteDb,
  dailyLeaseId: string,
  businessDate: string,
  voidedReason: string,
  voidedBy: string,
): Promise<void> {
  await db
    .update(vehicleDayAllocation)
    .set({ voidedAt: sql`now()`, voidedReason, voidedBy })
    .where(
      and(
        eq(vehicleDayAllocation.sourceType, "daily_lease"),
        eq(vehicleDayAllocation.sourceId, dailyLeaseId),
        eq(vehicleDayAllocation.businessDate, businessDate),
        isNull(vehicleDayAllocation.voidedAt),
      ),
    );
}

export interface NewLeaseDayException {
  id: string;
  businessId: string;
  dailyLeaseId: string;
  exceptionDate: string;
  reason?: string;
  /** GAP-337: the skip a driver change copied this one from. */
  copiedFromId?: string;
  createdBy: string;
}

export async function insertLeaseDayExceptions(
  db: WriteDb,
  values: NewLeaseDayException[],
): Promise<void> {
  if (values.length === 0) return;
  await db.insert(leaseDayException).values(values);
}

export interface LeaseDayExceptionRow {
  id: string;
  businessId: string;
  dailyLeaseId: string;
  exceptionDate: string;
  reason: string | null;
  voidedAt: string | null;
}

const LEASE_DAY_EXCEPTION_COLUMNS = {
  id: leaseDayException.id,
  businessId: leaseDayException.businessId,
  dailyLeaseId: leaseDayException.dailyLeaseId,
  exceptionDate: leaseDayException.exceptionDate,
  reason: leaseDayException.reason,
  voidedAt: leaseDayException.voidedAt,
};

/** GAP-20's void endpoint's own lookup — scoped by `businessId` (CLAUDE.md → Tenancy). */
export async function findLeaseDayExceptionForBusiness(
  db: ReadDb,
  businessId: string,
  id: string,
): Promise<LeaseDayExceptionRow | undefined> {
  const rows = await db
    .select(LEASE_DAY_EXCEPTION_COLUMNS)
    .from(leaseDayException)
    .where(and(eq(leaseDayException.id, id), eq(leaseDayException.businessId, businessId)))
    .limit(1);
  return rows[0];
}

/**
 * F-1.7/GAP-20: un-skip, never delete — the `voidExpense` shape. Migration
 * 0027's partial unique index (`WHERE voided_at IS NULL`) is what makes a
 * losing race here return `undefined` rather than clobber the winner's own
 * reason/actor, the same shape `voidCapitalContributionRow` already uses.
 */
export async function voidLeaseDayExceptionRow(
  db: WriteDb,
  id: string,
  values: { voidedReason: string; voidedBy: string },
): Promise<{ voidedAt: string } | undefined> {
  const rows = await db
    .update(leaseDayException)
    .set({ voidedAt: sql`now()`, voidedReason: values.voidedReason, voidedBy: values.voidedBy })
    .where(and(eq(leaseDayException.id, id), isNull(leaseDayException.voidedAt)))
    .returning({ voidedAt: leaseDayException.voidedAt });
  return rows[0] as { voidedAt: string } | undefined;
}

/**
 * GAP-337: the copy a driver change made of this skip, live or already undone.
 * One at most (migration 0048). Found by the link alone: a skip somebody made
 * for the same vehicle and day on a later lease is theirs.
 */
export async function findCopyOfLeaseDayException(
  tx: Tx,
  id: string,
): Promise<{ id: string; dailyLeaseId: string } | undefined> {
  const rows = await tx
    .select({ id: leaseDayException.id, dailyLeaseId: leaseDayException.dailyLeaseId })
    .from(leaseDayException)
    .where(eq(leaseDayException.copiedFromId, id))
    .limit(1);
  return rows[0];
}

/**
 * P13's day-card generator (`materializeDailyLeaseHorizon`) and GAP-20's own
 * confirm-day gate (`handlers/day-record.ts`) both need "every live
 * exception in this range," fetched once rather than once per candidate
 * date (IG §2: bulk, not N+1).
 */
export async function listLiveExceptionDatesForLease(
  db: ReadDb,
  dailyLeaseId: string,
  from: string,
  to: string,
): Promise<Set<string>> {
  const rows = await db
    .select({ exceptionDate: leaseDayException.exceptionDate })
    .from(leaseDayException)
    .where(
      and(
        eq(leaseDayException.dailyLeaseId, dailyLeaseId),
        isNull(leaseDayException.voidedAt),
        gte(leaseDayException.exceptionDate, from),
        lte(leaseDayException.exceptionDate, to),
      ),
    );
  return new Set(rows.map((r) => r.exceptionDate));
}

/** The setup screen's own "what's currently skipped" list — every live exception for this lease, newest first. */
export async function listLeaseDayExceptionsForLease(
  db: ReadDb,
  dailyLeaseId: string,
): Promise<LeaseDayExceptionRow[]> {
  const rows = await db
    .select(LEASE_DAY_EXCEPTION_COLUMNS)
    .from(leaseDayException)
    .where(
      and(eq(leaseDayException.dailyLeaseId, dailyLeaseId), isNull(leaseDayException.voidedAt)),
    )
    .orderBy(desc(leaseDayException.exceptionDate));
  return rows;
}

export interface VehicleDailyLeaseRow extends DailyLeaseRow {
  vehicleInUse: boolean;
  /** GAP-264: null while the vehicle is in use. */
  vehicleArchivedOn: string | null;
}

/**
 * Every daily lease of a vehicle with a day on or after `date`, first to start
 * first: the one running then, one that ended since, and any agreed to start
 * later. None of them overlap (DM §7), so each day belongs to one at most.
 * `forUpdate` as on `findDailyLeaseForBusiness`, for a caller about to move a
 * last day.
 */
export async function listDailyLeasesWithDaysFrom(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
  date: string,
  forUpdate = false,
): Promise<VehicleDailyLeaseRow[]> {
  const query = db
    .select({
      ...COLUMNS,
      vehicleLifecycle: vehicle.lifecycle,
      vehicleArchivedOn: vehicle.archivedOn,
    })
    .from(dailyLease)
    .innerJoin(vehicle, eq(vehicle.id, dailyLease.vehicleId))
    .where(
      and(
        eq(dailyLease.businessId, businessId),
        eq(dailyLease.vehicleId, vehicleId),
        hasDaysOnOrAfter(date),
      ),
    )
    .orderBy(asc(dailyLease.effectiveFrom));
  const rows = await (forUpdate ? query.for("no key update", { of: dailyLease }) : query);
  return rows.map(({ vehicleLifecycle, ...row }) => ({
    ...(row as DailyLeaseRow & { vehicleArchivedOn: string | null }),
    vehicleInUse: vehicleLifecycle === "active",
  }));
}

/**
 * GAP-264: the daily lease that still has days to run after `today`, which is
 * what stops its vehicle being archived. One that ends today does not: every
 * day it owns is on or before the archive date, so all of them can still be
 * confirmed.
 */
export async function findRunningDailyLeaseForVehicle(
  db: ReadDb,
  vehicleId: string,
  today: string,
): Promise<{ id: string; effectiveFrom: string } | undefined> {
  const rows = await db
    .select({ id: dailyLease.id, effectiveFrom: dailyLease.effectiveFrom })
    .from(dailyLease)
    .where(
      and(
        eq(dailyLease.vehicleId, vehicleId),
        or(isNull(dailyLease.effectiveTo), gt(dailyLease.effectiveTo, today)),
      ),
    )
    .orderBy(asc(dailyLease.effectiveFrom))
    .limit(1);
  return rows[0];
}

/**
 * Scoped by `businessId` — the same shape every P2+ read gets (CLAUDE.md → Tenancy).
 *
 * `forUpdate` makes two people changing one lease take turns, and makes them
 * and the day-card job take turns (`lockDailyLeaseEnd`). `NO KEY`, because a
 * confirm holds the day's reservation while it inserts a card that references
 * this row: a full `FOR UPDATE` would block that insert while itself waiting
 * for the reservation, and the two would deadlock.
 */
export async function findDailyLeaseForBusiness(
  db: ReadDb,
  businessId: string,
  dailyLeaseId: string,
  forUpdate = false,
): Promise<DailyLeaseRow | undefined> {
  const query = db
    .select(COLUMNS)
    .from(dailyLease)
    .where(and(eq(dailyLease.id, dailyLeaseId), eq(dailyLease.businessId, businessId)))
    .limit(1);
  const rows = await (forUpdate ? query.for("no key update") : query);
  return rows[0] as DailyLeaseRow | undefined;
}

/**
 * The newest amount agreed — `effective_to IS NULL` (DM §7's exclusion
 * constraint guarantees at most one). It may not have begun, so it is what the
 * next change is dated after, never what the daily lease costs now (GAP-315):
 * that is `findDailyLeaseAmountInForce`.
 */
export async function findNewestDailyLeaseRate(
  db: ReadDb,
  dailyLeaseId: string,
): Promise<{ dailyLeaseAmountMinor: bigint; effectiveFrom: string } | undefined> {
  const rows = await db
    .select({
      dailyLeaseAmountMinor: dailyLeaseRate.dailyLeaseAmountMinor,
      effectiveFrom: dailyLeaseRate.effectiveFrom,
    })
    .from(dailyLeaseRate)
    .where(and(eq(dailyLeaseRate.dailyLeaseId, dailyLeaseId), isNull(dailyLeaseRate.effectiveTo)))
    .limit(1);
  return rows[0];
}

/**
 * F-4.3/GAP-2, the rate-table sibling of `endDailyLeaseRow`: closes the
 * currently open `daily_lease_rate` the day before a new one opens — the
 * same close-then-insert shape `changeDailyLeaseDriver` gives `daily_lease`
 * itself, applied here to DM §7's own exclusion constraint on this table.
 */
export async function endDailyLeaseRateRow(
  db: WriteDb,
  dailyLeaseId: string,
  effectiveTo: string,
): Promise<void> {
  await db
    .update(dailyLeaseRate)
    .set({ effectiveTo })
    .where(and(eq(dailyLeaseRate.dailyLeaseId, dailyLeaseId), isNull(dailyLeaseRate.effectiveTo)));
}

export interface DailyLeaseRateRow {
  dailyLeaseAmountMinor: bigint;
  effectiveFrom: string;
  effectiveTo: string | null;
}

/** P13's `generate-day-cards`: every rate this lease has ever had, fetched once per lease rather than once per candidate date (IG §2) — the caller resolves each date's own rate from this list in JS. */
export async function listDailyLeaseRatesForLease(
  db: ReadDb,
  dailyLeaseId: string,
): Promise<DailyLeaseRateRow[]> {
  const rows = await db
    .select({
      dailyLeaseAmountMinor: dailyLeaseRate.dailyLeaseAmountMinor,
      effectiveFrom: dailyLeaseRate.effectiveFrom,
      effectiveTo: dailyLeaseRate.effectiveTo,
    })
    .from(dailyLeaseRate)
    .where(eq(dailyLeaseRate.dailyLeaseId, dailyLeaseId));
  return rows;
}

/**
 * The rate in force on a specific date — F-4.3's effective-dated rates mean
 * a catch-up day's rate can differ from today's. DM §7's exclusion
 * constraint (no two rates overlap on the same daily lease) guarantees at
 * most one match.
 */
export async function findDailyLeaseRateForDate(
  db: ReadDb,
  dailyLeaseId: string,
  businessDate: string,
): Promise<{ dailyLeaseAmountMinor: bigint } | undefined> {
  const rows = await db
    .select({ dailyLeaseAmountMinor: dailyLeaseRate.dailyLeaseAmountMinor })
    .from(dailyLeaseRate)
    .where(
      and(
        eq(dailyLeaseRate.dailyLeaseId, dailyLeaseId),
        lte(dailyLeaseRate.effectiveFrom, businessDate),
        or(isNull(dailyLeaseRate.effectiveTo), gte(dailyLeaseRate.effectiveTo, businessDate)),
      ),
    )
    .limit(1);
  return rows[0];
}

/**
 * GAP-315/F-4.3: the amount a daily lease is at, for a business date. In force
 * on that date; on the last day, for one that has ended; ⚑ on the first day,
 * for one that has not begun. Only ever one of its own days, so an amount that
 * was agreed and never charged is not shown. `LEAST` passes over a NULL last day.
 */
const isAmountInForce = (date: string) => {
  const day = sql`GREATEST(LEAST(${date}::date, ${dailyLease.effectiveTo}), ${dailyLease.effectiveFrom})`;
  return and(
    eq(dailyLeaseRate.dailyLeaseId, dailyLease.id),
    lte(dailyLeaseRate.effectiveFrom, day),
    or(isNull(dailyLeaseRate.effectiveTo), gte(dailyLeaseRate.effectiveTo, day)),
  );
};

/** What one daily lease is at on a business date (`isAmountInForce`). The caller has already found the lease in its own business. */
export async function findDailyLeaseAmountInForce(
  db: ReadDb,
  dailyLeaseId: string,
  date: string,
): Promise<bigint | undefined> {
  const rows = await db
    .select({ dailyLeaseAmountMinor: dailyLeaseRate.dailyLeaseAmountMinor })
    .from(dailyLease)
    .innerJoin(dailyLeaseRate, isAmountInForce(date))
    .where(eq(dailyLease.id, dailyLeaseId))
    .limit(1);
  return rows[0]?.dailyLeaseAmountMinor;
}

export interface ActiveDailyLeaseRow extends DailyLeaseRow {
  vehicleRegistration: string;
  vehicleType: string;
  driverName: string;
  dailyLeaseAmountMinor: bigint;
}

/**
 * Home item 3 (UI §3.2): every daily lease running `today`, one row each,
 * with the vehicle and driver already joined so the caller can render a day
 * card without a follow-up lookup per row (IG §2: bulk, not N+1). One with an
 * agreed last day is running until that day has passed, and one agreed ahead
 * is not running until it starts (GAP-293). The amount is the one in force
 * today, which is what a confirm records (F-4.3). Ordered by registration — stable and deterministic, not
 * "most recently used" (§3.2's own rule for which card gets elevated at 2–3
 * vehicles): nothing in this schema tracks last-used-at yet, so the
 * frontend elevates the first row of a stable order rather than faking
 * recency, recorded as a real, deliberate gap rather than a silent one.
 *
 * Home adds these amounts up as today's expected, so a day a confirm would
 * refuse is left out: one a trip or a rental has, one the vehicle already ran
 * for the driver before (F-4.7), and one skipped (GAP-336, GAP-340). The first
 * two are the confirm's own rule, `dayIsItsLeasesOwn`. A day already recorded
 * stays, whatever was booked over it since: a second tap gives back its record.
 *
 * **The pattern is not asked here.** `isPatternDay` is the one place that knows
 * it, and the handler asks it, as it does for a confirm.
 */
export async function listActiveDailyLeasesForBusiness(
  db: ReadDb,
  businessId: string,
  today: string,
): Promise<ActiveDailyLeaseRow[]> {
  const day: DayKey = {
    dailyLeaseId: sql`${dailyLease.id}`,
    vehicleId: sql`${dailyLease.vehicleId}`,
    businessDate: sql`${today}::date`,
  };
  const rows = await db
    .select({
      ...COLUMNS,
      vehicleRegistration: vehicle.registration,
      vehicleType: vehicle.vehicleType,
      driverName: driver.name,
      dailyLeaseAmountMinor: dailyLeaseRate.dailyLeaseAmountMinor,
    })
    .from(dailyLease)
    .innerJoin(vehicle, eq(vehicle.id, dailyLease.vehicleId))
    .innerJoin(driver, eq(driver.id, dailyLease.driverId))
    .innerJoin(dailyLeaseRate, isAmountInForce(today))
    .where(
      and(
        eq(dailyLease.businessId, businessId),
        isRunningOn(today),
        sql`(${dayIsRecorded(day)} OR (${dayIsItsLeasesOwn(day)} AND NOT EXISTS (
          SELECT 1 FROM lease_day_exception e
           WHERE e.daily_lease_id = ${dailyLease.id} AND e.exception_date = ${today}::date
             AND e.voided_at IS NULL)))`,
      ),
    )
    .orderBy(asc(vehicle.registration));
  return rows as ActiveDailyLeaseRow[];
}

export interface VehicleDailyLeaseHistoryRow {
  id: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  /** In force on the date asked about (`isAmountInForce`). */
  dailyLeaseAmountMinor: bigint;
  /** Every amount that applies on a day of the lease, first to start first. */
  amounts: DailyLeaseRateRow[];
  driverId: string;
  driverName: string;
}

/**
 * Vehicle overview's history tab (Web-P5): every arrangement-B period this
 * vehicle has had, ended ones included, driver already joined, each at the
 * amount in force on `today` (GAP-315). `amounts` is for a reader asking about
 * other days: a trip booked ahead can pause days at an amount agreed from later
 * on. One agreed from after the lease's last day never applied, so it is left
 * out. Two reads, whatever the number of leases (IG §2).
 */
export async function listDailyLeasesForVehicle(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
  today: string,
): Promise<VehicleDailyLeaseHistoryRow[]> {
  const ofVehicle = and(eq(dailyLease.businessId, businessId), eq(dailyLease.vehicleId, vehicleId));
  const [leases, agreed] = await Promise.all([
    db
      .select({
        id: dailyLease.id,
        effectiveFrom: dailyLease.effectiveFrom,
        effectiveTo: dailyLease.effectiveTo,
        dailyLeaseAmountMinor: dailyLeaseRate.dailyLeaseAmountMinor,
        driverId: dailyLease.driverId,
        driverName: driver.name,
      })
      .from(dailyLease)
      .innerJoin(driver, eq(driver.id, dailyLease.driverId))
      .innerJoin(dailyLeaseRate, isAmountInForce(today))
      .where(ofVehicle)
      .orderBy(desc(dailyLease.effectiveFrom)),
    db
      .select({
        dailyLeaseId: dailyLeaseRate.dailyLeaseId,
        dailyLeaseAmountMinor: dailyLeaseRate.dailyLeaseAmountMinor,
        effectiveFrom: dailyLeaseRate.effectiveFrom,
        effectiveTo: dailyLeaseRate.effectiveTo,
      })
      .from(dailyLeaseRate)
      .innerJoin(dailyLease, eq(dailyLease.id, dailyLeaseRate.dailyLeaseId))
      .where(
        and(
          ofVehicle,
          or(
            isNull(dailyLease.effectiveTo),
            lte(dailyLeaseRate.effectiveFrom, dailyLease.effectiveTo),
          ),
        ),
      )
      .orderBy(asc(dailyLeaseRate.effectiveFrom)),
  ]);
  return leases.map((lease) => ({
    ...lease,
    amounts: agreed
      .filter(({ dailyLeaseId }) => dailyLeaseId === lease.id)
      .map(({ dailyLeaseId: _, ...amount }) => amount),
  }));
}
