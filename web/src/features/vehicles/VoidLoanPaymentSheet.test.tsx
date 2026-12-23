import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import {
  expectLoanReadsInvalidated,
  openLoan,
  payment,
  seedLoanReads,
} from "../../test/loanFixtures.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { VoidLoanPaymentSheet } from "./VoidLoanPaymentSheet.js";

function render(
  post = vi.fn().mockResolvedValue({ id: payment.id, voidedAt: "2026-08-15T10:00:00Z" }),
  target = payment,
) {
  const onOpenChange = vi.fn();
  const result = renderWithProviders(
    <VoidLoanPaymentSheet
      open
      onOpenChange={onOpenChange}
      vehicleId="v1"
      loanId={openLoan.id}
      payment={target}
    />,
    { post },
  );
  return { ...result, post, onOpenChange };
}

/** F-8.5: a money correction always carries a reason. */
test("the void needs a reason, then posts it to this payment's own void endpoint", async () => {
  const user = userEvent.setup();
  const { post } = render();

  expect(screen.getByRole("button", { name: "Void payment" })).toBeDisabled();
  await user.type(screen.getByLabelText("Reason"), "Entered twice");
  await user.click(screen.getByRole("button", { name: "Void payment" }));

  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]).toEqual([
    `/api/vehicle-loan/${openLoan.id}/payment/${payment.id}/void`,
    { reason: "Entered twice" },
  ]);
});

test("F-12.3: voiding the closing payment says, before it is done, that the loan reopens", () => {
  render(undefined, { ...payment, isSettlement: true });

  expect(screen.getByText(/Voiding it reopens the loan/)).toBeInTheDocument();
});

test("an already-voided payment is refused in words", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(409, "LOAN_PAYMENT_ALREADY_VOIDED", "raw", "r1"));
  render(post);

  await user.type(screen.getByLabelText("Reason"), "Entered twice");
  await user.click(screen.getByRole("button", { name: "Void payment" }));

  expect(await screen.findByText("This payment has already been voided.")).toBeInTheDocument();
});

test("a void whose interest sits in a closed month shows the server's PERIOD_CLOSED message", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(409, "PERIOD_CLOSED", "That month is closed", "r1"));
  render(post);

  await user.type(screen.getByLabelText("Reason"), "Entered twice");
  await user.click(screen.getByRole("button", { name: "Void payment" }));

  expect(await screen.findByText("That month is closed")).toBeInTheDocument();
});

test("after a void, the loan read and distributable cash refetch", async () => {
  const user = userEvent.setup();
  const { queryClient, onOpenChange } = render();
  seedLoanReads(queryClient);

  await user.type(screen.getByLabelText("Reason"), "Entered twice");
  await user.click(screen.getByRole("button", { name: "Void payment" }));

  await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expectLoanReadsInvalidated(queryClient);
});
