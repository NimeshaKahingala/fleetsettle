import type { QueryClient } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import type { LoanPaymentResponse, VehicleLoanResponse } from "@fleetsettle/shared/schemas";
import { expect } from "vitest";

/** GAP-238: one open loan with a monthly instalment — the shape every loan sheet test starts from. */
export const openLoan: VehicleLoanResponse = {
  id: "11111111-1111-4111-8111-111111111111",
  vehicleId: "v1",
  lender: "People's Leasing",
  liabilityOwnerUserId: null,
  principalMinor: "100000000",
  totalRepayableMinor: "124000000",
  termMonths: 24,
  monthlyPaymentMinor: "5000000",
  paymentDay: null,
  amortisationMethod: "flat",
  downPaymentMinor: null,
  downPaymentByUserId: null,
  startedOn: "2026-03-01",
  closedOn: null,
  remainingToPayMinor: "99000000",
  behindByMinor: "4500000",
};

export const payment: LoanPaymentResponse = {
  id: "22222222-2222-4222-8222-222222222222",
  loanId: openLoan.id,
  amountMinor: "5000000",
  paidOn: "2026-08-12",
  isSettlement: false,
  waivedMinor: "0",
  note: null,
  voidedAt: null,
  voidedReason: null,
  replacesId: null,
};

/** Opens the `MoneyField` labelled `label`, types `digits` on its `AmountPad`, and saves. */
export async function enterMoney(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  digits: string,
): Promise<void> {
  await user.click(screen.getByRole("button", { name: `Enter ${label.toLowerCase()}` }));
  for (const digit of digits) {
    await user.click(screen.getByRole("button", { name: digit }));
  }
  await user.click(screen.getByRole("button", { name: "Save" }));
}

/** Seeds the reads a loan write must refetch, so a test can assert each one was invalidated. */
export function seedLoanReads(queryClient: QueryClient, vehicleId = "v1"): void {
  queryClient.setQueryData(["vehicle", vehicleId, "loan"], [openLoan]);
  queryClient.setQueryData(["vehicle-loan", openLoan.id, "payment"], []);
  queryClient.setQueryData(["vehicle", vehicleId, "expense"], []);
  queryClient.setQueryData(["reports", "distributable-cash"], {});
}

/** UI §7.12: the loan's own read, its payments, the vehicle's costs and distributable cash (UC-109) all refetch after every loan write. */
export function expectLoanReadsInvalidated(queryClient: QueryClient, vehicleId = "v1"): void {
  for (const key of [
    ["vehicle", vehicleId, "loan"],
    ["vehicle-loan", openLoan.id, "payment"],
    ["vehicle", vehicleId, "expense"],
    ["reports", "distributable-cash"],
  ]) {
    expect(queryClient.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true);
  }
}
