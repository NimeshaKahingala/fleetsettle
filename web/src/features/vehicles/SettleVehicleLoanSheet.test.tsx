import { asBusinessDate } from "@fleetsettle/shared";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import {
  enterMoney,
  expectLoanReadsInvalidated,
  openLoan,
  payment,
  seedLoanReads,
} from "../../test/loanFixtures.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { SettleVehicleLoanSheet } from "./SettleVehicleLoanSheet.js";

const today = asBusinessDate("2026-08-15");

function render(post = vi.fn().mockResolvedValue({ ...payment, isSettlement: true })) {
  const onOpenChange = vi.fn();
  const result = renderWithProviders(
    <SettleVehicleLoanSheet
      open
      onOpenChange={onOpenChange}
      vehicleId="v1"
      loan={openLoan}
      today={today}
    />,
    { post },
  );
  return { ...result, post, onOpenChange };
}

/** F-12.3/UC-108: "enter the quoted figure and the date. The loan closes." */
test("posts the quoted figure and today's business date to the loan's settle endpoint", async () => {
  const user = userEvent.setup();
  const { post } = render();

  expect(screen.getByRole("button", { name: "Settle and close" })).toBeDisabled();
  await enterMoney(user, "Figure the lender quoted", "8000");
  await user.click(screen.getByRole("button", { name: "Settle and close" }));

  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]).toEqual([
    `/api/vehicle-loan/${openLoan.id}/settle`,
    { settlementAmountMinor: "8000", settledOn: today },
  ]);
});

test("a settlement above what is left is refused in words that name the figure", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(409, "LOAN_PAYMENT_EXCEEDS_REMAINING", "raw", "r1"));
  const { onOpenChange } = render(post);

  await enterMoney(user, "Figure the lender quoted", "8000");
  await user.click(screen.getByRole("button", { name: "Settle and close" }));

  expect(await screen.findByText(/That is more than the/)).toHaveTextContent(
    "Rs 990,000 left to pay",
  );
  expect(onOpenChange).not.toHaveBeenCalledWith(false);
});

test("an already-closed loan is refused in words", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockRejectedValue(new ApiError(409, "LOAN_CLOSED", "raw", "r1"));
  render(post);

  await enterMoney(user, "Figure the lender quoted", "8000");
  await user.click(screen.getByRole("button", { name: "Settle and close" }));

  expect(await screen.findByText("This loan is already closed.")).toBeInTheDocument();
});

test("after settling, the loan read and distributable cash refetch", async () => {
  const user = userEvent.setup();
  const { queryClient, onOpenChange } = render();
  seedLoanReads(queryClient);

  await enterMoney(user, "Figure the lender quoted", "8000");
  await user.click(screen.getByRole("button", { name: "Settle and close" }));

  await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expectLoanReadsInvalidated(queryClient);
});
