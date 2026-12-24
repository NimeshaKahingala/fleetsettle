import { asBusinessDate } from "@fleetsettle/shared";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import {
  closedLoan,
  closingPayment,
  enterMoney,
  expectLoanReadsInvalidated,
  fullyPaidLoan,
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
    // The premise travels with it: what the sheet showed as left to pay (GAP-238 review 3/B).
    { settlementAmountMinor: "8000", settledOn: today, expectedRemainingMinor: "99000000" },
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
    expectedRemainingMinor: "99000000",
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
  expect(post.mock.calls[0]?.[1]).toEqual({
    settlementAmountMinor: "0",
    settledOn: today,
    expectedRemainingMinor: "99000000",
  });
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

/**
 * GAP-238 review 2: every loan that runs to term ends here. Closing it must
 * not make anyone tick "the lender is letting the whole loan go" — nothing was
 * let go — and there is no figure to enter.
 */
test("a loan its payments have paid off closes without a figure, a waiver or a forgiveness tick", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockResolvedValue(closingPayment);
  renderWithProviders(
    <SettleVehicleLoanSheet
      open
      onOpenChange={() => {}}
      vehicleId="v1"
      loan={fullyPaidLoan}
      today={today}
    />,
    { post },
  );

  expect(screen.getByRole("dialog", { name: "Close the loan" })).toBeInTheDocument();
  expect(screen.getByText(/this loan is fully paid/)).toHaveTextContent("nothing is waived");
  expect(screen.queryByText(/waived by the lender/)).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Enter figure the lender quoted" }),
  ).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Close the loan" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]).toEqual([
    `/api/vehicle-loan/${fullyPaidLoan.id}/settle`,
    // "Nothing is waived" is stated as a premise the server checks: if a
    // payment was voided meanwhile, it refuses rather than waiving it.
    { settlementAmountMinor: "0", settledOn: today, expectedRemainingMinor: "0" },
  ]);
});

test("the Rs 0 tick does not survive the figure changing away from Rs 0 and back", async () => {
  const user = userEvent.setup();
  const { post } = render();
  const tick = () =>
    screen.getByRole("checkbox", {
      name: "The lender is letting the whole loan go — nothing is paid to close it",
    });

  await user.click(screen.getByRole("button", { name: "Enter figure the lender quoted" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await user.click(tick());
  expect(screen.getByRole("button", { name: "Settle and close" })).toBeEnabled();

  // The field now shows Rs 0, so the pad opens from its own figure button.
  await user.click(screen.getByRole("button", { name: /Rs.0$/ }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await user.click(screen.getByRole("button", { name: /0\.05/ }));
  await user.click(screen.getByRole("button", { name: "Backspace" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(tick()).not.toBeChecked();
  expect(screen.getByRole("button", { name: "Settle and close" })).toBeDisabled();
  expect(post).not.toHaveBeenCalled();
});

/**
 * GAP-238 review 3/C: no answer is not "nothing was saved" — a response lost
 * after the server committed looks the same. The sheet never claims it, and
 * refetches so the card shows whether the loan closed.
 */
test("no answer from the server says it may have been saved, and refetches the loan", async () => {
  const user = userEvent.setup();
  const { queryClient } = render(vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
  seedLoanReads(queryClient);

  await settle(user);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The server didn't answer, so this may or may not have been saved. Check the loan before trying again.",
  );
  expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();
  expect(screen.queryByText(/nothing was saved/)).not.toBeInTheDocument();
  expectLoanReadsInvalidated(queryClient);
});

/**
 * GAP-238 review 3/B: the sheet said "no money moves and nothing is waived";
 * another device voided an instalment meanwhile. The server refuses, and the
 * sheet says what changed, with the server's figure, and refetches.
 */
test("a close refused because what is left changed says so with the server's figure, and refetches", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(
      new ApiError(
        409,
        "LOAN_REMAINING_CHANGED",
        "What is left to pay on this loan has changed since this settlement was entered",
        "r1",
        { remainingToPayMinor: "500000" },
      ),
    );
  const onOpenChange = vi.fn();
  const { queryClient } = renderWithProviders(
    <SettleVehicleLoanSheet
      open
      onOpenChange={onOpenChange}
      vehicleId="v1"
      loan={fullyPaidLoan}
      today={today}
    />,
    { post },
  );
  seedLoanReads(queryClient);

  await user.click(screen.getByRole("button", { name: "Close the loan" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "What is left to pay on this loan has changed since this was opened — it is now Rs 5,000, so nothing was closed. Check the figure and try again.",
  );
  expectLoanReadsInvalidated(queryClient);
  expect(onOpenChange).not.toHaveBeenCalledWith(false);
});

/**
 * GAP-238 review 4/2: settle early for Rs 80; the server commits; the answer
 * is lost; the refetch brings the now-closed loan (remaining "0", as the
 * server reads every closed loan) into the still-open sheet. It must not then
 * read "this loan is fully paid … nothing is waived" with a live Close the
 * loan button — it says the loan is closed, and offers only Done.
 */
test("after a lost answer, a refetched closed loan reads as closed — never as fully paid with a Close button", async () => {
  const user = userEvent.setup();
  const onOpenChange = vi.fn();
  const post = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
  const view = (loan: typeof openLoan) => (
    <SettleVehicleLoanSheet
      open
      onOpenChange={onOpenChange}
      vehicleId="v1"
      loan={loan}
      today={today}
    />
  );
  const { rerender } = renderWithProviders(view(openLoan), { post });

  await settle(user);
  await screen.findByRole("alert");
  rerender(view(closedLoan));

  expect(screen.getByText(/settled and closed on 14 Aug 2026/)).toBeInTheDocument();
  expect(screen.queryByText(/fully paid/)).not.toBeInTheDocument();
  expect(screen.queryByText(/nothing is waived/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Close the loan" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Settle and close" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(post).toHaveBeenCalledTimes(1);
});
