import { addDays, type BusinessDate, type VehicleDoubleBookedConflict } from "@fleetsettle/shared";
import type { Tx, Writer } from "../db/client.js";
import { isLeaseDaysTakenViolation, isUniqueViolation } from "../db/pg-error.js";
import { LeaseOverlapsError, VehicleDoubleBookedError } from "../errors/app-error.js";
import { findOpenPeriodRow } from "../queries/accounting-period.js";
import { findCustomerForBusiness } from "../queries/customer.js";
import { findDailyLeaseForBusiness } from "../queries/dailyLease.js";
import { findDriverForBusiness } from "../queries/driver.js";
import {
  findBookingOnDates,
  findLeaseClaimingDates,
  isLastDayTakenByNextLease,
  releaseDaysNoLongerTheirLeases,
  type BookingOnDates,
} from "../queries/lease.js";
import { findTripForBusiness, insertAllocationDays } from "../queries/trip.js";
import { HORIZON_DAYS, openMonthStart } from "./day-card-generation.js";
import { rentalDays } from "./lease-days-plan.js";

export interface RentalDates {
  businessId: string;
  vehicleId: string;
  customerId: string;
  startDate: BusinessDate;
  endDate: BusinessDate | null;
  today: BusinessDate;
}

const horizonEndFrom = (today: BusinessDate) => addDays(today, HORIZON_DAYS - 1);

/**
 * GAP-278/INV-1: a starting rental takes its days in its own transaction, as a
 * daily lease does (DM §4.1), so it cannot start on a day somebody else has.
 *
 * It reserves from the first day of the open month to the horizon, and the
 * calendar's own rule refuses a day already booked. The days outside that are
 * only looked at: a trip months ahead, or one in a month already gone. The
 * lock `insertLease` took on the vehicle (migration 0047) is what makes
 * looking enough, because a trip or a daily lease being entered waits for it.
 */
export async function reserveLeaseDays(
  tx: Tx,
  leaseId: string,
  dates: RentalDates,
  userId: string,
): Promise<void> {
  const { businessId, vehicleId, startDate, endDate, today } = dates;
  await releaseDaysNoLongerTheirLeases(tx, vehicleId, startDate, endDate, userId);

  const lastDayIsTheNextOnes =
    endDate !== null &&
    endDate > startDate &&
    (await isLastDayTakenByNextLease(tx, vehicleId, leaseId, endDate));
  const openPeriod = (await findOpenPeriodRow(tx, businessId)) ?? null;
  await insertAllocationDays(
    tx,
    rentalDays(
      {
        id: leaseId,
        businessId,
        vehicleId,
        startDate,
        endDate: lastDayIsTheNextOnes ? addDays(endDate, -1) : endDate,
      },
      openMonthStart(openPeriod, today),
      horizonEndFrom(today),
    ),
  );

  const booking = await findBookingOnDates(
    tx,
    vehicleId,
    startDate,
    endDate,
    horizonEndFrom(today),
  );
  if (booking !== undefined) throw await bookedError(tx, businessId, booking);
}

const until = (endDate: string | null) => (endDate === null ? "with no end date" : `to ${endDate}`);

/** Names what has the day, in words the person can act on. */
async function bookedError(
  db: Tx | Writer,
  businessId: string,
  booking: BookingOnDates,
): Promise<VehicleDoubleBookedError> {
  let conflict: VehicleDoubleBookedConflict;
  let message: string;
  if (booking.sourceType === "trip") {
    const trip = await findTripForBusiness(db, businessId, booking.sourceId);
    if (trip === undefined) return new VehicleDoubleBookedError();
    const customer =
      trip.customerId !== null
        ? await findCustomerForBusiness(db, businessId, trip.customerId)
        : undefined;
    conflict = {
      sourceType: "trip",
      from: trip.startDate,
      to: trip.endDate,
      holderLabel: customer?.name ?? "no customer on file",
      destination: trip.destination,
    };
    message =
      `This vehicle has a trip from ${trip.startDate} ${until(trip.endDate)}` +
      `${customer !== undefined ? ` for ${customer.name}` : ""}, so the rental was not started. ` +
      (trip.status === "closed"
        ? "Choose other dates"
        : "Choose other dates, or cancel the trip first");
  } else {
    const dailyLease = await findDailyLeaseForBusiness(db, businessId, booking.sourceId);
    if (dailyLease === undefined) return new VehicleDoubleBookedError();
    const driver = await findDriverForBusiness(db, businessId, dailyLease.driverId);
    const holderLabel = driver?.name ?? "an unnamed driver";
    conflict = {
      sourceType: "daily_lease",
      from: dailyLease.effectiveFrom,
      to: dailyLease.effectiveTo,
      holderLabel,
      destination: null,
    };
    message =
      `This vehicle is on a daily lease with ${holderLabel} from ${dailyLease.effectiveFrom} ` +
      `${until(dailyLease.effectiveTo)}, so the rental was not started. ` +
      "Choose other dates, or end the daily lease first";
  }
  return new VehicleDoubleBookedError(message, { conflict, nextFreeFrom: null });
}

/**
 * A second press of Start after an answer that never came meets the rental the
 * first one saved, so that case says so instead of calling it a clash.
 */
async function overlapError(writer: Writer, dates: RentalDates): Promise<LeaseOverlapsError> {
  const other = await findLeaseClaimingDates(
    writer,
    dates.businessId,
    dates.vehicleId,
    dates.startDate,
    dates.endDate,
  );
  if (other === undefined) return new LeaseOverlapsError();
  const alreadyStarted =
    other.status === "active" &&
    other.customerId === dates.customerId &&
    other.startDate === dates.startDate;
  const running = other.status === "active";
  const notBegun = running && other.startDate > dates.today;
  const message = alreadyStarted
    ? `This rental is already started: ${other.customerName}, from ${other.startDate}. ` +
      "Nothing was recorded a second time. Open it to check the monthly amount and the deposit"
    : `This vehicle ${notBegun ? "is booked to be" : running ? "is already" : "was"} rented to ${other.customerName} from ` +
      `${other.startDate} ${until(other.endDate)}, so the new rental was not started. ` +
      (notBegun
        ? "That rental has not begun: open it to cancel it, or choose other dates"
        : running
          ? "Close that rental first, or choose other dates"
          : "Choose other dates");
  return new LeaseOverlapsError(message, {
    leaseId: other.id,
    customerName: other.customerName,
    startDate: other.startDate,
    endDate: other.endDate,
    alreadyStarted,
  });
}

/**
 * What the database refused, in words. Runs after the rollback, on `writer`.
 * A read that fails here leaves the plain refusal, never a 500: nothing was
 * recorded either way, and that is what the person must be told.
 */
export async function explainRefusedStart(
  writer: Writer,
  err: unknown,
  dates: RentalDates,
): Promise<unknown> {
  if (isLeaseDaysTakenViolation(err)) {
    return overlapError(writer, dates).catch(() => new LeaseOverlapsError());
  }
  if (isUniqueViolation(err, "one_arrangement_per_vehicle_day")) {
    try {
      const booking = await findBookingOnDates(
        writer,
        dates.vehicleId,
        dates.startDate,
        dates.endDate,
        horizonEndFrom(dates.today),
      );
      if (booking !== undefined) return await bookedError(writer, dates.businessId, booking);
    } catch {
      // Falls through to the plain refusal.
    }
    return new VehicleDoubleBookedError();
  }
  return err;
}
