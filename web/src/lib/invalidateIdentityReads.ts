import type { QueryClient } from "@tanstack/react-query";

/**
 * GAP-239/F-1.12: every query root whose response carries a driver's name,
 * a customer's name or a vehicle's registration — the entity's own
 * detail/list reads, and every read that joins one in (`driverName`,
 * `customerName`, `vehicleRegistration`, `partyName`, `registration` in the
 * report rows, Home's day cards and paperwork warnings, the pickers that
 * read `["drivers"]`/`["customers"]`/`["vehicles"]`). After an edit, no
 * screen may keep showing the old value.
 *
 * Deliberately broad rather than per-entity: invalidation only marks a
 * query stale, and only the ones currently mounted refetch, so an extra root
 * costs nothing — a missed one costs a wrong name on a screen someone
 * trusts. One list, used by all three edit sheets, so a new joined read only
 * has to be added once.
 */
export const IDENTITY_QUERY_ROOTS = [
  "driver",
  "drivers",
  "customer",
  "customers",
  "vehicle",
  "vehicles",
  "home",
  "reports",
  "lease",
  "daily-lease",
  "trip",
  "day-record",
  "incident",
  "write-off",
  "payment",
  "expenses",
  "advance",
  "adjustment",
  "driver-view",
  "audit-log",
] as const;

export function invalidateIdentityReads(queryClient: QueryClient): void {
  for (const root of IDENTITY_QUERY_ROOTS) {
    void queryClient.invalidateQueries({ queryKey: [root] });
  }
}
