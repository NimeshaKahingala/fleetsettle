import type { BusinessDate } from "@fleetsettle/shared";
import { addDays } from "@fleetsettle/shared";
import type { Tx, Writer } from "../db/client.js";
import { findOpenPeriodRow } from "../queries/accounting-period.js";
import { listDailyLeasesWithDaysFrom, type DailyLeaseRow } from "../queries/dailyLease.js";
import {
  findFirstDayRan,
  isRecorded,
  listLiveCardsFrom,
  listOpenCardDaysBefore,
  type LeaseCardRow,
} from "../queries/day-record.js";
import { listBookedDays, listDaysWithAHold, type BookingOnDates } from "../queries/lease.js";
import { readLeaseDayFacts } from "../queries/scheduled.js";
import { HORIZON_DAYS } from "./day-card-generation.js";
import { isPatternDay, planLeaseDays } from "./day-card-plan.js";
import { listDailyLeaseDaysOnHold, type AskingRental } from "./first-day-taken.js";

/** What frees a daily lease's days for a rental. */
export type WayOut =
  | { how: "end"; lastDay: BusinessDate }
  | { how: "skip"; first: BusinessDate; last: BusinessDate }
  | { how: "not_run"; date: BusinessDate };

export interface DailyLeaseInTheWay extends Pick<
  DailyLeaseRow,
  "effectiveFrom" | "effectiveTo" | "patternType" | "patternWeekdays"
> {
  /** Its days that refuse the rental, in order. Never empty. */
  days: readonly [BusinessDate, ...BusinessDate[]];
  /** `goPastTheCalendar`. */
  goesPastTheCalendar: boolean;
  /** Its live cards from the first of `days` on. */
  cards: readonly Pick<LeaseCardRow, "businessDate" | "state" | "inClosedMonth">[];
  /** The days with a hold that has not run out. */
  held: ReadonlySet<string>;
  /** `listDaysWaitingOnHome`. */
  waitingOnHome: ReadonlySet<string>;
}

/**
 * GAP-396: the one thing to suggest when a daily lease refuses a rental, or null
 * when nothing the app offers frees all of its days. In doubt it is null: other
 * dates, which the message always gives first, always work.
 *
 * - **Skip** the days (F-1.7). The app offers that until the daily lease's last
 *   day has passed.
 * - **End it** the day before (F-4.8). ⚑ That cannot be undone and takes every
 *   later day away, so only when the rental would leave it none (`to` is the
 *   rental's last day in question, null when it has none), and not for one day,
 *   which a skip frees.
 * - **Record** the day as not run (F-4.4). Only a day on hold is then free, and
 *   only while the hold stands (F-2.1).
 */
export function chooseWayOut(
  lease: DailyLeaseInTheWay,
  to: BusinessDate | null,
  today: BusinessDate,
): WayOut | null {
  const [first, ...others] = lease.days;
  const skips = canSkip(lease, today);
  if (canEnd(lease, to, today) && !(skips && others.length === 0)) {
    return { how: "end", lastDay: addDays(first, -1) };
  }
  if (skips) return { how: "skip", first, last: others.at(-1) ?? first };
  return others.length === 0 && canRecord(lease, first, today)
    ? { how: "not_run", date: first }
    : null;
}

/** Ending and skipping void a day's unrecorded card, which a closed month refuses. */
const canVoidCards = ({ cards }: DailyLeaseInTheWay) =>
  !cards.some((card) => card.state === "open" && card.inClosedMonth);

/** Its last day must still be to come, which is also when the app offers it, and nothing may be recorded from there on. */
function canEnd(lease: DailyLeaseInTheWay, to: BusinessDate | null, today: BusinessDate): boolean {
  const { effectiveFrom, effectiveTo, days, cards } = lease;
  const leavesNoLaterDay = to === null || (effectiveTo !== null && effectiveTo <= to);
  return (
    leavesNoLaterDay &&
    (effectiveTo === null || effectiveTo > today) &&
    days[0] > effectiveFrom &&
    canVoidCards(lease) &&
    !cards.some(isRecorded)
  );
}

/** "From D to E" is every one of its days between them, so each must be one that can be skipped: not skipped already, nor recorded. */
function canSkip(lease: DailyLeaseInTheWay, today: BusinessDate): boolean {
  const { effectiveTo, goesPastTheCalendar, days, cards } = lease;
  const [first] = days;
  const last = days.at(-1) ?? first;
  const stateOn = new Map(cards.map((card) => [card.businessDate, card.state]));
  const inTheWay = new Set(days);
  for (let date = first; date <= last; date = addDays(date, 1)) {
    if (!inTheWay.has(date) && isPatternDay(date, lease)) return false;
  }
  return (
    (effectiveTo === null || effectiveTo >= today) &&
    !goesPastTheCalendar &&
    canVoidCards(lease) &&
    days.every((date) => (stateOn.get(date) ?? "open") === "open")
  );
}

/**
 * Home must show "Didn't run" for the day. Today has a card of its own there.
 * An earlier day has one only while it is the one day its daily lease has
 * waiting: for two or more, one card offers "Confirm all" and nothing else.
 *
 * **Must agree with `waitingCards` in `web/src/features/home/earlierDays.ts`.**
 * Neither side may import the other, so nothing but this note and the tests of
 * each holds them together.
 */
function canRecord(lease: DailyLeaseInTheWay, date: BusinessDate, today: BusinessDate): boolean {
  const { held, cards, waitingOnHome } = lease;
  const hasOwnCard = date === today || (waitingOnHome.size === 1 && waitingOnHome.has(date));
  const isOpen = cards.some((card) => card.businessDate === date && card.state === "open");
  return hasOwnCard && held.has(date) && isOpen;
}

/** The way out as the end of "…, or <this> first". */
export function sayWayOut(way: WayOut): string {
  if (way.how === "end") return `end the daily lease on ${way.lastDay}`;
  if (way.how === "not_run") return `record ${way.date} as "Didn't run" on Home`;
  return way.first === way.last
    ? `skip ${way.first} on the daily lease`
    : `skip each daily lease day from ${way.first} to ${way.last}`;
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

/**
 * The days before today that Home has waiting for this daily lease, whoever
 * else has them: one too many here only means no suggestion. Opening Home first
 * makes the cards the open month is missing (`fillMissingDayCards`), so those
 * days count. They are planned without the asking rental, which has not got
 * its days.
 */
async function listDaysWaitingOnHome(
  db: Tx | Writer,
  rental: AskingRental,
  lease: DailyLeaseRow,
  today: BusinessDate,
): Promise<Set<string>> {
  const waiting = new Set(await listOpenCardDaysBefore(db, lease.id, today));
  const month = await findOpenPeriodRow(db, rental.businessId);
  if (month === undefined) return waiting;
  const from = month.periodStart as BusinessDate;
  const yesterday = addDays(today, -1);
  const to = month.periodEnd < yesterday ? (month.periodEnd as BusinessDate) : yesterday;
  const facts = await readLeaseDayFacts(db, [lease], from, to);
  const withoutAsking = {
    ...facts,
    holders: facts.holders.filter((day) => day.sourceId !== rental.id),
    rentals: facts.rentals.filter((other) => other.id !== rental.id),
  };
  for (const date of planLeaseDays(lease, withoutAsking, from, to).needsCard) waiting.add(date);
  return waiting;
}

/**
 * What would let a rental have the days it asked for, from `taken`, the first a
 * daily lease has, to its last. Null when anything else has one of them, or the
 * vehicle ran on one: the rental would still be refused. Another rental is
 * refused before this is asked (migration 0047).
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
  const inTheWay = [
    ...(await listBookedDays(db, vehicleId, from, to)),
    ...(await listDailyLeaseDaysOnHold(db, rental, from, to, today)),
  ];
  if (inTheWay.some((day) => day.sourceId !== taken.sourceId)) return null;

  const horizonEnd = addDays(today, HORIZON_DAYS - 1);
  const leases = await listDailyLeasesWithDaysFrom(db, businessId, vehicleId, from);
  const pastTheCalendar = leases.filter((lease) => goPastTheCalendar(lease, to, horizonEnd));
  if (pastTheCalendar.some((lease) => lease.id !== taken.sourceId)) return null;
  const lease = leases.find(({ id }) => id === taken.sourceId);
  if (lease === undefined) return null;

  // Once each: a day can be both on the calendar and on hold.
  const others = new Set(inTheWay.map((day) => day.businessDate as BusinessDate));
  others.delete(from);
  return chooseWayOut(
    {
      ...lease,
      days: [from, ...[...others].sort((a, b) => (a < b ? -1 : 1))],
      goesPastTheCalendar: pastTheCalendar.length > 0,
      cards: await listLiveCardsFrom(db, lease.id, from),
      held: new Set(await listDaysWithAHold(db, vehicleId, from, to, today)),
      waitingOnHome: await listDaysWaitingOnHome(db, rental, lease, today),
    },
    to,
    today,
  );
}
