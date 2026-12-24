import type { LoanPaymentResponse, VehicleLoanResponse } from "@fleetsettle/shared/schemas";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import {
  OWNER_ID,
  closedLoan,
  closingPayment,
  expectLoanReadsInvalidated,
  openLoan,
  payment,
  seedLoanReads,
} from "../../test/loanFixtures.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { VoidLoanPaymentSheet } from "./VoidLoanPaymentSheet.js";

function sheet({
  onOpenChange = () => {},
  open = true,
  loan = openLoan,
  target = payment,
  liabilityOwnerName,
}: {
  onOpenChange?: () => void;
  open?: boolean;
  loan?: VehicleLoanResponse | null;
  target?: LoanPaymentResponse | null;
  liabilityOwnerName?: string;
}) {
  return (
    <VoidLoanPaymentSheet
      open={open}
      onOpenChange={onOpenChange}
      vehicleId="v1"
      loan={loan}
      payment={target}
      liabilityOwnerName={liabilityOwnerName}
    />
  );
}

function render(
  post = vi.fn().mockResolvedValue({ id: payment.id, voidedAt: "2026-08-15T10:00:00Z" }),
  props: Parameters<typeof sheet>[0] = {},
) {
  const onOpenChange = vi.fn();
  const result = renderWithProviders(sheet({ onOpenChange, ...props }), { post });
  return { ...result, post, onOpenChange };
}

async function voidIt(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Reason"), "Entered twice");
  await user.click(screen.getByRole("button", { name: "Void payment" }));
}

/** F-8.5: a money correction always carries a reason. */
test("the void needs a reason, then posts it to this payment's own void endpoint", async () => {
  const user = userEvent.setup();
  const { post } = render();

  expect(screen.getByRole("button", { name: "Void payment" })).toBeDisabled();
  await voidIt(user);

  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]).toEqual([
    `/api/vehicle-loan/${openLoan.id}/payment/${payment.id}/void`,
    { reason: "Entered twice" },
  ]);
});

test("an ordinary payment on a business loan: remaining goes back up, its interest leaves the vehicle's costs", () => {
  render();

  expect(
    screen.getByText("Remaining to pay goes back up by this payment's amount."),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "Any interest and charges it recorded are removed from this vehicle's costs too.",
    ),
  ).toBeInTheDocument();
});

test("UC-107: on a loan in an owner's name, the void says his taken-out record is reversed too", () => {
  render(undefined, {
    loan: { ...openLoan, liabilityOwnerUserId: OWNER_ID },
    liabilityOwnerName: "Nimal",
  });

  expect(
    screen.getByText("It was recorded as money Nimal took out; that record is reversed too."),
  ).toBeInTheDocument();
  expect(screen.queryByText(/interest and charges/)).not.toBeInTheDocument();
});

test("F-12.3: voiding the closing payment says, before it is done, that the loan reopens", () => {
  render(undefined, { loan: closedLoan, target: closingPayment });

  expect(screen.getByText(/Voiding it reopens the loan/)).toBeInTheDocument();
});

test("the wording holds while the sheet closes and its payment is cleared", () => {
  const { rerender } = render(undefined, { loan: closedLoan, target: closingPayment });

  // The parent clears its selection in the same render that starts the
  // close; Radix keeps the content mounted through the exit animation, which
  // jsdom does not run — so the cleared props are rendered with the sheet
  // still open, the state the person sees while it slides away.
  rerender(sheet({ open: true, loan: null, target: null }));

  expect(screen.queryByText(/Voiding it reopens the loan/)).toBeInTheDocument();
});

test("a reason over the server's 500-character ceiling is caught in words, not 'Request failed validation'", () => {
  const { post } = render();

  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "x".repeat(501) } });

  expect(screen.getByText("Keep the reason to 500 characters or fewer.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Void payment" })).toBeDisabled();
  expect(post).not.toHaveBeenCalled();
});

test("INV-36: the server's VOID_BLOCKED on a closed loan is put into words and refetches", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(
      new ApiError(
        409,
        "VOID_BLOCKED",
        "This loan is settled and closed. Void its closing payment first, then this one.",
        "r1",
        { blocking: [{ kind: "loan_payment", id: closingPayment.id }] },
      ),
    );
  const { queryClient } = render(post);
  seedLoanReads(queryClient);

  await voidIt(user);

  expect(
    await screen.findByText(
      "This loan is settled and closed. Void its closing payment first, then this one.",
    ),
  ).toBeInTheDocument();
  expectLoanReadsInvalidated(queryClient);
});

test("an already-voided payment is refused in words", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(
      new ApiError(
        409,
        "LOAN_PAYMENT_ALREADY_VOIDED",
        "This payment has already been undone",
        "r1",
      ),
    );
  render(post);

  await voidIt(user);

  expect(await screen.findByText("This payment has already been voided.")).toBeInTheDocument();
});

test("a void whose interest sits in a closed month gets the plain PERIOD_CLOSED sentence", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(
      new ApiError(409, "PERIOD_CLOSED", "That accounting period is closed", "r1"),
    );
  render(post);

  await voidIt(user);

  expect(
    await screen.findByText(
      "This payment's month is already closed, so it can't be voided. Closed months stay as they are.",
    ),
  ).toBeInTheDocument();
});

test("a refusal for payment A is gone when the sheet reopens for payment B", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(
      new ApiError(
        409,
        "LOAN_PAYMENT_ALREADY_VOIDED",
        "This payment has already been undone",
        "r1",
      ),
    );
  const { rerender } = renderWithProviders(sheet({}), { post });

  await voidIt(user);
  expect(await screen.findByText("This payment has already been voided.")).toBeInTheDocument();

  rerender(sheet({ open: false }));
  rerender(
    sheet({ open: true, target: { ...payment, id: "77777777-7777-4777-8777-777777777777" } }),
  );

  await vi.waitFor(() =>
    expect(screen.queryByText("This payment has already been voided.")).not.toBeInTheDocument(),
  );
});

test("after a void, the loan read, distributable cash and the owner's reads refetch", async () => {
  const user = userEvent.setup();
  const { queryClient, onOpenChange } = render();
  seedLoanReads(queryClient);

  await voidIt(user);

  await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expectLoanReadsInvalidated(queryClient);
});

/** GAP-238 review 4/3: the fourth sheet's no-answer case — never "nothing was saved", and the loan refetches. */
test("no answer from the server says the void may have landed, and refetches the loan", async () => {
  const user = userEvent.setup();
  const { queryClient, onOpenChange } = render(
    vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
  );
  seedLoanReads(queryClient);

  await voidIt(user);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The server didn't answer, so this may or may not have been saved. Check the loan before trying again.",
  );
  expectLoanReadsInvalidated(queryClient);
  expect(onOpenChange).not.toHaveBeenCalledWith(false);
});

/**
 * GAP-238 review 4/2: the loan is settled from another device while this
 * sheet is open on an ordinary payment. INV-36 now refuses the void and
 * "remaining to pay goes back up" is no longer true, so the sheet says what
 * is, and offers only to dismiss.
 */
test("a loan settled while the sheet is open on an ordinary payment: says so, offers only Done", async () => {
  const user = userEvent.setup();
  const onOpenChange = vi.fn();
  const { rerender, post } = render(undefined, { onOpenChange });
  rerender(sheet({ onOpenChange, loan: closedLoan, target: payment }));

  expect(
    screen.getByText(/settled and closed on 14 Aug 2026\. Void its closing payment first/),
  ).toBeInTheDocument();
  expect(screen.queryByText(/goes back up/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Void payment" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(post).not.toHaveBeenCalled();
});
