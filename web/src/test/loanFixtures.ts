import type { QueryClient } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import type { LoanPaymentResponse, VehicleLoanResponse } from "@fleetsettle/shared/schemas";
import { expect } from "vitest";

export const OWNER_ID = "33333333-3333-4333-8333-333333333333";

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

/**
 * A loan as the server returns it once settled and closed: `remainingToPayMinor`
 * is "0" (the read owns that, GAP-238 review #1), and `behindByMinor` is "0"
 * because nothing further can fall due. Its closing payment is below what was
 * left — the ordinary early-settlement case — with some principal waived.
 */
export const closedLoan: VehicleLoanResponse = {
  ...openLoan,
  closedOn: "2026-08-14",
  remainingToPayMinor: "0",
  behindByMinor: "0",
};

export const closingPayment: LoanPaymentResponse = {
  ...payment,
  id: "66666666-6666-4666-8666-666666666666",
  amountMinor: "80000000",
  paidOn: "2026-08-14",
  isSettlement: true,
  waivedMinor: "250000",
};

/**
 * GAP-238 review 2: a loan its own instalments have paid off. The server never
 * closes one by itself, so it reads open with nothing left to pay.
 */
export const fullyPaidLoan: VehicleLoanResponse = {
  ...openLoan,
  remainingToPayMinor: "0",
  behindByMinor: "0",
};

/** The closing payment such a loan gets: Rs 0, nothing waived. */
export const paidInFullClosingPayment: LoanPaymentResponse = {
  ...closingPayment,
  amountMinor: "0",
  waivedMinor: "0",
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
  queryClient.setQueryData(["partner", OWNER_ID], {});
  queryClient.setQueryData(["capital-contribution", OWNER_ID], []);
  queryClient.setQueryData(["partner-payout", OWNER_ID], []);
}

/** UI §7.12: the loan's own read, its payments, the vehicle's costs and distributable cash (UC-109) all refetch after every loan write. */
export function expectLoanReadsInvalidated(queryClient: QueryClient, vehicleId = "v1"): void {
  for (const key of [
    ["vehicle", vehicleId, "loan"],
    ["vehicle-loan", openLoan.id, "payment"],
    ["vehicle", vehicleId, "expense"],
    ["reports", "distributable-cash"],
    // A down payment is a capital contribution (W-52); a loan in an owner's
    // name pays out as his drawing (UC-107) — the owner's page must move too.
    ["partner", OWNER_ID],
    ["capital-contribution", OWNER_ID],
    ["partner-payout", OWNER_ID],
  ]) {
    expect(queryClient.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true);
  }
}
