import { asBusinessDate } from "@fleetsettle/shared";
import type { BusinessMemberResponse } from "@fleetsettle/shared/schemas";
import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import {
  enterMoney,
  expectLoanReadsInvalidated,
  openLoan,
  seedLoanReads,
} from "../../test/loanFixtures.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { withRequestKey } from "../../test/requestKey.js";
import { RecordVehicleLoanSheet } from "./RecordVehicleLoanSheet.js";

const today = asBusinessDate("2026-08-15");
const OWNER_ID = "33333333-3333-4333-8333-333333333333";
const members: BusinessMemberResponse[] = [
  { id: "m1", userId: OWNER_ID, displayName: "Nimal", role: "owner" },
  {
    id: "m2",
    userId: "44444444-4444-4444-8444-444444444444",
    displayName: "Kamal",
    role: "manager",
  },
];

function render(post = vi.fn().mockResolvedValue(openLoan), onOpenChange = vi.fn()) {
  const get = vi.fn().mockResolvedValue(members);
  const result = renderWithProviders(
    <RecordVehicleLoanSheet open onOpenChange={onOpenChange} vehicleId="v1" today={today} />,
    { get, post },
  );
  return { ...result, post, get, onOpenChange };
}

async function fillLevelOne(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Lender"), "People's Leasing");
  await enterMoney(user, "Amount borrowed", "1000");
  await enterMoney(user, "Total repayable", "1240");
  await user.type(screen.getByLabelText("Term in months"), "24");
}

/** U-2/F-12.1: "saves on lender + amount borrowed + total repayable + term alone" — the exact body, nothing at level 2. */
test("U-2: saves with level-1 fields only, and the body carries nothing else", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await fillLevelOne(user);
  await user.click(screen.getByRole("button", { name: "Record the loan" }));

  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]).toEqual([
    "/api/vehicle-loan",
    withRequestKey({
      vehicleId: "v1",
      lender: "People's Leasing",
      principalMinor: "1000",
      totalRepayableMinor: "1240",
      termMonths: 24,
      startedOn: today,
    }),
  ]);
});

test("the save stays disabled until all four level-1 figures are in", async () => {
  const user = userEvent.setup();
  render();
  const save = screen.getByRole("button", { name: "Record the loan" });

  expect(save).toBeDisabled();
  await user.type(screen.getByLabelText("Lender"), "People's Leasing");
  await enterMoney(user, "Amount borrowed", "1000");
  await enterMoney(user, "Total repayable", "1240");
  expect(save).toBeDisabled();
  await user.type(screen.getByLabelText("Term in months"), "24");
  expect(save).toBeEnabled();
});

test("a total repayable below the amount borrowed is named and blocks the save", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await user.type(screen.getByLabelText("Lender"), "People's Leasing");
  await enterMoney(user, "Amount borrowed", "1000");
  await enterMoney(user, "Total repayable", "900");
  await user.type(screen.getByLabelText("Term in months"), "24");

  expect(
    screen.getByText("The total repayable can't be less than the amount borrowed."),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Record the loan" })).toBeDisabled();
  expect(post).not.toHaveBeenCalled();
});

test("level 2: instalment, down payment with its one owner, and an owner's name all reach the body", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await fillLevelOne(user);
  await user.click(screen.getByRole("button", { name: "More" }));
  await enterMoney(user, "Monthly instalment", "50");
  await user.type(screen.getByLabelText(/Payment day of the month/), "12");
  await enterMoney(user, "Down payment", "200");
  await user.selectOptions(await screen.findByLabelText(/Down payment paid by/), "Nimal");
  await user.selectOptions(screen.getByLabelText(/Loan is in the name of/), "Nimal");
  expect(
    screen.getByText(/Payments on this loan will count as money that owner has taken out/),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Record the loan" }));

  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]?.[1]).toEqual(
    withRequestKey({
      vehicleId: "v1",
      lender: "People's Leasing",
      principalMinor: "1000",
      totalRepayableMinor: "1240",
      termMonths: 24,
      startedOn: today,
      monthlyPaymentMinor: "50",
      paymentDay: 12,
      downPaymentMinor: "200",
      downPaymentByUserId: OWNER_ID,
      liabilityOwnerUserId: OWNER_ID,
    }),
  );
});

test("the owner pickers offer owners only, never the manager", async () => {
  const user = userEvent.setup();
  render();
  await user.click(screen.getByRole("button", { name: "More" }));

  const funder = await screen.findByLabelText(/Down payment paid by/);
  await screen.findAllByRole("option", { name: "Nimal" });
  expect(funder).not.toHaveTextContent("Kamal");
});

test("W-52: a down payment with no owner named blocks the save and says why", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await fillLevelOne(user);
  await user.click(screen.getByRole("button", { name: "More" }));
  await enterMoney(user, "Down payment", "200");

  expect(screen.getByText("Choose the one owner who paid it")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Record the loan" })).toBeDisabled();
  expect(post).not.toHaveBeenCalled();
});

test("a server refusal is shown, and the sheet stays open", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(404, "NOT_FOUND", "No such vehicle in this business", "r1"));
  const { onOpenChange } = render(post);

  await fillLevelOne(user);
  await user.click(screen.getByRole("button", { name: "Record the loan" }));

  expect(await screen.findByText("No such vehicle in this business")).toBeInTheDocument();
  expect(onOpenChange).not.toHaveBeenCalledWith(false);
});

test("after saving, the vehicle's loan read and distributable cash both refetch", async () => {
  const user = userEvent.setup();
  const { queryClient, onOpenChange } = render();
  seedLoanReads(queryClient);

  await fillLevelOne(user);
  await user.click(screen.getByRole("button", { name: "Record the loan" }));

  await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  expectLoanReadsInvalidated(queryClient);
});

test("level 2: a purchase price reaches the body on its own", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await fillLevelOne(user);
  await user.click(screen.getByRole("button", { name: "More" }));
  await enterMoney(user, "Purchase price", "3000");
  await user.click(screen.getByRole("button", { name: "Record the loan" }));

  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]?.[1]).toMatchObject({ purchaseCostMinor: "3000" });
  expect(post.mock.calls[0]?.[1]).not.toHaveProperty("downPaymentMinor");
});

test("a start date other than today is the date sent; one after today is caught in words", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await fillLevelOne(user);
  fireEvent.change(screen.getByLabelText(/^Started on/), { target: { value: "2026-09-01" } });
  expect(screen.getByText("The start date can't be after today.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Record the loan" })).toBeDisabled();

  fireEvent.change(screen.getByLabelText(/^Started on/), { target: { value: "2025-03-01" } });
  await user.click(screen.getByRole("button", { name: "Record the loan" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]?.[1]).toMatchObject({ startedOn: "2025-03-01" });
});

test("an invalid payment day is named, opens the section, and blocks the save", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await fillLevelOne(user);
  await user.click(screen.getByRole("button", { name: "More" }));
  await user.type(screen.getByLabelText(/Payment day of the month/), "32");

  expect(screen.getByText("Enter a day from 1 to 31")).toBeInTheDocument();
  expect(screen.getByLabelText(/Payment day of the month/)).toHaveAttribute(
    "aria-describedby",
    "loan-payment-day-error",
  );
  expect(screen.getByRole("button", { name: "Record the loan" })).toBeDisabled();
  expect(post).not.toHaveBeenCalled();
});

test("a term over the ceiling is a clean validation message, never a server overflow", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await user.type(screen.getByLabelText("Lender"), "People's Leasing");
  await enterMoney(user, "Amount borrowed", "1000");
  await enterMoney(user, "Total repayable", "1240");
  await user.type(screen.getByLabelText("Term in months"), "601");

  expect(screen.getByText("Enter a whole number of months, from 1 to 600")).toBeInTheDocument();
  expect(screen.getByLabelText("Term in months")).toHaveAttribute(
    "aria-describedby",
    "loan-term-error",
  );
  expect(screen.getByRole("button", { name: "Record the loan" })).toBeDisabled();
  expect(post).not.toHaveBeenCalled();
});

test("W-52: an owner named with no down payment is caught too", async () => {
  const user = userEvent.setup();
  render();

  await fillLevelOne(user);
  await user.click(screen.getByRole("button", { name: "More" }));
  await user.selectOptions(await screen.findByLabelText(/Down payment paid by/), "Nimal");

  expect(screen.getByText("Enter the down payment, or clear who paid it.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Record the loan" })).toBeDisabled();
});

test("a down payment left at Rs 0 is no down payment: no owner demanded, nothing sent", async () => {
  const user = userEvent.setup();
  const { post } = render();

  await fillLevelOne(user);
  await user.click(screen.getByRole("button", { name: "More" }));
  await user.click(screen.getByRole("button", { name: "Enter down payment" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(screen.queryByText("Choose the one owner who paid it")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Record the loan" }));
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  expect(post.mock.calls[0]?.[1]).not.toHaveProperty("downPaymentMinor");
  expect(post.mock.calls[0]?.[1]).not.toHaveProperty("downPaymentByUserId");
});

test("PERIOD_CLOSED and the server's future-date wording are put into plain sentences", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValueOnce(
      new ApiError(
        409,
        "PERIOD_CLOSED",
        "No accounting period covers this business date yet",
        "r1",
      ),
    )
    .mockRejectedValueOnce(
      new ApiError(400, "VALIDATION_ERROR", "startedOn cannot be in the future", "r2"),
    );
  render(post);

  await fillLevelOne(user);
  await user.click(screen.getByRole("button", { name: "Record the loan" }));
  expect(
    await screen.findByText(/There is no open month to record this in yet/),
  ).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Record the loan" }));
  expect(await screen.findByText("The date can't be after today.")).toBeInTheDocument();
  expect(screen.queryByText(/startedOn/)).not.toBeInTheDocument();
});

test("a refusal does not survive closing and reopening the sheet", async () => {
  const user = userEvent.setup();
  const post = vi
    .fn()
    .mockRejectedValue(new ApiError(404, "NOT_FOUND", "No such vehicle in this business", "r1"));
  const get = vi.fn().mockResolvedValue(members);
  const { rerender } = renderWithProviders(
    <RecordVehicleLoanSheet open onOpenChange={() => {}} vehicleId="v1" today={today} />,
    { get, post },
  );

  await fillLevelOne(user);
  await user.click(screen.getByRole("button", { name: "Record the loan" }));
  expect(await screen.findByText("No such vehicle in this business")).toBeInTheDocument();

  rerender(
    <RecordVehicleLoanSheet open={false} onOpenChange={() => {}} vehicleId="v1" today={today} />,
  );
  rerender(<RecordVehicleLoanSheet open onOpenChange={() => {}} vehicleId="v1" today={today} />);

  await vi.waitFor(() =>
    expect(screen.queryByText("No such vehicle in this business")).not.toBeInTheDocument(),
  );
});

test("no answer from the server says the loan may have been recorded, and refetches the vehicle's loans", async () => {
  const user = userEvent.setup();
  const { queryClient } = render(vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
  seedLoanReads(queryClient);

  await fillLevelOne(user);
  await user.click(screen.getByRole("button", { name: "Record the loan" }));

  expect(
    await screen.findByText(
      "The server didn't answer, so this may or may not have been saved. Check the loan before trying again.",
    ),
  ).toBeInTheDocument();
  expectLoanReadsInvalidated(queryClient);
});
