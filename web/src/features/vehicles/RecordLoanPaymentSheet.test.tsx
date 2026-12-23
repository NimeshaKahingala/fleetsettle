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
import { RecordLoanPaymentSheet } from "./RecordLoanPaymentSheet.js";

const today = asBusinessDate("2026-08-15");

function render({
  post = vi.fn().mockResolvedValue(payment),
  loan = openLoan,
  liabilityOwnerName,
}: {
  post?: ReturnType<typeof vi.fn>;
  loan?: typeof openLoan;
  liabilityOwnerName?: string;
} = {}) {
  const onOpenChange = vi.fn();
  const onSettleInstead = vi.fn();
  const result = renderWithProviders(
    <RecordLoanPaymentSheet
      open
      onOpenChange={onOpenChange}
      vehicleId="v1"
      loan={loan}
      liabilityOwnerName={liabilityOwnerName}
      today={today}
      onSettleInstead={onSettleInstead}
    />,
    { post },
  );
  return { ...result, post, onOpenChange, onSettleInstead };
}

/** F-12.2/UC-107: "one amount and one date. Nothing else is asked." */
test("posts the amount and today's business date, and nothing else", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await enterMoney(user, "Amount paid", "500");
  await user.click(screen.getByRole("button", { name: "Record the payment" }));

  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]).toEqual([
    `/api/vehicle-loan/${openLoan.id}/payment`,
    { amountMinor: "500", paidOn: today },
  ]);
});

test("the monthly instalment is shown as the expected figure, never pre-filled (M-40)", async () => {
  const user = userEvent.setup();
  render();

  expect(screen.getByRole("button", { name: "Record the payment" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Enter amount paid" }));
  expect(screen.getByText(/expected/)).toHaveTextContent("Rs 50,000");
});

test("F-12.2's refusal names what is left to pay and offers Settle and close in place", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(
      new ApiError(409, "LOAN_PAYMENT_EXCEEDS_REMAINING", "This payment (1) exceeds the 2", "r1"),
    );
  const { onSettleInstead, onOpenChange } = render({ post });

  await enterMoney(user, "Amount paid", "500");
  await user.click(screen.getByRole("button", { name: "Record the payment" }));

  const alert = await screen.findByText(/That is more than the/);
  expect(alert).toHaveTextContent("Rs 990,000 left to pay");
  expect(screen.queryByText(/exceeds the 2/)).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Settle and close instead" }));
  expect(onSettleInstead).toHaveBeenCalled();
  expect(onOpenChange).not.toHaveBeenCalledWith(false);
});

test("a closed loan's refusal is put into words", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(409, "LOAN_CLOSED", "This loan is already closed", "r1"));
  render({ post });

  await enterMoney(user, "Amount paid", "500");
  await user.click(screen.getByRole("button", { name: "Record the payment" }));

  expect(
    await screen.findByText(
      "This loan is already closed, so no more payments can be recorded against it.",
    ),
  ).toBeInTheDocument();
});

test("a closed period is shown with the server's own message", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(409, "PERIOD_CLOSED", "That month is closed", "r1"));
  render({ post });

  await enterMoney(user, "Amount paid", "500");
  await user.click(screen.getByRole("button", { name: "Record the payment" }));

  expect(await screen.findByText("That month is closed")).toBeInTheDocument();
});

test("UC-107: a loan in an owner's name says the payment counts as money he has taken out", () => {
  render({
    loan: { ...openLoan, liabilityOwnerUserId: "33333333-3333-4333-8333-333333333333" },
    liabilityOwnerName: "Nimal",
  });

  expect(screen.getByText(/This loan is in Nimal's name/)).toBeInTheDocument();
});

test("after a payment, the loan read, its payments, the vehicle's costs and distributable cash refetch", async () => {
  const user = userEvent.setup();
  const { queryClient, onOpenChange } = render();
  seedLoanReads(queryClient);

  await enterMoney(user, "Amount paid", "500");
  await user.click(screen.getByRole("button", { name: "Record the payment" }));

  await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expectLoanReadsInvalidated(queryClient);
});
