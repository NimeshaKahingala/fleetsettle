/**
 * GAP-390: who has a vehicle on a day, from every row the calendar has for it.
 *
 * A day can have several. A booked trip, a rental or a daily lease has it, and
 * `one_arrangement_per_vehicle_day` allows one of those. Any number of holds
 * can share it, and a hold only asks for the day (ST-5). Nothing says which row
 * a query gives first, so no caller may take the first or the last one it
 * finds: it asks here, with all of them.
 */

interface CalendarRow {
  businessDate: string;
  sourceId: string;
  isHold: boolean;
}

/** Who has each day. A day with nothing but holds is not among them: nobody has it. */
export const whoHasEachDay = <T extends Pick<CalendarRow, "businessDate" | "isHold">>(
  rows: readonly T[],
): Map<string, T> =>
  new Map(rows.filter((row) => !row.isHold).map((row) => [row.businessDate, row]));

/** Of the days these rows are for, the ones the daily lease may have: its own, and those only on hold. */
export function daysLeftToLease(rows: readonly CalendarRow[], dailyLeaseId: string): Set<string> {
  const has = whoHasEachDay(rows);
  return new Set(
    rows
      .map((row) => row.businessDate)
      .filter((date) => (has.get(date)?.sourceId ?? dailyLeaseId) === dailyLeaseId),
  );
}
