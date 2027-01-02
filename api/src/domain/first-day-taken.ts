import { addDays, type BusinessDate } from "@fleetsettle/shared";
import type { Tx, Writer } from "../db/client.js";
import { listDailyLeasesWithDaysFrom } from "../queries/dailyLease.js";
import { findFirstDayRan, listLiveCardsForVehicle } from "../queries/day-record.js";
import { findDriverForBusiness } from "../queries/driver.js";
import { findBookingOnDates, listDaysWithAHold, type BookingOnDates } from "../queries/lease.js";
import { readLeaseDayFacts } from "../queries/scheduled.js";
import { HORIZON_DAYS } from "./day-card-generation.js";
import { planLeaseDays } from "./day-card-plan.js";

/** The rental that asks. No `id` when nothing of it is saved. */
export interface AskingRental {
  id?: string;
  businessId: string;
  vehicleId: string;
}

/**
 * GAP-278/GAP-396: the first of these days a trip or a daily lease has, for a
 * rental that wants them. `to` is null for a rental with no last day.
 *
 * The calendar answers for most. It has nothing for a daily lease's day that is
 * on hold, because placing the hold took the daily lease's own row away, and
 * nothing for some days that are recorded (`findFirstDayRan`). The money of
 * both is the driver's, so a rental there would charge the day twice.
 */
export async function findFirstDayTaken(
  db: Tx | Writer,
  rental: AskingRental,
  from: BusinessDate,
  to: BusinessDate | null,
  today: BusinessDate,
): Promise<BookingOnDates | undefined> {
  const { vehicleId } = rental;
  const booked = await findBookingOnDates(
    db,
    vehicleId,
    from,
    to,
    addDays(today, HORIZON_DAYS - 1),
  );
  const [onHold] = await listDailyLeaseDaysOnHold(db, rental, from, to, today);
  const ran = dailyLeaseDay(await findFirstDayRan(db, vehicleId, from, to));
  // On a day two of them name, the earlier of this list stands. A booked trip
  // has its day. Then whoever the day is recorded for has it, though the
  // calendar gives it to the next driver (F-4.7).
  const found = booked?.sourceType === "trip" ? [booked, ran, onHold] : [ran, booked, onHold];
  return found.reduce<BookingOnDates | undefined>(
    (first, next) =>
      first === undefined || (next !== undefined && next.businessDate < first.businessDate)
        ? next
        : first,
    undefined,
  );
}

const dailyLeaseDay = (
  day: { dailyLeaseId: string; businessDate: string } | undefined,
): BookingOnDates | undefined =>
  day && { sourceType: "daily_lease", sourceId: day.dailyLeaseId, businessDate: day.businessDate };

/**
 * The days on hold that are a daily lease's, in order.
 *
 * ST-5: a day on hold is still the daily lease's, when it is one the daily lease
 * operates on. `planLeaseDays` says which those are. It is asked with nothing on
 * the calendar, which makes it the days the daily lease gets back when the hold
 * goes, and with the asking rental left out, or every day would be that one's.
 *
 * ⚑ A day the driver did not run is left to the rental: it has no money to
 * charge twice, and recording it so is how a person says the customer had the
 * vehicle. Once the daily lease has ended, the app offers no other way.
 */
export async function listDailyLeaseDaysOnHold(
  db: Tx | Writer,
  { id, businessId, vehicleId }: AskingRental,
  from: BusinessDate,
  to: BusinessDate | null,
  today: BusinessDate,
): Promise<BookingOnDates[]> {
  const held = await listDaysWithAHold(db, vehicleId, from, to);
  const first = held[0] as BusinessDate | undefined;
  const last = held.at(-1) as BusinessDate | undefined;
  if (first === undefined || last === undefined) return [];

  const leases = await listDailyLeasesWithDaysFrom(db, businessId, vehicleId, first);
  const facts = await readLeaseDayFacts(db, leases, first, last);
  const rentals = facts.rentals.filter((other) => other.id !== id);
  const didNotRun = (await listLiveCardsForVehicle(db, businessId, vehicleId, first, last)).filter(
    (card) => card.state === "did_not_run",
  );
  const found: BookingOnDates[] = [];
  // In the order of their days: no two daily leases of a vehicle overlap (DM §7).
  for (const lease of leases) {
    const days = new Set(
      planLeaseDays(lease, { ...facts, holders: [], rentals }, first, last).toReserve,
    );
    const notRun = new Set(
      didNotRun.filter((card) => card.dailyLeaseId === lease.id).map((card) => card.businessDate),
    );
    const its = held.filter((date) => days.has(date as BusinessDate) && !notRun.has(date));
    if (its.length === 0) continue;
    // A driver who has been archived gets back the days gone, not today's or
    // later ones (`restoreDailyLeaseOccupancy`), so those are free.
    const driver = await findDriverForBusiness(db, businessId, lease.driverId);
    const stillIts = driver?.voidedAt ? its.filter((date) => date < today) : its;
    for (const businessDate of stillIts) {
      found.push({ sourceType: "daily_lease", sourceId: lease.id, businessDate });
    }
  }
  return found;
}
