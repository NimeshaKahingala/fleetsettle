import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { Reader, Tx, Writer } from "../db/client.js";
import { customer, dailyLease, lease, trip, vehicleDayAllocation } from "../db/schema.js";

type WriteDb = Writer | Tx;
type ReadDb = Reader | Writer | Tx;

export interface NewLease {
  id: string;
  businessId: string;
  vehicleId: string;
  customerId: string;
  status: "active";
  startDate: string;
  endDate?: string;
  billingDay: number;
  rentAmountMinor: bigint;
  mileageDailyLimitKm?: number;
  mileageExcessRateMinor?: bigint;
  reminderDaysBefore?: number;
}

export async function insertLease(db: WriteDb, values: NewLease): Promise<void> {
  await db.insert(lease).values(values);
}

export interface LeaseRow {
  id: string;
  vehicleId: string;
  customerId: string;
  status: "draft" | "active" | "closing" | "closed";
  startDate: string;
  endDate: string | null;
  billingDay: number;
  rentAmountMinor: bigint;
  mileageDailyLimitKm: number | null;
  mileageExcessRateMinor: bigint | null;
  reminderDaysBefore: number;
}

const COLUMNS = {
  id: lease.id,
  vehicleId: lease.vehicleId,
  customerId: lease.customerId,
  status: lease.status,
  startDate: lease.startDate,
  endDate: lease.endDate,
  billingDay: lease.billingDay,
  rentAmountMinor: lease.rentAmountMinor,
  mileageDailyLimitKm: lease.mileageDailyLimitKm,
  mileageExcessRateMinor: lease.mileageExcessRateMinor,
  reminderDaysBefore: lease.reminderDaysBefore,
};

/** Scoped by `businessId` — the same shape every P2+ read gets (CLAUDE.md → Tenancy). */
export async function findLeaseForBusiness(
  db: ReadDb,
  businessId: string,
  leaseId: string,
  forUpdate = false,
): Promise<LeaseRow | undefined> {
  const query = db
    .select(COLUMNS)
    .from(lease)
    .where(and(eq(lease.id, leaseId), eq(lease.businessId, businessId)))
    .limit(1);
  const rows = await (forUpdate ? query.for("update") : query);
  return rows[0] as LeaseRow | undefined;
}

/**
 * F-2.5/UC-17: old periods keep their old figure (already frozen onto
 * `billing_period` at generation time) — this only changes what the
 * *next* generated period picks up.
 *
 * NL-2, 31 Aug 2026: `businessId` in the `WHERE` — defence in depth. Every
 * caller already resolves the lease through `findLeaseForBusiness` first, so
 * this closes no live route; it makes a write that already cannot cross a
 * tenant boundary say so in its own `WHERE` clause too, rather than trusting
 * the caller silently. The rule this PR applies across the layer: a write
 * scoped only by a row id is one refactor away from being reachable with an
 * id the caller never proved it owns, and the cost of saying so in the
 * `WHERE` is a single extra predicate.
 */
export async function updateLeaseTerms(
  db: WriteDb,
  businessId: string,
  leaseId: string,
  values: {
    rentAmountMinor: bigint;
    mileageDailyLimitKm?: number;
    mileageExcessRateMinor?: bigint;
  },
): Promise<void> {
  await db
    .update(lease)
    .set({
      rentAmountMinor: values.rentAmountMinor,
      ...(values.mileageDailyLimitKm !== undefined
        ? { mileageDailyLimitKm: values.mileageDailyLimitKm }
        : {}),
      ...(values.mileageExcessRateMinor !== undefined
        ? { mileageExcessRateMinor: values.mileageExcessRateMinor }
        : {}),
    })
    .where(and(eq(lease.id, leaseId), eq(lease.businessId, businessId)));
}

/** F-3.4/UC-12/D-7: rent_treatment='extend' pushes the term out — the `lease_extension` row is the audit trail for why; this is the plain field update it accompanies. */
export async function updateLeaseEndDate(
  db: WriteDb,
  leaseId: string,
  endDate: string,
): Promise<void> {
  await db.update(lease).set({ endDate }).where(eq(lease.id, leaseId));
}

/**
 * F-2.6/UC-16 step 1: "stop the clock" — no further billing periods generate
 * once status leaves `active` (`generateNextBillingPeriodTx`'s own guard),
 * so this single update is the entire step.
 *
 * `finalPeriodTreatment` (step 1's own choice — full/days-used/agreed) and
 * `closedAt` (GAP-141, 19 Aug 2026 live QA pass, F-4) — neither was ever
 * written before: the wizard asked the user for the first and computed the
 * second implicitly, then discarded both. `closedAt` is set automatically
 * whenever `status` is `"closed"`, the same `closedAt: sql\`now()\`` pattern
 * `accounting-period.ts`'s own `closePeriodRow` already uses, rather than a
 * separate parameter a future caller could pass the wrong status alongside.
 */
export async function updateLeaseStatus(
  db: WriteDb,
  leaseId: string,
  status: LeaseRow["status"],
  endDate?: string,
  finalPeriodTreatment?: string,
): Promise<void> {
  await db
    .update(lease)
    .set({
      status,
      ...(endDate !== undefined ? { endDate } : {}),
      ...(finalPeriodTreatment !== undefined ? { finalPeriodTreatment } : {}),
      ...(status === "closed" ? { closedAt: sql`now()` } : {}),
    })
    .where(eq(lease.id, leaseId));
}

/** F-2.6/UC-16 step 7: "car marked available" — this lease's own future occupancy, beyond the day it actually closed on, freed the same way F-5.5 frees a cancelled trip's (`deleteAllocationDaysForTrip`). Days up to and including the closing date stay — they happened. D-11/W-58: voided, never deleted (DM §4.1). */
export async function deleteLeaseAllocationAfter(
  db: WriteDb,
  leaseId: string,
  afterDate: string,
  voidedBy: string,
): Promise<void> {
  await db
    .update(vehicleDayAllocation)
    .set({ voidedAt: sql`now()`, voidedReason: "Lease closed", voidedBy })
    .where(
      and(
        eq(vehicleDayAllocation.sourceType, "lease"),
        eq(vehicleDayAllocation.sourceId, leaseId),
        gt(vehicleDayAllocation.businessDate, afterDate),
        isNull(vehicleDayAllocation.voidedAt),
      ),
    );
}

export interface VehicleLeaseHistoryRow {
  id: string;
  status: "draft" | "active" | "closing" | "closed";
  startDate: string;
  endDate: string | null;
  rentAmountMinor: bigint;
  customerId: string;
  customerName: string;
}

/** GAP-278: `neverRan` (shared) in SQL — cancelled before it started. Only for a query over `lease` unaliased. */
export const RENTAL_NEVER_RAN = sql`(lease.status = 'closed' AND lease.end_date < lease.start_date)`;

/** Vehicle overview's history tab (Web-P5): every arrangement-A period this vehicle has had, customer already joined (IG §2), most recent first. A rental cancelled before it started is not one. */
export async function listLeasesForVehicle(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
): Promise<VehicleLeaseHistoryRow[]> {
  const rows = await db
    .select({
      id: lease.id,
      status: lease.status,
      startDate: lease.startDate,
      endDate: lease.endDate,
      rentAmountMinor: lease.rentAmountMinor,
      customerId: lease.customerId,
      customerName: customer.name,
    })
    .from(lease)
    .innerJoin(customer, eq(customer.id, lease.customerId))
    .where(
      and(
        eq(lease.businessId, businessId),
        eq(lease.vehicleId, vehicleId),
        sql`${RENTAL_NEVER_RAN} IS NOT TRUE`,
      ),
    )
    .orderBy(desc(lease.startDate));
  return rows as VehicleLeaseHistoryRow[];
}

/**
 * §6.7's borne-by default for arrangement A — "the customer" is whoever
 * held the vehicle on `asOf` (GAP-56), by `startDate`/`endDate`, never by
 * `status`: a lease that has since moved to `closing`/`closed` still had a
 * customer on the date being asked about, and `endDate` is set to the real
 * closing date at that transition (`updateLeaseStatus`), so it stays
 * accurate for history. `status = 'draft'` is unreachable in practice —
 * `startLease` always inserts `'active'` directly — so no status filter is
 * needed to exclude it. None found means between rentals as of that date,
 * and the caller falls back to `us`.
 *
 * The newest first: on a changeover day two rentals name it, and it is the
 * incoming one's (W-46).
 */
export async function findActiveLeaseForVehicle(
  db: ReadDb,
  vehicleId: string,
  asOf: string,
): Promise<{ customerId: string } | undefined> {
  const rows = await db
    .select({ customerId: lease.customerId })
    .from(lease)
    .where(
      and(
        eq(lease.vehicleId, vehicleId),
        lte(lease.startDate, asOf),
        or(isNull(lease.endDate), gte(lease.endDate, asOf)),
      ),
    )
    .orderBy(desc(lease.startDate), desc(lease.createdAt))
    .limit(1);
  return rows[0];
}

/**
 * F-1.2/UC-94/GAP-54: the arrangement-change precondition — "no open
 * lease… conflicting with the effective date." Unlike `findActiveLeaseForVehicle`
 * above (a borne-by default, any date range), this filters `status`: a
 * lease not yet `closed` carries a deposit/mileage/billing commitment
 * F-2.6's own multi-step flow exists to unwind, so it blocks the change
 * regardless of its own date range.
 */
export async function findOpenLeaseForVehicle(
  db: ReadDb,
  vehicleId: string,
): Promise<{ id: string } | undefined> {
  const rows = await db
    .select({ id: lease.id })
    .from(lease)
    .where(and(eq(lease.vehicleId, vehicleId), inArray(lease.status, ["active", "closing"])))
    .limit(1);
  return rows[0];
}

/**
 * GAP-276: a rental that had, or has, the vehicle on the days its dates cover.
 * Wider than "open" below, because a finished rental's days were still a
 * rental's. Not a draft, and not a closed one with no last day recorded, which
 * says nothing about when it ended. Only for a query over `lease` unaliased.
 */
export const IS_A_RENTAL_WITH_DAYS = sql`(lease.status IN ('active', 'closing') OR (lease.status = 'closed' AND lease.end_date IS NOT NULL))`;

/** Migration 0047's reading of which days are a rental's own (W-46), so nothing here restates it. Only for a query over `lease` unaliased. */
const CLAIMED_DAYS = sql`lease_claimed_days(lease.status, lease.start_date, lease.end_date)`;

/** GAP-334: a rental that ran for one day and was closed on it. `RENTAL_NEVER_RAN` ends before it starts, so it is not one. */
const RAN_FOR_ONE_DAY = sql`(lease.status = 'closed' AND lease.end_date = lease.start_date)`;

/**
 * GAP-160/GAP-334: the first rental with any of these days, for a trip. Asked
 * of the rental's own dates, because the calendar holds its days only from the
 * start of the open month it was entered in to 90 days ahead.
 *
 * Which days a rental has is migration 0047's answer, the one another rental
 * gets: a closed one keeps its days up to its last, which is the handover day
 * and is left to whatever comes next (W-46); one cancelled before it started
 * has none. ⚑ Until a rental is closed its last day is its own against a trip
 * as well: the vehicle may not be back, and more days can still be added.
 * ⚑ A closed rental of one day keeps that day against a trip too, though not
 * against another rental: it is all the rent was for, so nothing is handed over.
 *
 * `closedToo` is false only for placing a hold, which bills nothing (ST-5).
 */
export async function findLeaseOverlappingRange(
  db: ReadDb,
  vehicleId: string,
  startDate: string,
  endDate: string,
  closedToo: boolean,
): Promise<
  | {
      id: string;
      customerId: string;
      status: "active" | "closing" | "closed";
      startDate: string;
      endDate: string | null;
    }
  | undefined
> {
  const notClosed = inArray(lease.status, ["active", "closing"]);
  const rows = await db
    .select({
      id: lease.id,
      customerId: lease.customerId,
      status: sql<"active" | "closing" | "closed">`${lease.status}`,
      startDate: lease.startDate,
      endDate: lease.endDate,
    })
    .from(lease)
    .where(
      and(
        eq(lease.vehicleId, vehicleId),
        closedToo ? undefined : notClosed,
        or(
          sql`${CLAIMED_DAYS} && daterange(${startDate}::date, ${endDate}::date, '[]')`,
          and(
            or(notClosed, RAN_FOR_ONE_DAY),
            gte(lease.endDate, startDate),
            lte(lease.endDate, endDate),
          ),
        ),
      ),
    )
    .orderBy(asc(lease.startDate), asc(lease.createdAt))
    .limit(1);
  return rows[0];
}

export interface LeaseOnDates {
  id: string;
  customerId: string;
  customerName: string;
  status: "active" | "closing" | "closed";
  startDate: string;
  endDate: string | null;
}

/** GAP-278: the rental that `assert_lease_days_free()` refused a new one for. Oldest first, the order a person would look for them in. */
export async function findLeaseClaimingDates(
  db: ReadDb,
  businessId: string,
  vehicleId: string,
  startDate: string,
  endDate: string | null,
): Promise<LeaseOnDates | undefined> {
  const rows = await db
    .select({
      id: lease.id,
      customerId: lease.customerId,
      customerName: customer.name,
      status: lease.status,
      startDate: lease.startDate,
      endDate: lease.endDate,
    })
    .from(lease)
    .innerJoin(customer, eq(customer.id, lease.customerId))
    .where(
      and(
        eq(lease.businessId, businessId),
        eq(lease.vehicleId, vehicleId),
        sql`${CLAIMED_DAYS} && lease_claimed_days('active', ${startDate}::date, ${endDate}::date)`,
      ),
    )
    .orderBy(asc(lease.startDate), asc(lease.createdAt))
    .limit(1);
  return rows[0] as LeaseOnDates | undefined;
}

/** W-46: whether another rental takes `date`, which is the last day of `leaseId`. */
export async function isLastDayTakenByNextLease(
  db: ReadDb,
  vehicleId: string,
  leaseId: string,
  date: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: lease.id })
    .from(lease)
    .where(
      and(
        eq(lease.vehicleId, vehicleId),
        ne(lease.id, leaseId),
        sql`${CLAIMED_DAYS} @> ${date}::date`,
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** Days on the calendar for a rental that no longer has them (0047). Only for a query that joins `lease`. */
const reservedButNotClaimed = (vehicleId: string, from: string, to: string | null) =>
  and(
    eq(vehicleDayAllocation.sourceType, "lease"),
    eq(vehicleDayAllocation.sourceId, lease.id),
    eq(vehicleDayAllocation.vehicleId, vehicleId),
    gte(vehicleDayAllocation.businessDate, from),
    to !== null ? lte(vehicleDayAllocation.businessDate, to) : undefined,
    isNull(vehicleDayAllocation.voidedAt),
    sql`NOT ${CLAIMED_DAYS} @> ${vehicleDayAllocation.businessDate}`,
  );

/**
 * GAP-278: days still reserved for a rental that no longer has them, freed for
 * the one starting: the changeover day (W-46), and what a rental being closed
 * keeps reserved until its last step. Voided, never deleted (D-11).
 */
export async function releaseDaysNoLongerTheirLeases(
  db: WriteDb,
  vehicleId: string,
  from: string,
  to: string | null,
  voidedBy: string,
  voidedReason = "The next rental started",
): Promise<void> {
  await db
    .update(vehicleDayAllocation)
    .set({ voidedAt: sql`now()`, voidedReason, voidedBy })
    .from(lease)
    .where(reservedButNotClaimed(vehicleId, from, to));
}

/** GAP-334: a closed rental's last day, for the trip that takes it. Which rentals keep theirs is `findLeaseOverlappingRange`'s to say. */
const handoverDayForTrip = (vehicleId: string, from: string, to: string) =>
  and(
    eq(lease.status, "closed"),
    // Only that rental's row for its one day; any other it still has is freed.
    // IS NOT TRUE, because a closed rental may have no last day recorded.
    sql`(${RAN_FOR_ONE_DAY} AND ${vehicleDayAllocation.businessDate} = lease.start_date) IS NOT TRUE`,
    reservedButNotClaimed(vehicleId, from, to),
  );

/** GAP-334: `releaseDaysNoLongerTheirLeases` for a trip taking the vehicle. */
export async function releaseHandoverDaysForTrip(
  db: WriteDb,
  vehicleId: string,
  from: string,
  to: string,
  voidedBy: string,
): Promise<void> {
  await db
    .update(vehicleDayAllocation)
    .set({ voidedAt: sql`now()`, voidedReason: "A trip took the handover day", voidedBy })
    .from(lease)
    .where(handoverDayForTrip(vehicleId, from, to));
}

/** GAP-334: the days `releaseHandoverDaysForTrip` would free, so a refusal does not blame them. */
export async function listHandoverDaysFreeForTrip(
  db: ReadDb,
  vehicleId: string,
  from: string,
  to: string,
): Promise<Set<string>> {
  const rows = await db
    .select({ businessDate: vehicleDayAllocation.businessDate })
    .from(vehicleDayAllocation)
    .innerJoin(lease, eq(vehicleDayAllocation.sourceId, lease.id))
    .where(handoverDayForTrip(vehicleId, from, to));
  return new Set(rows.map((r) => r.businessDate));
}

export interface BookingOnDates {
  sourceType: "trip" | "daily_lease";
  sourceId: string;
  /** The first of the dates asked about that it has. */
  businessDate: string;
}

/**
 * GAP-278: the first trip or daily lease on any day of these dates, however
 * far off. A trip reserves all its days when it is booked, so the calendar
 * answers for it at any distance. A daily lease reserves only as far as
 * `horizonEnd`; past that its own dates answer. A hold is not a booking (ST-5).
 *
 * What the calendar does not say, `domain/first-day-taken.ts` adds. Ask there.
 */
export async function findBookingOnDates(
  db: ReadDb,
  vehicleId: string,
  from: string,
  to: string | null,
  horizonEnd: string,
): Promise<BookingOnDates | undefined> {
  const reserved = await db
    .select({
      sourceType: vehicleDayAllocation.sourceType,
      sourceId: vehicleDayAllocation.sourceId,
      businessDate: vehicleDayAllocation.businessDate,
    })
    .from(vehicleDayAllocation)
    .where(
      and(
        eq(vehicleDayAllocation.vehicleId, vehicleId),
        ne(vehicleDayAllocation.sourceType, "lease"),
        eq(vehicleDayAllocation.isHold, false),
        isNull(vehicleDayAllocation.voidedAt),
        gte(vehicleDayAllocation.businessDate, from),
        to !== null ? lte(vehicleDayAllocation.businessDate, to) : undefined,
      ),
    )
    .orderBy(asc(vehicleDayAllocation.businessDate))
    .limit(1);
  if (reserved[0] !== undefined) return reserved[0] as BookingOnDates;

  if (to !== null && to <= horizonEnd) return undefined;
  const later = await db
    .select({ id: dailyLease.id, effectiveFrom: dailyLease.effectiveFrom })
    .from(dailyLease)
    .where(
      and(
        eq(dailyLease.vehicleId, vehicleId),
        to !== null ? lte(dailyLease.effectiveFrom, to) : undefined,
        or(
          isNull(dailyLease.effectiveTo),
          and(gt(dailyLease.effectiveTo, horizonEnd), gte(dailyLease.effectiveTo, from)),
        ),
      ),
    )
    .orderBy(asc(dailyLease.effectiveFrom))
    .limit(1);
  if (later[0] === undefined) return undefined;
  const { id, effectiveFrom } = later[0];
  return {
    sourceType: "daily_lease",
    sourceId: id,
    businessDate: effectiveFrom > from ? effectiveFrom : from,
  };
}

/**
 * GAP-396: every day of these dates a trip or a daily lease has on the calendar,
 * in order. `findBookingOnDates` gives the first; a refusal that says what to do
 * needs them all. `tripClosed`: that trip can no longer be cancelled.
 */
export async function listBookedDays(
  db: ReadDb,
  vehicleId: string,
  from: string,
  to: string | null,
): Promise<(BookingOnDates & { tripClosed: boolean })[]> {
  const rows = await db
    .select({
      sourceType: vehicleDayAllocation.sourceType,
      sourceId: vehicleDayAllocation.sourceId,
      businessDate: vehicleDayAllocation.businessDate,
      tripClosed: sql<boolean>`${trip.status} IS NOT DISTINCT FROM 'closed'`,
    })
    .from(vehicleDayAllocation)
    .leftJoin(
      trip,
      and(eq(vehicleDayAllocation.sourceType, "trip"), eq(trip.id, vehicleDayAllocation.sourceId)),
    )
    .where(
      and(
        eq(vehicleDayAllocation.vehicleId, vehicleId),
        ne(vehicleDayAllocation.sourceType, "lease"),
        eq(vehicleDayAllocation.isHold, false),
        isNull(vehicleDayAllocation.voidedAt),
        gte(vehicleDayAllocation.businessDate, from),
        to !== null ? lte(vehicleDayAllocation.businessDate, to) : undefined,
      ),
    )
    .orderBy(asc(vehicleDayAllocation.businessDate));
  return rows as (BookingOnDates & { tripClosed: boolean })[];
}

/**
 * GAP-396: the days of these dates that have a hold on them, each once and in
 * order, whatever else they have. With `goodOn`, only for a hold that has not
 * run out by that date: one that has may still have its days, until the next
 * booking or the nightly job releases them (ST-5).
 */
export async function listDaysWithAHold(
  db: ReadDb,
  vehicleId: string,
  from: string,
  to: string | null,
  goodOn?: string,
): Promise<string[]> {
  const rows = await db
    .selectDistinct({ businessDate: vehicleDayAllocation.businessDate })
    .from(vehicleDayAllocation)
    .where(
      and(
        eq(vehicleDayAllocation.vehicleId, vehicleId),
        eq(vehicleDayAllocation.isHold, true),
        isNull(vehicleDayAllocation.voidedAt),
        gte(vehicleDayAllocation.businessDate, from),
        to !== null ? lte(vehicleDayAllocation.businessDate, to) : undefined,
        goodOn !== undefined
          ? sql`NOT EXISTS (SELECT 1 FROM trip t
              WHERE t.id = ${vehicleDayAllocation.sourceId} AND t.hold_expires_on < ${goodOn}::date)`
          : undefined,
      ),
    )
    .orderBy(asc(vehicleDayAllocation.businessDate));
  return rows.map((r) => r.businessDate);
}
