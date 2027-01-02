import { addDays, type BusinessDate, type VehicleDoubleBookedConflict } from "@fleetsettle/shared";
import type { Tx, Writer } from "../db/client.js";
import { isLeaseDaysTakenViolation, isUniqueViolation } from "../db/pg-error.js";
import { LeaseOverlapsError, VehicleDoubleBookedError } from "../errors/app-error.js";
import { findOpenPeriodRow } from "../queries/accounting-period.js";
import { findCustomerForBusiness } from "../queries/customer.js";
import { findDailyLeaseForBusiness } from "../queries/dailyLease.js";
import { findDriverForBusiness } from "../queries/driver.js";
import {
  findLeaseClaimingDates,
  isLastDayTakenByNextLease,
  releaseDaysNoLongerTheirLeases,
  type BookingOnDates,
} from "../queries/lease.js";
import { insertAllocationDaysIdempotent } from "../queries/scheduled.js";
import { findTripForBusiness, insertAllocationDays } from "../queries/trip.js";
import { isPatternDay } from "./day-card-plan.js";
import { findWayOut, sayWayOut } from "./daily-lease-way-out.js";
import { HORIZON_DAYS, openMonthStart } from "./day-card-generation.js";
import { findFirstDayTaken, type AskingRental } from "./first-day-taken.js";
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

  const rental = { id: leaseId, businessId, vehicleId };
  const booking = await findFirstDayTaken(tx, rental, startDate, endDate, today);
  if (booking !== undefined) {
    throw await bookedError(tx, { rental, to: endDate, today }, booking, notStarted);
  }
}

export interface AddedLeaseDays {
  businessId: string;
  leaseId: string;
  vehicleId: string;
  /** The last day it had. An open-ended rental has every day already, so it adds none. */
  previousEndDate: BusinessDate | null;
  endDate: BusinessDate;
  change: "closed" | "extended";
  today: BusinessDate;
  userId: string;
}

/**
 * GAP-346/GAP-320: a rental whose last day moves later takes the days it adds,
 * or is refused when somebody else has one. The other half of what
 * `reserveLeaseDays` does at the start; without it the same days are charged as
 * rent and as a trip's fare.
 *
 * After the rental's own row is updated: adding days makes migration 0047 lock
 * the vehicle, so a trip being entered waits (one case apart, below), and a rental in the way has
 * already been refused. A rental that adds nothing is never asked, so one that
 * overlaps a trip already can still be closed.
 *
 * The last day is not looked at for a close, because it is the handover day and
 * goes to whatever comes next (W-46). ⚑ For an extension it is: the rental is
 * still running, and until it is closed that day is its own against a trip
 * (GAP-334, `findLeaseOverlappingRange`).
 */
export async function takeAddedLeaseDays(tx: Tx, added: AddedLeaseDays): Promise<void> {
  const { businessId, leaseId, vehicleId, previousEndDate, endDate, change, today } = added;
  if (previousEndDate === null || endDate <= previousEndDate) return;
  const from = addDays(previousEndDate, 1);
  const rental = { id: leaseId, businessId, vehicleId };
  const to = change === "closed" ? addDays(endDate, -1) : endDate;
  const booking = await findFirstDayTaken(tx, rental, from, to, today);
  if (booking !== undefined) {
    throw await bookedError(
      tx,
      { rental, to, today },
      booking,
      change === "closed" ? notClosedOn(endDate, booking.businessDate) : notExtendedTo(endDate),
    );
  }

  await releaseDaysNoLongerTheirLeases(
    tx,
    vehicleId,
    from,
    endDate,
    added.userId,
    "Another rental took the day",
  );
  const openPeriod = (await findOpenPeriodRow(tx, businessId)) ?? null;
  const lastDayIsTheNextOnes = await isLastDayTakenByNextLease(tx, vehicleId, leaseId, endDate);
  // A close skips a day already taken, because a trip may have the handover day.
  // An extension does not: a one-day rental given one more adds nothing 0047
  // compares, so it locks no vehicle and the calendar is what refuses a trip
  // booked at that moment.
  const reserve = change === "closed" ? insertAllocationDaysIdempotent : insertAllocationDays;
  await reserve(
    tx,
    rentalDays(
      {
        id: leaseId,
        businessId,
        vehicleId,
        startDate: from,
        endDate: lastDayIsTheNextOnes ? addDays(endDate, -1) : endDate,
      },
      openMonthStart(openPeriod, today),
      horizonEndFrom(today),
    ),
  );
}

const until = (endDate: string | null) => (endDate === null ? "with no end date" : `to ${endDate}`);

/**
 * The end of a refusal: what did not happen, and what to do. `wayOut` is what
 * would free the days, if anything still can. `taken` is the day in the way,
 * when what came before did not say which it is.
 */
type WhatNow = (wayOut: string | null, taken?: string) => string;

const isTaken = (day: string | undefined) => (day !== undefined ? `${day} is taken. ` : "");

const orFirst = (wayOut: string | null) => (wayOut !== null ? `, or ${wayOut} first` : "");

const notStarted: WhatNow = (wayOut, taken) =>
  `the rental was not started. ${isTaken(taken)}Choose other dates${orFirst(wayOut)}`;

/** `latest` is the day in the way, the first that somebody else has: the handover may be on it (W-46), and no day before it is anybody's. */
const notClosedOn =
  (closingDate: string, latest: string): WhatNow =>
  (wayOut) =>
    `the rental was not closed on ${closingDate}. Choose ${latest} or earlier as the closing date${orFirst(wayOut)}`;

const notExtendedTo =
  (endDate: string): WhatNow =>
  (wayOut, taken) =>
    `the rental was not extended to ${endDate} and nothing was recorded. ${isTaken(taken)}Credit the days instead${orFirst(wayOut)}`;

/** What the rental asked for: its days up to `to`, which is null when it has no last day. */
interface Asked {
  rental: AskingRental;
  to: BusinessDate | null;
  today: BusinessDate;
}

/** A trip has the day. */
async function tripError(
  db: Tx | Writer,
  businessId: string,
  booking: BookingOnDates,
  whatNow: WhatNow,
): Promise<VehicleDoubleBookedError> {
  const trip = await findTripForBusiness(db, businessId, booking.sourceId);
  if (trip === undefined) return new VehicleDoubleBookedError();
  const customer =
    trip.customerId !== null
      ? await findCustomerForBusiness(db, businessId, trip.customerId)
      : undefined;
  const conflict: VehicleDoubleBookedConflict = {
    sourceType: "trip",
    from: trip.startDate,
    to: trip.endDate,
    holderLabel: customer?.name ?? "no customer on file",
    destination: trip.destination,
  };
  const forWhom = customer !== undefined ? ` for ${customer.name}` : "";
  const message =
    `This vehicle has a trip from ${trip.startDate} ${until(trip.endDate)}${forWhom}, so ` +
    whatNow(trip.status === "closed" ? null : "cancel the trip");
  return new VehicleDoubleBookedError(message, { conflict, nextFreeFrom: null });
}

/** A daily lease has the day. */
async function dailyLeaseError(
  db: Tx | Writer,
  { rental, to, today }: Asked,
  booking: BookingOnDates,
  whatNow: WhatNow,
): Promise<VehicleDoubleBookedError> {
  const { businessId } = rental;
  const dailyLease = await findDailyLeaseForBusiness(db, businessId, booking.sourceId);
  if (dailyLease === undefined) return new VehicleDoubleBookedError();
  const driver = await findDriverForBusiness(db, businessId, dailyLease.driverId);
  const { effectiveFrom, effectiveTo } = dailyLease;
  const conflict: VehicleDoubleBookedConflict = {
    sourceType: "daily_lease",
    from: effectiveFrom,
    to: effectiveTo,
    holderLabel: driver?.name ?? "an unnamed driver",
    destination: null,
  };
  // A driver change dated back can leave a day that ran outside its daily
  // lease (F-4.7), and its dates would then hide the day instead of naming it.
  const day = booking.businessDate as BusinessDate;
  const hasTheDay = day >= effectiveFrom && (effectiveTo === null || day <= effectiveTo);
  const when = hasTheDay ? `from ${effectiveFrom} ${until(effectiveTo)}` : `on ${day}`;
  // Past the calendar the day is only where the two meet, and may be no day of its pattern.
  const taken = isPatternDay(day, dailyLease) ? day : undefined;
  const way = await findWayOut(db, rental, booking, to, today);
  const message =
    `This vehicle is on a daily lease with ${conflict.holderLabel} ${when}, so ` +
    whatNow(way && sayWayOut(way), taken);
  return new VehicleDoubleBookedError(message, { conflict, nextFreeFrom: null });
}

/** Names what has the day, in words the person can act on. */
const bookedError = (
  db: Tx | Writer,
  asked: Asked,
  booking: BookingOnDates,
  whatNow: WhatNow,
): Promise<VehicleDoubleBookedError> =>
  booking.sourceType === "trip"
    ? tripError(db, asked.rental.businessId, booking, whatNow)
    : dailyLeaseError(db, asked, booking, whatNow);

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
      const booking = await findFirstDayTaken(
        writer,
        dates,
        dates.startDate,
        dates.endDate,
        dates.today,
      );
      if (booking !== undefined) {
        const asked = { rental: dates, to: dates.endDate, today: dates.today };
        return await bookedError(writer, asked, booking, notStarted);
      }
    } catch {
      // Falls through to the plain refusal.
    }
    return new VehicleDoubleBookedError();
  }
  return err;
}
