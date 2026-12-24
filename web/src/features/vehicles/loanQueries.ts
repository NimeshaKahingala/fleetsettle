import type { QueryClient } from "@tanstack/react-query";

/** F-12.4: every loan this vehicle has had — `GET /api/vehicle/{id}/loan`. Nested under `["vehicle", id]` so the vehicle's own refetch covers it. */
export function vehicleLoansKey(vehicleId: string) {
  return ["vehicle", vehicleId, "loan"] as const;
}

/** F-12.2/F-12.4: one loan's payments, oldest first — `GET /api/vehicle-loan/{id}/payment`. */
export function loanPaymentsKey(loanId: string) {
  return ["vehicle-loan", loanId, "payment"] as const;
}

/**
 * UI §7.12 (M-41): what a loan write can move, refetched after every one of
 * them. The loan's own figures and payments list obviously; the vehicle's
 * costs, because a payment's interest posts there as an ordinary expense
 * (F-12.2); every report, because distributable cash (UC-109) subtracts
 * instalments due — the whole reason these screens exist — and vehicle
 * profit carries the interest; and the partner reads, because a down
 * payment writes a capital contribution (W-52) and a loan in an owner's
 * name pays out as that owner's drawing (UC-107).
 */
export function invalidateAfterLoanWrite(queryClient: QueryClient, vehicleId: string): void {
  for (const queryKey of [
    vehicleLoansKey(vehicleId),
    ["vehicle-loan"],
    ["vehicle", vehicleId, "expense"],
    ["reports"],
    ["partner"],
    ["capital-contribution"],
    ["partner-payout"],
  ]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}
