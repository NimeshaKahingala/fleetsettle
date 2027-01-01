import type { BusinessDate } from "@fleetsettle/shared";
import type { Reader } from "../db/client.js";
import { listDailyLeasesWithDaysFrom } from "../queries/dailyLease.js";
import {
  cardThatRan,
  isRecorded,
  listLiveCardsForVehicle,
  type VehicleCardRow,
} from "../queries/day-record.js";
import { readLeaseDayFacts } from "../queries/scheduled.js";
import { listOccupiedDaysForVehicle, type VehicleOccupiedDayRow } from "../queries/vehicle.js";
import { planLeaseDays } from "./day-card-plan.js";

export interface VehicleCalendarDay extends VehicleOccupiedDayRow {
  /** What the day's card says. `null` for a rental's or a trip's day, and for a daily lease's day with no card yet. */
  dayRecordState: VehicleCardRow["state"] | null;
  /** GAP-345: on a hold, the daily lease that has the day all the same, while nothing is recorded on it. */
  heldDailyLeaseId?: string;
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
 * - A day only on hold is still the daily lease's (ST-5), and a trip booked over
 *   it takes it. The hold names that daily lease (GAP-345): the one with the
 *   day's open card, or in `withoutCard` the one that has the day with no card
 *   yet. It gets no row of its own, or the day would stop showing as held.
 */
export function planVehicleCalendar(
  occupied: readonly VehicleOccupiedDayRow[],
  cards: readonly VehicleCardRow[],
  withoutCard: ReadonlyMap<string, string> = new Map(),
): VehicleCalendarDay[] {
  const cardsOn = new Map<string, VehicleCardRow[]>();
  for (const card of cards) {
    cardsOn.set(card.businessDate, [...(cardsOn.get(card.businessDate) ?? []), card]);
  }

  const reserved = reservedDates(occupied);
  const days = occupied.map((day): VehicleCalendarDay => {
    if (!reserved.has(day.businessDate)) {
      const here = cardsOn.get(day.businessDate) ?? [];
      const heldDailyLeaseId =
        cardThatRan(here) !== undefined
          ? undefined
          : (here.find(isOpen)?.dailyLeaseId ?? withoutCard.get(day.businessDate));
      return {
        ...day,
        dayRecordState: null,
        ...(heldDailyLeaseId !== undefined ? { heldDailyLeaseId } : {}),
      };
    }
    if (day.sourceType !== "daily_lease") return { ...day, dayRecordState: null };
    const here = cardsOn.get(day.businessDate) ?? [];
    const card = cardThatRan(here) ?? here.find((c) => c.dailyLeaseId === day.sourceId);
    return {
      ...day,
      sourceId: card?.dailyLeaseId ?? day.sourceId,
      dayRecordState: card?.state ?? null,
    };
  });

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

const isOpen = (card: VehicleCardRow): boolean => card.state === "open";

/** The days somebody has. A hold only asks for one, so a day with no more than that is not among them. */
const reservedDates = (occupied: readonly VehicleOccupiedDayRow[]): Set<string> =>
  new Set(occupied.filter((day) => !day.isHold).map((day) => day.businessDate));

/**
 * GAP-345: of the days on hold alone, those a daily lease has with no card yet,
 * and which one. Placing the hold took its reservation away, so the calendar
 * cannot say; `planLeaseDays` can, and is what the card would be made from.
 */
async function findLeasesWithoutCard(
  reader: Reader,
  businessId: string,
  vehicleId: string,
  dates: readonly string[],
): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  // In date order, as they were read.
  const from = dates[0] as BusinessDate | undefined;
  const to = dates.at(-1) as BusinessDate | undefined;
  if (from === undefined || to === undefined) return found;
  const leases = await listDailyLeasesWithDaysFrom(reader, businessId, vehicleId, from);
  const facts = await readLeaseDayFacts(reader, leases, from, to);
  for (const lease of leases) {
    for (const date of planLeaseDays(lease, facts, from, to).needsCard) found.set(date, lease.id);
  }
  return found;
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
  const reserved = reservedDates(occupied);
  const openOn = new Set(cards.filter(isOpen).map((card) => card.businessDate));
  const withoutCard = await findLeasesWithoutCard(
    reader,
    businessId,
    vehicleId,
    occupied
      .map((day) => day.businessDate)
      .filter((date) => !reserved.has(date) && !openOn.has(date)),
  );
  return planVehicleCalendar(occupied, cards, withoutCard);
}
