import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  max,
  ne,
  or,
  sql,
} from "drizzle-orm";
import type { Reader, Tx, Writer } from "../db/client.js";
import {
  accountingPeriod,
  billingPeriod,
  business,
  customer,
  dailyLease,
  dayRecord,
  driver,
  lease,
  leaseDayException,
  vehicle,
  vehicleDayAllocation,
} from "../db/schema.js";
import { VOIDED_BY_A_SKIP_SINCE_UNDONE } from "./day-record.js";
import { IS_A_RENTAL_WITH_DAYS } from "./lease.js";
import type { NewAllocationDay } from "./trip.js";

type ReadDb = Reader | Writer | Tx;
type WriteDb = Writer | Tx;

/**
 * P13's own read layer. Every function here is deliberately **unscoped by
 * `business_id`** — CLAUDE.md's tenancy rule ("never taken from a request
 * body or query param") exists to stop a request from crossing tenants, and
 * a scheduled job is not a request: there is no token, no caller, nothing to
 * confuse one business's row for another's. A Cron Trigger fires once for
 * the whole Worker and must see every business to do its job at all.
 */

export interface ActiveLeaseForCalendar {
  id: string;
  businessId: string;
  vehicleId: string;
  startDate: string;
  endDate: string | null;
}

/** DM §4.1: arrangement A's calendar extends through `end_date`, or to the rolling horizon when open-ended. */
export async function listActiveLeasesForCalendar(db: ReadDb): Promise<ActiveLeaseForCalendar[]> {
  const rows = await db
    .select({
      id: lease.id,
      businessId: lease.businessId,
      vehicleId: lease.vehicleId,
      startDate: lease.startDate,
      endDate: lease.endDate,
    })
    .from(lease)
    .where(eq(lease.status, "active"))
    // The incoming rental first, so a changeover day goes to it (W-46).
    .orderBy(desc(lease.startDate));
  return rows;
}

export interface ActiveDailyLeaseForCalendar {
  id: string;
  businessId: string;
  vehicleId: string;
  driverId: string;
  patternType: "every_day" | "alternate" | "weekdays";
  patternWeekdays: number[] | null;
  effectiveFrom: string;
  effectiveTo: string | null;
}

/** DM §4.1: arrangement B's calendar extends to the rolling horizon, written by `generate-day-cards` alongside each `day_record`. `effectiveTo` in the future still counts as active for today's run, and so does one that ended inside the open month (GAP-276): its days may still be missing cards. `businessId` narrows it to one business for the paths a person takes; the job sees all of them. */
export async function listActiveDailyLeasesForCalendar(
  db: ReadDb,
  today: string,
  businessId?: string,
): Promise<ActiveDailyLeaseForCalendar[]> {
  const rows = await db
    .select({
      id: dailyLease.id,
      businessId: dailyLease.businessId,
      vehicleId: dailyLease.vehicleId,
      driverId: dailyLease.driverId,
      patternType: dailyLease.patternType,
      patternWeekdays: dailyLease.patternWeekdays,
      effectiveFrom: dailyLease.effectiveFrom,
      effectiveTo: dailyLease.effectiveTo,
    })
    .from(dailyLease)
    // GAP-178/B13: an archived driver stops earning day cards. Archiving
    // checks only for *open money* (W-60), so a driver whose dues are all
    // settled can be archived with a daily lease still active — and this
    // query, which reads the lease and never the driver, would go on minting
    // a `day_record` for him every night. Migration 0031's trigger now
    // refuses those inserts, which would turn a quiet wrong number into a
    // nightly failure for that business; the fix belongs here, where the
    // wrong number was.
    .innerJoin(driver, eq(driver.id, dailyLease.driverId))
    // GAP-264: and an archived vehicle, for the same reason. Archiving now
    // refuses while a daily lease runs, so this only ever leaves out one
    // archived before migration 0044.
    .innerJoin(vehicle, eq(vehicle.id, dailyLease.vehicleId))
    .where(
      and(
        or(
          isNull(dailyLease.effectiveTo),
          gte(dailyLease.effectiveTo, today),
          sql`EXISTS (SELECT 1 FROM ${accountingPeriod} WHERE ${accountingPeriod.businessId} = ${dailyLease.businessId} AND ${accountingPeriod.status} = 'open' AND ${accountingPeriod.periodStart} <= ${dailyLease.effectiveTo})`,
        ),
        businessId === undefined ? undefined : eq(dailyLease.businessId, businessId),
        isNull(driver.voidedAt),
        eq(vehicle.lifecycle, "active"),
      ),
    );
  return rows as ActiveDailyLeaseForCalendar[];
}

/**
 * F-9.1: daily leases the job no longer serves because the driver or the
 * vehicle is archived, each ending no later than the day that happened. No
 * card can be made for their unrecorded days, but a close must still count
 * them: they are days nobody has answered. An archived vehicle with no day
 * recorded (before 0044) says nothing about which days, so it is left out.
 */
export async function listArchivedDailyLeasesForCount(
  db: ReadDb,
  businessId: string,
  from: string,
): Promise<ActiveDailyLeaseForCalendar[]> {
  const driverArchivedOn = sql`(${driver.voidedAt} AT TIME ZONE ${business.timezone})::date`;
  // LEAST passes over nulls, so this is the first of whichever have happened.
  const lastDay = sql<string>`LEAST(${dailyLease.effectiveTo}, ${driverArchivedOn}, ${vehicle.archivedOn})`;
  const rows = await db
    .select({
      id: dailyLease.id,
      businessId: dailyLease.businessId,
      vehicleId: dailyLease.vehicleId,
      driverId: dailyLease.driverId,
      patternType: dailyLease.patternType,
      patternWeekdays: dailyLease.patternWeekdays,
      effectiveFrom: dailyLease.effectiveFrom,
      effectiveTo: sql<string>`${lastDay}::text`,
    })
    .from(dailyLease)
    .innerJoin(driver, eq(driver.id, dailyLease.driverId))
    .innerJoin(vehicle, eq(vehicle.id, dailyLease.vehicleId))
    .innerJoin(business, eq(business.id, dailyLease.businessId))
    .where(
      and(
        eq(dailyLease.businessId, businessId),
        or(isNotNull(driver.voidedAt), ne(vehicle.lifecycle, "active")),
        or(eq(vehicle.lifecycle, "active"), isNotNull(vehicle.archivedOn)),
        sql`${lastDay} >= ${from}::date`,
      ),
    );
  return rows as ActiveDailyLeaseForCalendar[];
}

/** GAP-276: what `planLeaseDays` needs to know about a set of daily leases over a range of days. */
export interface LeaseDayFacts {
  /** The calendar's rows, in no order. A day can have a booking and holds together: `domain/day-holder.ts` says who has it. */
  holders: { vehicleId: string; businessDate: string; sourceId: string; isHold: boolean }[];
  /** The rentals themselves: their days are only reserved from the night the job first sees them. */
  rentals: { id: string; vehicleId: string; startDate: string; endDate: string | null }[];
  skipped: { dailyLeaseId: string; businessDate: string }[];
  /** Voided cards included, except one whose skip was undone (GAP-281). `ran`: the vehicle worked that day. */
  cards: {
    dailyLeaseId: string;
    vehicleId: string;
    businessDate: string;
    voided: boolean;
    ran: boolean;
  }[];
}

/** Four bulk reads whatever the number of leases (IG §2). Ids come from rows already scoped by the caller. */
export async function readLeaseDayFacts(
  db: ReadDb,
  leases: readonly { id: string; vehicleId: string }[],
  from: string,
  to: string,
): Promise<LeaseDayFacts> {
  if (leases.length === 0) return { holders: [], rentals: [], skipped: [], cards: [] };
  const vehicleIds = [...new Set(leases.map((l) => l.vehicleId))];
  const [holders, rentals, skipped, cards] = await Promise.all([
    db
      .select({
        vehicleId: vehicleDayAllocation.vehicleId,
        businessDate: vehicleDayAllocation.businessDate,
        sourceId: vehicleDayAllocation.sourceId,
        isHold: vehicleDayAllocation.isHold,
      })
      .from(vehicleDayAllocation)
      .where(
        and(
          inArray(vehicleDayAllocation.vehicleId, vehicleIds),
          gte(vehicleDayAllocation.businessDate, from),
          lte(vehicleDayAllocation.businessDate, to),
          isNull(vehicleDayAllocation.voidedAt), // D-11/W-58 — a voided day is a freed day (GAP-118)
        ),
      ),
    db
      .select({
        id: lease.id,
        vehicleId: lease.vehicleId,
        startDate: lease.startDate,
        endDate: lease.endDate,
      })
      .from(lease)
      .where(
        and(
          inArray(lease.vehicleId, vehicleIds),
          IS_A_RENTAL_WITH_DAYS,
          lte(lease.startDate, to),
          or(isNull(lease.endDate), gte(lease.endDate, from)),
        ),
      ),
    db
      .select({
        dailyLeaseId: leaseDayException.dailyLeaseId,
        businessDate: leaseDayException.exceptionDate,
      })
      .from(leaseDayException)
      .where(
        and(
          inArray(
            leaseDayException.dailyLeaseId,
            leases.map((l) => l.id),
          ),
          gte(leaseDayException.exceptionDate, from),
          lte(leaseDayException.exceptionDate, to),
          isNull(leaseDayException.voidedAt),
        ),
      ),
    db
      .select({
        dailyLeaseId: dayRecord.dailyLeaseId,
        vehicleId: dayRecord.vehicleId,
        businessDate: dayRecord.businessDate,
        state: dayRecord.state,
        voidedAt: dayRecord.voidedAt,
      })
      .from(dayRecord)
      .where(
        and(
          inArray(dayRecord.vehicleId, vehicleIds),
          gte(dayRecord.businessDate, from),
          lte(dayRecord.businessDate, to),
          sql`NOT ${VOIDED_BY_A_SKIP_SINCE_UNDONE}`,
        ),
      ),
  ]);
  return {
    holders,
    rentals,
    skipped,
    cards: cards.map(({ voidedAt, state, ...card }) => ({
      ...card,
      voided: voidedAt !== null,
      ran: state.startsWith("ran_"),
    })),
  };
}

/**
 * GAP-276: the lease's last day as it stands now, held until this transaction
 * ends. The job lists every lease first and reaches each one later; one ended
 * in between must not have its freed days reserved again. A confirm takes it
 * too, before it reads anything about the day (GAP-316).
 */
export async function lockDailyLeaseEnd(
  tx: Tx,
  dailyLeaseId: string,
): Promise<{ effectiveTo: string | null } | undefined> {
  const rows = await tx
    .select({ effectiveTo: dailyLease.effectiveTo })
    .from(dailyLease)
    .where(eq(dailyLease.id, dailyLeaseId))
    .for("share");
  return rows[0];
}

export interface DayHolderRow {
  businessDate: string;
  sourceType: string;
  sourceId: string;
  isHold: boolean;
}

/**
 * GAP-276/GAP-277: who has these days reserved, read under a lock that a
 * booking, a skip or a driver change must wait for, since each of them voids
 * or changes the reservation first. Whoever holds the lock sees the other's
 * finished work, so a card is never made for a day a trip is taking at the
 * same moment. Only means anything inside a transaction. Oldest first, so two
 * callers take the rows in the same order.
 *
 * GAP-390: every row of a day, in no order of their own. A hold shares its day
 * with the booking that has it, so who has it is `domain/day-holder.ts`'s to say.
 */
export async function lockDayHolders(
  tx: Tx,
  vehicleId: string,
  dates: readonly string[],
): Promise<DayHolderRow[]> {
  if (dates.length === 0) return [];
  return tx
    .select({
      businessDate: vehicleDayAllocation.businessDate,
      sourceType: vehicleDayAllocation.sourceType,
      sourceId: vehicleDayAllocation.sourceId,
      isHold: vehicleDayAllocation.isHold,
    })
    .from(vehicleDayAllocation)
    .where(
      and(
        eq(vehicleDayAllocation.vehicleId, vehicleId),
        inArray(vehicleDayAllocation.businessDate, [...dates]),
        isNull(vehicleDayAllocation.voidedAt),
      ),
    )
    .orderBy(asc(vehicleDayAllocation.businessDate))
    .for("share");
}

/**
 * GAP-179/B29: the dates already claimed on these vehicles' calendars, for
 * every vehicle in one round trip instead of one per lease. `generateDayCards`
 * ran a single-vehicle version inside its `for (const l of activeLeases)` loop, so
 * a fleet of N leased vehicles cost N sequential reads on a Cron Trigger —
 * `api/CLAUDE.md`'s bounded-CPU rule ("bulk work is `insert … select`, never
 * a loop issuing one query per row"), on the one code path that scans every
 * business at once and therefore grows fastest.
 *
 * Takes the **widest** window the caller will need rather than each lease's
 * own `rangeEnd`, which differ. That is deliberate and safe: every range
 * starts at `today` and ends at or before the horizon, so one query over
 * `[today, horizonEnd]` is a superset of all of them, and each lease then
 * reads only the dates inside its own range out of the returned set. A
 * vehicle with no allocated days is absent from the map, not an empty entry —
 * callers use `?? EMPTY`, the same "trust the seed" shape used elsewhere.
 *
 * Rentals (arrangement A) only. A daily lease has to know *who* has a day, not
 * just that somebody does (GAP-276): `readLeaseDayFacts` above.
 *
 * A day only on hold is not claimed (ST-5): the rental reserves it, and a hold
 * confirmed afterwards is refused.
 */
export async function listAllocatedDatesForVehicles(
  db: ReadDb,
  vehicleIds: readonly string[],
  from: string,
  to: string,
): Promise<Map<string, Set<string>>> {
  const byVehicle = new Map<string, Set<string>>();
  if (vehicleIds.length === 0) return byVehicle;

  const rows = await db
    .select({
      vehicleId: vehicleDayAllocation.vehicleId,
      businessDate: vehicleDayAllocation.businessDate,
    })
    .from(vehicleDayAllocation)
    .where(
      and(
        inArray(vehicleDayAllocation.vehicleId, [...new Set(vehicleIds)]),
        gte(vehicleDayAllocation.businessDate, from),
        lte(vehicleDayAllocation.businessDate, to),
        eq(vehicleDayAllocation.isHold, false),
        isNull(vehicleDayAllocation.voidedAt), // D-11/W-58 — a voided day is a freed day (GAP-118)
      ),
    );
  for (const r of rows) {
    let dates = byVehicle.get(r.vehicleId);
    if (dates === undefined) {
      dates = new Set<string>();
      byVehicle.set(r.vehicleId, dates);
    }
    dates.add(r.businessDate);
  }
  return byVehicle;
}

export interface LeaseDueForBillingPeriod {
  id: string;
  businessId: string;
}

/** `generate-billing-periods` (TS §4): every active lease whose latest billing period has already ended — the ones the cron's own re-run of `generateNextBillingPeriod` needs to catch up. Two bulk reads (IG §2), joined in JS, rather than a per-lease query for "what's the latest period." */
export interface OpenPeriodForCron {
  id: string;
  businessId: string;
  periodStart: string;
}

/** `generate-management-fee` (TS §4): every business's own currently open period — `one_open_period` (migration 0001) guarantees at most one row per business, so this is the whole population the generator needs to catch up. */
export async function listOpenPeriodsForCron(db: ReadDb): Promise<OpenPeriodForCron[]> {
  return db
    .select({
      id: accountingPeriod.id,
      businessId: accountingPeriod.businessId,
      periodStart: accountingPeriod.periodStart,
    })
    .from(accountingPeriod)
    .where(eq(accountingPeriod.status, "open"));
}

export async function listLeasesDueForNextBillingPeriod(
  db: ReadDb,
  today: string,
): Promise<LeaseDueForBillingPeriod[]> {
  const activeLeases = await db
    .select({ id: lease.id, businessId: lease.businessId })
    .from(lease)
    // GAP-178/B13: same reason as `listActiveDailyLeasesForCalendar` above,
    // one arrangement over — an archived customer must stop being raised a
    // monthly rent due. Rolling the period for one would insert an
    // `obligation` naming him, which migration 0031's trigger refuses.
    .innerJoin(customer, eq(customer.id, lease.customerId))
    .where(and(eq(lease.status, "active"), isNull(customer.voidedAt)));
  if (activeLeases.length === 0) return [];

  const latestPeriodEnds = await db
    .select({ leaseId: billingPeriod.leaseId, latestPeriodEnd: max(billingPeriod.periodEnd) })
    .from(billingPeriod)
    .groupBy(billingPeriod.leaseId);
  const latestByLease = new Map(latestPeriodEnds.map((r) => [r.leaseId, r.latestPeriodEnd]));

  return activeLeases.filter((l) => {
    const latestPeriodEnd = latestByLease.get(l.id);
    return latestPeriodEnd !== undefined && latestPeriodEnd !== null && latestPeriodEnd < today;
  });
}

/**
 * `generate-day-cards`'s own insert — deliberately distinct from
 * `insertAllocationDays` (queries/trip.ts), which a real trip booking must
 * still use: a genuine INV-1 conflict there is a 409 the caller needs to
 * see, never silently dropped. Here, a conflict only ever means a concurrent
 * run (or the up-front read) got there
 * first, and "a job that fires twice is a no-op" (CLAUDE.md → Writes) is the
 * whole point.
 */
export async function insertAllocationDaysIdempotent(
  db: WriteDb,
  days: NewAllocationDay[],
): Promise<void> {
  if (days.length === 0) return;
  await db.insert(vehicleDayAllocation).values(days).onConflictDoNothing();
}

export interface NewDayRecordForCron {
  id: string;
  businessId: string;
  dailyLeaseId: string;
  vehicleId: string;
  driverId: string;
  businessDate: string;
  expectedMinor: bigint;
  postedPeriodId: string;
}

/** `generate-day-cards`'s own paired insert, always `state='open'` (the schema default) — the same idempotent-by-conflict reasoning as `insertAllocationDaysIdempotent` above, backed by `day_record`'s own `(daily_lease_id, business_date)` unique index. */
export async function insertDayRecordsIdempotent(
  db: WriteDb,
  rows: NewDayRecordForCron[],
): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insert(dayRecord)
    .values(rows.map((r) => ({ ...r, state: "open" as const })))
    .onConflictDoNothing();
}
