import type { BusinessDate } from "@fleetsettle/shared";
import { addDays } from "@fleetsettle/shared";
import type { Tx, Writer } from "../db/client.js";
import { listDailyLeasesWithDaysFrom, type DailyLeaseRow } from "../queries/dailyLease.js";
import {
  findFirstDayRan,
  isRecorded,
  listLiveCardsFrom,
  type LeaseCardRow,
} from "../queries/day-record.js";
import { listBookedDays, listDaysWithAHold, type BookingOnDates } from "../queries/lease.js";
import { HORIZON_DAYS } from "./day-card-generation.js";
import { listDailyLeaseDaysOnHold, type AskingRental } from "./first-day-taken.js";

/** What frees a daily lease's days for a rental: one step for `end`, one for each day for the others. */
export type WayOut =
  | { how: "end"; lastDay: BusinessDate }
  | { how: "skip" | "not_run"; first: BusinessDate; last: BusinessDate };

export interface DailyLeaseInTheWay extends Pick<DailyLeaseRow, "effectiveFrom" | "effectiveTo"> {
  /** Its days that refuse the rental, in order. Never empty. */
  days: readonly [BusinessDate, ...BusinessDate[]];
  /** `goPastTheCalendar`. */
  goesPastTheCalendar: boolean;
  /** Its live cards from the first of `days` on. */
  cards: readonly Pick<LeaseCardRow, "businessDate" | "state" | "inClosedMonth">[];
  /** The days with a hold that has not run out. */
  held: ReadonlySet<string>;
}

/**
 * GAP-396: the one thing to suggest when a daily lease refuses a rental, or null
 * when nothing in the app frees all of its days.
 *
 * - **End it** the day before. Its last day must still be to come (F-4.8), which
 *   is also when the app offers it, and nothing may be recorded from there on.
 * - **Skip** each day (F-1.7). The app offers that until its last day has passed.
 * - **Record** each day as not run (F-4.4). Only a day on hold is then free, and
 *   only while the hold stands (F-2.1).
 *
 * An unrecorded card in a closed month cannot be voided, which rules out the
 * first two. ⚑ One day is skipped and several are ended: the smaller change, and
 * then the fewer steps.
 */
export function chooseWayOut(lease: DailyLeaseInTheWay, today: BusinessDate): WayOut | null {
  const { effectiveFrom, effectiveTo, days, cards } = lease;
  const [first] = days;
  const last = days.at(-1) ?? first;
  const stateOn = new Map(cards.map((card) => [card.businessDate, card.state]));
  const canVoidCards = !cards.some((card) => card.state === "open" && card.inClosedMonth);

  const canEnd =
    (effectiveTo === null || effectiveTo > today) &&
    first > effectiveFrom &&
    canVoidCards &&
    !cards.some(isRecorded);
  const canSkip =
    (effectiveTo === null || effectiveTo >= today) &&
    !lease.goesPastTheCalendar &&
    canVoidCards &&
    days.every((date) => (stateOn.get(date) ?? "open") === "open");
  const canRecord = days.every(
    (date) => date <= today && lease.held.has(date) && stateOn.get(date) === "open",
  );

  if (canEnd && !(canSkip && days.length === 1)) {
    return { how: "end", lastDay: addDays(first, -1) };
  }
  if (canSkip) return { how: "skip", first, last };
  return canRecord ? { how: "not_run", first, last } : null;
}

/** The way out as the end of "…, or <this> first". */
export function sayWayOut(way: WayOut): string {
  if (way.how === "end") return `end the daily lease on ${way.lastDay}`;
  const one = way.first === way.last;
  if (way.how === "skip") {
    return one
      ? `skip ${way.first} on the daily lease`
      : `skip each daily lease day from ${way.first} to ${way.last}`;
  }
  return one
    ? `record ${way.first} as "Didn't run" on Home`
    : `record each day from ${way.first} to ${way.last} as "Didn't run" on Home`;
}

/** The rental and the daily lease both go on past the days the calendar holds, where `findBookingOnDates` goes by the daily lease's own dates. */
function goPastTheCalendar(
  lease: Pick<DailyLeaseRow, "effectiveFrom" | "effectiveTo">,
  to: BusinessDate | null,
  horizonEnd: BusinessDate,
): boolean {
  const rentalReachesIt = to === null || (to > horizonEnd && to >= lease.effectiveFrom);
  return rentalReachesIt && (lease.effectiveTo === null || lease.effectiveTo > horizonEnd);
}

/** The daily lease's days among these, once each: a day can be both on the calendar and on hold. */
function daysOf(dailyLeaseId: string, inTheWay: readonly BookingOnDates[]): BusinessDate[] {
  const its = inTheWay.filter((day) => day.sourceId === dailyLeaseId);
  const days = new Set(its.map((day) => day.businessDate as BusinessDate));
  return [...days].sort((a, b) => (a < b ? -1 : 1));
}

/**
 * What would free the rest of the days a rental asked for, when `taken` is the
 * first that a daily lease has. Null when something on them cannot be freed at
 * all: a day the vehicle ran for a driver, a trip that is closed, or another
 * daily lease's day. Doing the rest would then be for nothing.
 *
 * Read only once a rental has been refused, so it decides nothing.
 */
export async function findWayOut(
  db: Tx | Writer,
  rental: AskingRental,
  taken: BookingOnDates,
  to: BusinessDate | null,
  today: BusinessDate,
): Promise<WayOut | null> {
  const { businessId, vehicleId } = rental;
  const from = taken.businessDate as BusinessDate;
  if ((await findFirstDayRan(db, vehicleId, from, to)) !== undefined) return null;
  const booked = await listBookedDays(db, vehicleId, from, to);
  if (booked.some((day) => day.tripClosed)) return null;

  const inTheWay = [...booked, ...(await listDailyLeaseDaysOnHold(db, rental, from, to, today))];
  const held = new Set(await listDaysWithAHold(db, vehicleId, from, to, today));
  const leases = await listDailyLeasesWithDaysFrom(db, businessId, vehicleId, from);
  const cards = await listLiveCardsFrom(
    db,
    leases.map((lease) => lease.id),
    from,
  );
  const horizonEnd = addDays(today, HORIZON_DAYS - 1);

  const ways = new Map<string, WayOut>();
  for (const lease of leases) {
    const days = daysOf(lease.id, inTheWay);
    const goesPastTheCalendar = goPastTheCalendar(lease, to, horizonEnd);
    if (days.length === 0 && goesPastTheCalendar) {
      const startsLater = lease.effectiveFrom > from;
      days.push(startsLater ? (lease.effectiveFrom as BusinessDate) : from);
    }
    const [first, ...others] = days;
    if (first === undefined) continue;
    const way = chooseWayOut(
      {
        effectiveFrom: lease.effectiveFrom,
        effectiveTo: lease.effectiveTo,
        days: [first, ...others],
        goesPastTheCalendar,
        cards: cards.filter((card) => card.dailyLeaseId === lease.id),
        held,
      },
      today,
    );
    if (way === null) return null;
    ways.set(lease.id, way);
  }
  return ways.get(taken.sourceId) ?? null;
}
