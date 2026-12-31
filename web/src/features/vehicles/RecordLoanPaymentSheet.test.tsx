import { asBusinessDate } from "@fleetsettle/shared";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import {
  closedLoan,
  enterMoney,
  expectLoanReadsInvalidated,
  openLoan,
  payment,
  seedLoanReads,
} from "../../test/loanFixtures.js";
import { BusinessClock } from "../../lib/useBusinessToday.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { withRequestKey } from "../../test/requestKey.js";
import { RecordLoanPaymentSheet } from "./RecordLoanPaymentSheet.js";

const today = asBusinessDate("2026-08-15");

function sheet(
  props: Partial<React.ComponentProps<typeof RecordLoanPaymentSheet>> & {
    onOpenChange: () => void;
    onSettleInstead: () => void;
  },
) {
  return <RecordLoanPaymentSheet open vehicleId="v1" loan={openLoan} today={today} {...props} />;
}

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
    sheet({ onOpenChange, onSettleInstead, loan, liabilityOwnerName }),
    { post },
  );
  return { ...result, post, onOpenChange, onSettleInstead };
}

async function pay(user: ReturnType<typeof userEvent.setup>) {
  await enterMoney(user, "Amount paid", "500");
  await user.click(screen.getByRole("button", { name: "Record the payment" }));
}

/** F-12.2/UC-107: "one amount and one date. Nothing else is asked." */
test("posts the amount and today's business date, and nothing else", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await pay(user);

  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]).toEqual([
    `/api/vehicle-loan/${openLoan.id}/payment`,
    withRequestKey({ amountMinor: "500", paidOn: today }),
  ]);
});

test("a date other than today is the date sent", async () => {
  const user = userEvent.setup();
  const { post } = render();

  fireEvent.change(screen.getByLabelText(/^Date paid/), { target: { value: "2026-08-02" } });
  await pay(user);

  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]?.[1]).toEqual(
    withRequestKey({ amountMinor: "500", paidOn: "2026-08-02" }),
  );
});

test("a date after the business's today is caught before saving, in words", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await enterMoney(user, "Amount paid", "500");
  fireEvent.change(screen.getByLabelText(/^Date paid/), { target: { value: "2026-08-16" } });

  expect(screen.getByText("The date can't be after today.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Record the payment" })).toBeDisabled();
  expect(post).not.toHaveBeenCalled();
});

test("the monthly instalment is shown as the expected figure, never pre-filled (M-41)", async () => {
  const user = userEvent.setup();
  render();

  expect(screen.getByRole("button", { name: "Record the payment" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Enter amount paid" }));
  expect(screen.getByText(/expected/)).toHaveTextContent("Rs 50,000");
});

test("F-12.2's refusal quotes the server's own figure, refetches, and Settle and close instead does not post again", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(
      new ApiError(
        409,
        "LOAN_PAYMENT_EXCEEDS_REMAINING",
        "This payment is more than what is left to pay — settle and close instead if this is meant to end the loan",
        "r1",
        { remainingToPayMinor: "120000" },
      ),
    );
  const { onSettleInstead, onOpenChange, queryClient } = render({ post });
  seedLoanReads(queryClient);

  await pay(user);

  // The server's figure (Rs 1,200), not the card's stale Rs 990,000.
  expect(await screen.findByText(/That is more than the/)).toHaveTextContent(
    "Rs 1,200 left to pay",
  );
  expectLoanReadsInvalidated(queryClient);
  await user.click(screen.getByRole("button", { name: "Settle and close instead" }));
  expect(onSettleInstead).toHaveBeenCalled();
  expect(post).toHaveBeenCalledTimes(1);
  expect(onOpenChange).not.toHaveBeenCalledWith(false);
});

test("a closed loan's refusal is put into words and refetches the stale card", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(409, "LOAN_CLOSED", "This loan is already closed", "r1"));
  const { queryClient } = render({ post });
  seedLoanReads(queryClient);

  await pay(user);

  expect(
    await screen.findByText(
      "This loan is already settled and closed, so nothing more can be recorded against it.",
    ),
  ).toBeInTheDocument();
  expectLoanReadsInvalidated(queryClient);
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
  render({ post });

  await pay(user);

  expect(
    await screen.findByText(
      "There is no open month to record this in yet. Once the next month is open, try again.",
    ),
  ).toBeInTheDocument();
});

test("the server's future-date refusal never shows its wire field name", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(
      new ApiError(400, "VALIDATION_ERROR", "paidOn cannot be in the future", "r1"),
    );
  render({ post });

  await pay(user);

  expect(await screen.findByText("The date can't be after today.")).toBeInTheDocument();
  expect(screen.queryByText(/paidOn/)).not.toBeInTheDocument();
});

test("a refusal does not survive closing and reopening the sheet", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(409, "LOAN_CLOSED", "This loan is already closed", "r1"));
  const onOpenChange = vi.fn();
  const onSettleInstead = vi.fn();
  const { rerender } = renderWithProviders(sheet({ onOpenChange, onSettleInstead }), { post });

  await pay(user);
  expect(await screen.findByRole("alert")).toBeInTheDocument();

  rerender(sheet({ onOpenChange, onSettleInstead, open: false }));
  rerender(sheet({ onOpenChange, onSettleInstead, open: true }));

  await vi.waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
});

test("UC-107: a loan in an owner's name says the payment counts as money he has taken out", () => {
  render({
    loan: { ...openLoan, liabilityOwnerUserId: "33333333-3333-4333-8333-333333333333" },
    liabilityOwnerName: "Nimal",
  });

  expect(screen.getByText(/This loan is in Nimal's name/)).toBeInTheDocument();
});

test("after a payment, the loan read, its payments, the vehicle's costs, distributable cash and the owner's reads refetch", async () => {
  const user = userEvent.setup();
  const { queryClient, onOpenChange } = render();
  seedLoanReads(queryClient);

  await pay(user);

  await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expectLoanReadsInvalidated(queryClient);
});

/**
 * GAP-238 review 3/C: a payment has no idempotency key, so "nothing was
 * saved — try again" would record an instalment twice whenever the answer,
 * not the request, was lost. The sheet says it may have landed and refetches
 * the loan so the card shows whether it did.
 */
test("no answer from the server never claims nothing was saved, and refetches the loan", async () => {
  const user = userEvent.setup();
  const { queryClient, onOpenChange } = render({
    post: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  });
  seedLoanReads(queryClient);

  await pay(user);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The server didn't answer, so this may or may not have been saved. Check the loan before trying again.",
  );
  expectLoanReadsInvalidated(queryClient);
  expect(onOpenChange).not.toHaveBeenCalledWith(false);
});

/** GAP-238 review 4/2: settled meanwhile — the sheet stops offering a payment the server would refuse. */
test("a loan settled while the sheet is open says so and offers only Done", async () => {
  const user = userEvent.setup();
  const onOpenChange = vi.fn();
  const onSettleInstead = vi.fn();
  const { rerender } = renderWithProviders(sheet({ onOpenChange, onSettleInstead }), {
    post: vi.fn(),
  });
  rerender(sheet({ onOpenChange, onSettleInstead, loan: closedLoan }));

  expect(
    screen.getByText(/settled and closed on 14 Aug 2026\. Nothing more can be recorded/),
  ).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Record the payment" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
});

test("M-58: open since yesterday, the new day is not refused as one to come", () => {
  let clock = today;
  renderWithProviders(
    <BusinessClock.Provider value={() => clock}>
      {sheet({ onOpenChange: vi.fn(), onSettleInstead: vi.fn() })}
    </BusinessClock.Provider>,
  );
  clock = asBusinessDate("2026-08-16");
  const paidOn = screen.getByLabelText(/^Date paid/);
  fireEvent.change(paidOn, { target: { value: "2026-08-16" } });
  expect(screen.queryByText("The date can't be after today.")).not.toBeInTheDocument();
  fireEvent.change(paidOn, { target: { value: "2026-08-17" } });
  expect(screen.getByText("The date can't be after today.")).toBeInTheDocument();
});
