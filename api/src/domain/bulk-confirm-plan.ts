import type { BusinessDate, Minor } from "@fleetsettle/shared";
import { DayNotYetEligibleError, ValidationError } from "../errors/app-error.js";
import type { DayRecordRow } from "../queries/day-record.js";

/**
 * GAP-262/F-4.6: which days "Confirm all" records. Pure, so the rule is
 * tested without a database; `confirmDaysBulk` reads the cards and writes.
 */

/**
 * The dates the person named, once each, oldest first. `today` (the business
 * timezone's) only ever refuses, never adds: a day that has not ended has
 * nothing to record, so one such date refuses the whole batch.
 */
export function namedDays(dates: readonly BusinessDate[], today: BusinessDate): BusinessDate[] {
  const named = [...new Set(dates)].sort((a, b) => (a < b ? -1 : 1));
  const notEnded = named.filter((date) => date >= today);
  if (notEnded.length > 0) throw new DayNotYetEligibleError(notEnded, today);
  return named;
}

export interface PlannedDay {
  businessDate: BusinessDate;
  expectedMinor: Minor;
}

/**
 * - An open card: recorded at the card's own expected amount.
 * - A card already confirmed, paused for a trip or voided: left alone.
 * - No card: the whole batch is refused. Home names only days it has cards
 *   for, and a missing card can mean the day belongs to a trip (F-5.1), so
 *   creating one here could record a daily amount on top of the trip's fare.
 */
export function planBulkConfirm(
  named: readonly BusinessDate[],
  cards: readonly DayRecordRow[],
): PlannedDay[] {
  const cardOn = new Map(cards.map((card) => [card.businessDate, card]));
  const missing = named.filter((date) => !cardOn.has(date));
  if (missing.length > 0) {
    throw new ValidationError(
      `No day is waiting to be confirmed on ${missing.join(", ")}, so nothing was recorded`,
      { dates: missing },
    );
  }
  return named.flatMap((businessDate) => {
    const card = cardOn.get(businessDate);
    return card?.state === "open" && card.voidedAt === null
      ? [{ businessDate, expectedMinor: card.expectedMinor as Minor }]
      : [];
  });
}
