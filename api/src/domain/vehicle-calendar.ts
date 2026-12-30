import type { Reader } from "../db/client.js";
import {
  cardThatRan,
  isRecorded,
  listLiveCardsForVehicle,
  type VehicleCardRow,
} from "../queries/day-record.js";
import { listOccupiedDaysForVehicle, type VehicleOccupiedDayRow } from "../queries/vehicle.js";

export interface VehicleCalendarDay extends VehicleOccupiedDayRow {
  /** What the day's card says. `null` for a rental's or a trip's day, and for a daily lease's day with no card yet. */
  dayRecordState: VehicleCardRow["state"] | null;
}

/**
 * F-1.5: what each day shows, from who has it reserved and what was recorded
 * on it. Pure, so the rule is tested without a database. A hold shares its day
 * with whoever has it (ST-5), and comes before them: the client keeps the last
 * row of a date.
 *
 * - A rental's or a trip's day is its own, whatever a daily lease recorded.
 * - A day the vehicle ran is shown under the daily lease it was recorded on,
 *   though the reservation may since have gone to the next driver (GAP-314).
 * - Any other day is shown under the lease that has it reserved, with that
 *   lease's own card. "Did not run" for the driver before leaves the day
 *   waiting for this one, as Home does (F-4.7).
 * - A recorded day nobody has reserved is still shown: the next driver's lease
 *   may not operate on it, and it was not a free day. A hold is nobody: placing
 *   one takes the daily lease's reservation away, but not what was recorded.
 */
export function planVehicleCalendar(
  occupied: readonly VehicleOccupiedDayRow[],
  cards: readonly VehicleCardRow[],
): VehicleCalendarDay[] {
  const cardsOn = new Map<string, VehicleCardRow[]>();
  for (const card of cards) {
    cardsOn.set(card.businessDate, [...(cardsOn.get(card.businessDate) ?? []), card]);
  }

  const days = occupied.map((day): VehicleCalendarDay => {
    if (day.sourceType !== "daily_lease") return { ...day, dayRecordState: null };
    const here = cardsOn.get(day.businessDate) ?? [];
    const card = cardThatRan(here) ?? here.find((c) => c.dailyLeaseId === day.sourceId);
    return {
      ...day,
      sourceId: card?.dailyLeaseId ?? day.sourceId,
      dayRecordState: card?.state ?? null,
    };
  });

  const reserved = new Set(occupied.filter((day) => !day.isHold).map((day) => day.businessDate));
  for (const [businessDate, here] of cardsOn) {
    const card = cardThatRan(here) ?? here.find(isRecorded);
    if (reserved.has(businessDate) || card === undefined) continue;
    days.push({
      businessDate,
      arrangement: "B",
      sourceType: "daily_lease",
      sourceId: card.dailyLeaseId,
      isHold: false,
      dayRecordState: card.state,
    });
  }
  return days.sort(byDateHoldFirst);
}

/** Two rows alike in both keep the order they came in: `sort` is stable. */
function byDateHoldFirst(a: VehicleCalendarDay, b: VehicleCalendarDay): number {
  if (a.businessDate !== b.businessDate) return a.businessDate < b.businessDate ? -1 : 1;
  if (a.isHold === b.isHold) return 0;
  return a.isHold ? -1 : 1;
}

export async function readVehicleCalendar(
  reader: Reader,
  businessId: string,
  vehicleId: string,
  from: string,
  to: string,
): Promise<VehicleCalendarDay[]> {
  const [occupied, cards] = await Promise.all([
    listOccupiedDaysForVehicle(reader, businessId, vehicleId, from, to),
    listLiveCardsForVehicle(reader, businessId, vehicleId, from, to),
  ]);
  return planVehicleCalendar(occupied, cards);
}
