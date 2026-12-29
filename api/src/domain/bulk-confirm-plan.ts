import type { BusinessDate, Minor } from "@fleetsettle/shared";
import { DayNotYetEligibleError, ValidationError } from "../errors/app-error.js";
import type { DailyLeaseRateRow, DailyLeaseRow } from "../queries/dailyLease.js";
import type { DayRecordRow } from "../queries/day-record.js";
import { isPatternDay, resolveRateForDate } from "./day-card-generation.js";

/**
 * GAP-262/F-4.6: which days "Confirm all" records. Pure, so the rule is
 * tested without a database; `confirmDaysBulk` reads the rows and writes.
 */

/**
 * The dates the person named, once each, oldest first. `today` (the business
 * timezone's) only ever refuses, never adds: a day that has not ended has
 * nothing to record, so one such date refuses the whole batch.
 */
export function namedDays(dates: readonly BusinessDate[], today: BusinessDate): BusinessDate[] {
  const named = [...new Set(dates)].sort();
  const notEnded = named.filter((date) => date >= today);
  if (notEnded.length > 0) throw new DayNotYetEligibleError(notEnded, today);
  return named;
}

export interface PlannedDay {
  businessDate: BusinessDate;
  expectedMinor: Minor;
}

/** What a day with no card is judged on. Read only when there is one. */
export interface UncardedDayFacts {
  excepted: ReadonlySet<string>;
  rates: DailyLeaseRateRow[];
}

/**
 * - An open card: recorded at the card's own expected amount.
 * - A card already confirmed, paused for a trip or voided: left alone.
 * - No card: recorded at the rate in force that day, as F-4.2 does for one
 *   day (no scheduled job is a prerequisite for a user action), and refused
 *   for F-4.2's reasons if the arrangement does not run that day.
 */
export function planBulkConfirm(
  named: readonly BusinessDate[],
  cards: readonly DayRecordRow[],
  lease: DailyLeaseRow,
  uncarded: UncardedDayFacts,
): PlannedDay[] {
  const cardOn = new Map(cards.map((card) => [card.businessDate, card]));
  return named.flatMap((businessDate) => {
    const card = cardOn.get(businessDate);
    if (card !== undefined) {
      return card.state === "open" && card.voidedAt === null
        ? [{ businessDate, expectedMinor: card.expectedMinor as Minor }]
        : [];
    }
    const rate = resolveRateForDate(uncarded.rates, businessDate);
    if (
      !isPatternDay(businessDate, lease) ||
      uncarded.excepted.has(businessDate) ||
      rate === undefined
    ) {
      throw new ValidationError(`${businessDate} is not a day this daily lease operates on`, {
        dates: [businessDate],
      });
    }
    return [{ businessDate, expectedMinor: rate as Minor }];
  });
}
