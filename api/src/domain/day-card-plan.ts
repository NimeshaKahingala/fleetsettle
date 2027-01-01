import { addDays, inclusiveDays, weekdayOf, type BusinessDate } from "@fleetsettle/shared";
import type { ActiveDailyLeaseForCalendar, LeaseDayFacts } from "../queries/scheduled.js";
import { daysLeftToLease } from "./day-holder.js";

/**
 * GAP-276: which days a daily lease operates on, and which of them still need
 * a card. Pure, so the rule is tested without a database. Everything that asks
 * the question (the nightly job, starting a lease, opening Home, closing a
 * month) asks it here, so the answers cannot drift apart.
 */

type LeasePattern = Pick<
  ActiveDailyLeaseForCalendar,
  "patternType" | "patternWeekdays" | "effectiveFrom" | "effectiveTo"
>;

/**
 * §4.2/F-1.7: whether `date` is one this daily lease's own pattern operates
 * on. "Alternate" has no reference point stated anywhere in the docs beyond
 * "alternate days" — this treats the lease's own `effective_from` as day
 * zero (always "on"), which is deterministic and reproducible but is a
 * judgment call, not a documented rule.
 *
 * **Deliberately blind to `lease_day_exception` (GAP-20)** — a skipped date
 * is not a pattern fact, it is a correction layered on top of one, so every
 * caller checks the two separately (`planLeaseDays` below, and
 * `confirmDayHandler`, api/src/handlers/day-record.ts) rather than this
 * function silently absorbing a second concern.
 */
export function isPatternDay(date: BusinessDate, dailyLease: LeasePattern): boolean {
  if (date < dailyLease.effectiveFrom) return false;
  if (dailyLease.effectiveTo !== null && date > dailyLease.effectiveTo) return false;

  if (dailyLease.patternType === "every_day") return true;
  if (dailyLease.patternType === "weekdays") {
    return dailyLease.patternWeekdays?.includes(weekdayOf(date)) ?? false;
  }
  const daysSinceStart = inclusiveDays(dailyLease.effectiveFrom as BusinessDate, date) - 1;
  return daysSinceStart % 2 === 0;
}

export interface LeaseDayPlan {
  /** Operating days nobody has reserved: the lease reserves them. */
  toReserve: BusinessDate[];
  /** Operating days with no card, and nothing in the way of making one. */
  needsCard: BusinessDate[];
  /**
   * Operating days whose card was voided and stays voided. They get no other
   * card, and are counted, never called done. One voided by a skip that was
   * later undone is not among them: that day needs a card again (GAP-281).
   */
  voidedCardOnly: BusinessDate[];
}

/**
 * The lease operates on a day when its pattern includes it, it is not
 * individually skipped, and the vehicle is not somewhere else that day.
 *
 * - **The lease's own reservation never means "already done"** — that reading
 *   was GAP-276. The vehicle is reserved 90 days ahead, long before the month
 *   that would hold the card opens.
 * - A trip or a rental holding the day takes it from the lease (F-5.1). A
 *   *hold* does not: it reserves the calendar without suppressing the daily
 *   cards (ST-5). A rental is asked itself as well as the calendar, which
 *   shows its days only from the night the job first saw it.
 * - A day the vehicle already ran under another daily lease is answered
 *   (F-4.7): a second card would ask for the same day's money twice. "Did not
 *   run" there does not count, because the driver after may have run it. Nor
 *   does a card of that lease nobody recorded: two daily leases never cover the
 *   same day, so it is left over from before that lease ended.
 */
export function planLeaseDays(
  dailyLease: LeasePattern & Pick<ActiveDailyLeaseForCalendar, "id" | "vehicleId">,
  facts: LeaseDayFacts,
  from: BusinessDate,
  to: BusinessDate,
): LeaseDayPlan {
  const rows = facts.holders.filter((h) => h.vehicleId === dailyLease.vehicleId);
  const onCalendar = new Set(rows.map((h) => h.businessDate));
  const leftToIt = daysLeftToLease(rows, dailyLease.id);
  const skipped = new Set(
    facts.skipped.filter((s) => s.dailyLeaseId === dailyLease.id).map((s) => s.businessDate),
  );
  const liveCard = new Set<string>();
  const ownVoidedCard = new Set<string>();
  for (const card of facts.cards) {
    if (card.vehicleId !== dailyLease.vehicleId) continue;
    const own = card.dailyLeaseId === dailyLease.id;
    if (!card.voided && (own || card.ran)) liveCard.add(card.businessDate);
    else if (card.voided && own) ownVoidedCard.add(card.businessDate);
  }
  const rentals = facts.rentals.filter((r) => r.vehicleId === dailyLease.vehicleId);
  const onRental = (date: string) =>
    rentals.some((r) => date >= r.startDate && (r.endDate === null || date <= r.endDate));

  const plan: LeaseDayPlan = { toReserve: [], needsCard: [], voidedCardOnly: [] };
  for (let date = from; date <= to; date = addDays(date, 1)) {
    if (!isPatternDay(date, dailyLease) || skipped.has(date) || onRental(date)) continue;
    if (!onCalendar.has(date)) plan.toReserve.push(date);
    else if (!leftToIt.has(date)) continue;

    if (liveCard.has(date)) continue;
    (ownVoidedCard.has(date) ? plan.voidedCardOnly : plan.needsCard).push(date);
  }
  return plan;
}
