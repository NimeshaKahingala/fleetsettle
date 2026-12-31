import type { VehicleDailyLeaseHistoryRow } from "@fleetsettle/shared/schemas";

/** One daily lease as the vehicle's list gives it, Rs 5,000 from its first day. */
export function dailyLeaseRow(
  id: string,
  effectiveFrom: string,
  effectiveTo: string | null,
  driverName = "Sunil Perera",
  driverId = "d1",
): VehicleDailyLeaseHistoryRow {
  return {
    id,
    effectiveFrom,
    effectiveTo,
    dailyLeaseAmountMinor: "500000",
    amounts: [{ dailyLeaseAmountMinor: "500000", effectiveFrom, effectiveTo: null }],
    driverId,
    driverName,
  };
}
