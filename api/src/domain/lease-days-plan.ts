import { addDays, newId, type BusinessDate } from "@fleetsettle/shared";
import type { ActiveLeaseForCalendar } from "../queries/scheduled.js";
import type { NewAllocationDay } from "../queries/trip.js";

/**
 * The days a rental reserves between `from` and `horizonEnd`, never one before
 * it starts. Used by the start itself and by the nightly job, so the two
 * cannot reserve different days.
 */
export function rentalDays(
  lease: ActiveLeaseForCalendar,
  from: BusinessDate,
  horizonEnd: BusinessDate,
): NewAllocationDay[] {
  const first = lease.startDate > from ? (lease.startDate as BusinessDate) : from;
  const last = lease.endDate !== null && lease.endDate < horizonEnd ? lease.endDate : horizonEnd;
  const days: NewAllocationDay[] = [];
  for (let businessDate = first; businessDate <= last; businessDate = addDays(businessDate, 1)) {
    days.push({
      id: newId(),
      businessId: lease.businessId,
      vehicleId: lease.vehicleId,
      businessDate,
      arrangement: "A",
      sourceType: "lease",
      sourceId: lease.id,
    });
  }
  return days;
}
