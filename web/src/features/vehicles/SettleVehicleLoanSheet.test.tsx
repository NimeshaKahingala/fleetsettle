import { asBusinessDate } from "@fleetsettle/shared";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import {
  closingPayment,
  enterMoney,
  expectLoanReadsInvalidated,
  openLoan,
  seedLoanReads,
} from "../../test/loanFixtures.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { SettleVehicleLoanSheet } from "./SettleVehicleLoanSheet.js";

const today = asBusinessDate("2026-08-15");

function sheet(onOpenChange: () => void, open = true) {
  return (
    <SettleVehicleLoanSheet
      open={open}
      onOpenChange={onOpenChange}
      vehicleId="v1"
      loan={openLoan}
      today={today}
    />
  );
}

function render(post = vi.fn().mockResolvedValue(closingPayment)) {
  const onOpenChange = vi.fn();
  const result = renderWithProviders(sheet(onOpenChange), { post });
  return { ...result, post, onOpenChange };
}

async function settle(user: ReturnType<typeof userEvent.setup>, digits = "8000") {
  await enterMoney(user, "Figure the lender quoted", digits);
  await user.click(screen.getByRole("button", { name: "Settle and close" }));
}

/** F-12.3/UC-108: "enter the quoted figure and the date. The loan closes." */
test("posts the quoted figure and today's business date to the loan's settle endpoint", async () => {
  const user = userEvent.setup();
  const { post } = render();

  expect(screen.getByRole("button", { name: "Settle and close" })).toBeDisabled();
  await settle(user);

  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]).toEqual([
    `/api/vehicle-loan/${openLoan.id}/settle`,
    { settlementAmountMinor: "8000", settledOn: today },
  ]);
});

test("states what happens to any shortfall before saving — waived by the lender", () => {
  render();
  expect(screen.getByText(/recorded as waived by the lender/)).toBeInTheDocument();
});

test("a date other than today is the date sent; a future one is caught in words", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await enterMoney(user, "Figure the lender quoted", "8000");
  fireEvent.change(screen.getByLabelText(/^Date settled/), { target: { value: "2026-08-16" } });
  expect(screen.getByText("The date can't be after today.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Settle and close" })).toBeDisabled();

  fireEvent.change(screen.getByLabelText(/^Date settled/), { target: { value: "2026-08-03" } });
  await user.click(screen.getByRole("button", { name: "Settle and close" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]?.[1]).toEqual({
    settlementAmountMinor: "8000",
    settledOn: "2026-08-03",
  });
});

test("Rs 0 — the lender letting the whole loan go — needs its own explicit confirmation", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await user.click(screen.getByRole("button", { name: "Enter figure the lender quoted" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByRole("button", { name: "Settle and close" })).toBeDisabled();

  await user.click(
    screen.getByRole("checkbox", {
      name: "The lender is letting the whole loan go — nothing is paid to close it",
    }),
  );
  await user.click(screen.getByRole("button", { name: "Settle and close" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]?.[1]).toEqual({ settlementAmountMinor: "0", settledOn: today });
});

test("a settlement above what is left quotes the server's figure and refetches", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(
      new ApiError(
        409,
        "LOAN_PAYMENT_EXCEEDS_REMAINING",
        "This settlement is more than what is left to pay",
        "r1",
        { remainingToPayMinor: "120000" },
      ),
    );
  const { onOpenChange, queryClient } = render(post);
  seedLoanReads(queryClient);

  await settle(user);

  expect(await screen.findByText(/That is more than the/)).toHaveTextContent(
    "Rs 1,200 left to pay",
  );
  expectLoanReadsInvalidated(queryClient);
  expect(onOpenChange).not.toHaveBeenCalledWith(false);
});

test("an already-closed loan is refused in words", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(409, "LOAN_CLOSED", "This loan is already closed", "r1"));
  render(post);

  await settle(user);

  expect(
    await screen.findByText(
      "This loan is already settled and closed, so nothing more can be recorded against it.",
    ),
  ).toBeInTheDocument();
});

test("PERIOD_CLOSED, as the server words it, becomes one plain sentence", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(
      new ApiError(
        409,
        "PERIOD_CLOSED",
        "No accounting period covers this business date yet",
        "r1",
      ),
    );
  render(post);

  await settle(user);

  expect(
    await screen.findByText(/There is no open month to record this in yet/),
  ).toBeInTheDocument();
});

test("a refusal does not survive closing and reopening the sheet", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(409, "LOAN_CLOSED", "This loan is already closed", "r1"));
  const onOpenChange = vi.fn();
  const { rerender } = renderWithProviders(sheet(onOpenChange), { post });

  await settle(user);
  expect(await screen.findByRole("alert")).toBeInTheDocument();

  rerender(sheet(onOpenChange, false));
  rerender(sheet(onOpenChange, true));

  await vi.waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});

test("after settling, the loan read, distributable cash and the owner's reads refetch", async () => {
  const user = userEvent.setup();
  const { queryClient, onOpenChange } = render();
  seedLoanReads(queryClient);

  await settle(user);

  await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expectLoanReadsInvalidated(queryClient);
});
