/**
 * F-5.1 step 3: what a trip over these days takes from the daily lease. The
 * screen warns with it before booking, and the API's tests hold it against what
 * booking then does (`trip-warning-over-hold.test.ts`). It is here because both
 * read it: a change to it has to run both of their checks (IG §9.3).
 */
import { agreedAmountOn } from "./daily-lease-amounts.js";
import { add, parse, ZERO, type Minor } from "./money.js";
import type { VehicleCalendarDay, VehicleDailyLeaseHistoryRow } from "./schemas/index.js";

/**
 * - GAP-314: a recorded day keeps its record and its money, so it is not paused.
 * - GAP-345: a day only on hold is still the daily lease's (ST-5), and the hold
 *   says whose. Two holds can share a day, which is one day all the same.
 * - Each day is worth what its own daily lease asks for that day: a driver
 *   change, or an amount agreed from later on (GAP-315), can fall inside the
 *   trip. One that is not known leaves the whole sum unsaid (W-56).
 */
export function pausedByTrip(
  calendar: readonly VehicleCalendarDay[],
  dailyLeases: readonly VehicleDailyLeaseHistoryRow[],
): { days: number; incomeMinor: Minor | undefined } {
  const takenFrom = new Map<string, string>();
  for (const day of calendar) {
    const unrecorded = day.dayRecordState === null || day.dayRecordState === "open";
    const dailyLeaseId =
      day.arrangement === "B" && unrecorded ? day.sourceId : day.heldDailyLeaseId;
    if (dailyLeaseId !== undefined) takenFrom.set(day.businessDate, dailyLeaseId);
  }

  const byId = new Map(dailyLeases.map((row) => [row.id, row]));
  let incomeMinor = ZERO;
  for (const [businessDate, dailyLeaseId] of takenFrom) {
    const dailyLease = byId.get(dailyLeaseId);
    const inForce = dailyLease && agreedAmountOn(dailyLease, businessDate);
    if (inForce === undefined) return { days: takenFrom.size, incomeMinor: undefined };
    incomeMinor = add(incomeMinor, parse(inForce.dailyLeaseAmountMinor));
  }
  return { days: takenFrom.size, incomeMinor };
}
