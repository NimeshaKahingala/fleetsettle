import { asBusinessDate } from "@fleetsettle/shared";
import type { LoanPaymentResponse, VehicleLoanResponse } from "@fleetsettle/shared/schemas";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import {
  closedLoan,
  closingPayment,
  enterMoney,
  fullyPaidLoan,
  openLoan,
  paidInFullClosingPayment,
  payment,
} from "../../test/loanFixtures.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { VehicleLoanSection } from "./VehicleLoanSection.js";

const today = asBusinessDate("2026-08-15");
const manager = { userId: "u1", businessId: "b1", role: "manager" as const };
const owner = { userId: "u1", businessId: "b1", role: "owner" as const };

function getFor(loans: VehicleLoanResponse[], payments: LoanPaymentResponse[] = []) {
  const get = vi.fn();
  get.mockImplementation((path: string) => {
    if (path === "/api/vehicle/v1/loan") return Promise.resolve(loans);
    if (path.endsWith("/payment")) return Promise.resolve(payments);
    return Promise.resolve([]);
  });
  return get;
}

test("F-12.4: shows remaining to pay and behind by, with a word and an icon beside the colour", async () => {
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    {
      get: getFor([openLoan]),
    },
    undefined,
    manager,
  );

  expect(await screen.findByText("People's Leasing")).toBeInTheDocument();
  expect(screen.getByText("Loan · 1")).toBeInTheDocument();
  expect(screen.getByText("Remaining to pay").nextSibling).toHaveTextContent("Rs 990,000");
  expect(screen.getByText(/Behind by/)).toHaveTextContent("Behind by Rs 45,000");
  expect(screen.getByText("Open")).toBeInTheDocument();
});

test("W-56: no monthly instalment means behind by is not available — never Rs 0", async () => {
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    {
      get: getFor([{ ...openLoan, monthlyPaymentMinor: null, behindByMinor: null }]),
    },
    undefined,
    manager,
  );

  expect(
    await screen.findByLabelText("Not available: no monthly instalment entered"),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Rs 0/)).not.toBeInTheDocument();
});

test("zero behind reads as up to date, a different fact from not available", async () => {
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    {
      get: getFor([{ ...openLoan, behindByMinor: "0" }]),
    },
    undefined,
    manager,
  );

  expect(await screen.findByText(/up to date/)).toHaveTextContent("Behind by Rs 0 · up to date");
});

test("a closed loan, as the server returns it, shows what is true: when it closed, what was paid, what was waived", async () => {
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    { get: getFor([closedLoan], [payment, closingPayment]) },
    undefined,
    owner,
  );

  expect(
    await screen.findByText("Settled and closed on 14 Aug 2026 · nothing left to pay"),
  ).toBeInTheDocument();
  expect(await screen.findByText(/Paid to close/)).toHaveTextContent(
    "Paid to close Rs 800,000 · Waived by the lender Rs 2,500",
  );
  expect(screen.getByText("Closed")).toBeInTheDocument();
  expect(screen.queryByText("Remaining to pay")).not.toBeInTheDocument();
  expect(screen.queryByText(/Behind by/)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Record a payment" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Settle and close" })).not.toBeInTheDocument();
});

test("INV-36: on a closed loan only the closing payment offers Void", async () => {
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    { get: getFor([closedLoan], [payment, closingPayment]) },
    undefined,
    manager,
  );

  expect(await screen.findByText("Payments · 2")).toBeInTheDocument();
  const voids = screen.getAllByRole("button", { name: "Void" });
  expect(voids).toHaveLength(1);
  // The closing payment is the newest, so it is the first row.
  expect(voids[0]?.closest("div.flex")).toHaveTextContent("Settled and closed");
});

test("two loans are headed 'Loans · 2', open first", async () => {
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    {
      get: getFor([
        { ...closedLoan, id: "88888888-8888-4888-8888-888888888888", lender: "Old Leasing" },
        openLoan,
      ]),
    },
    undefined,
    manager,
  );

  expect(await screen.findByText("Loans · 2")).toBeInTheDocument();
  const lenders = screen.getAllByText(/Leasing$/).map((el) => el.textContent);
  expect(lenders).toEqual(["People's Leasing", "Old Leasing"]);
});

test("while the loan read is in flight, it says so rather than showing nothing", () => {
  const get = vi.fn().mockReturnValue(new Promise(() => {}));
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    { get },
    undefined,
    manager,
  );

  expect(screen.getByText("Loading this vehicle's loan…")).toBeInTheDocument();
});

test("while a loan's payments are in flight, the card says so", async () => {
  const get = vi
    .fn()
    .mockImplementation((path: string) =>
      path === "/api/vehicle/v1/loan" ? Promise.resolve([openLoan]) : new Promise(() => {}),
    );
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    { get },
    undefined,
    manager,
  );

  expect(await screen.findByText("Loading payments…")).toBeInTheDocument();
});

test("a voided row's reason stays readable — only the figure and date are struck through", async () => {
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    {
      get: getFor(
        [openLoan],
        [{ ...payment, voidedAt: "2026-08-13T00:00:00Z", voidedReason: "Entered twice" }],
      ),
    },
    undefined,
    manager,
  );

  const reason = await screen.findByText("Voided — Entered twice");
  expect(reason.closest(".line-through")).toBeNull();
  const row = reason.parentElement;
  if (row === null) throw new Error("expected the payment row");
  expect(within(row).getByText("Rs 50,000").closest(".line-through")).not.toBeNull();
});

test("hand-off: a payment refused as more than is left opens Settle and close, with no second payment posted", async () => {
  const user = userEvent.setup();
  const post = vi.fn().mockRejectedValue(
    new ApiError(409, "LOAN_PAYMENT_EXCEEDS_REMAINING", "more than left", "r1", {
      remainingToPayMinor: "99000000",
    }),
  );
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    { get: getFor([openLoan], [payment]), post },
    undefined,
    manager,
  );

  await user.click(await screen.findByRole("button", { name: "Record a payment" }));
  await enterMoney(user, "Amount paid", "500");
  await user.click(screen.getByRole("button", { name: "Record the payment" }));
  await user.click(await screen.findByRole("button", { name: "Settle and close instead" }));

  expect(await screen.findByRole("dialog", { name: "Settle and close" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: "Record a loan payment" })).not.toBeInTheDocument();
  expect(post).toHaveBeenCalledTimes(1);
});

/**
 * GAP-238 review 3: the refusal refetches the loan read, and both the sheet
 * that was refused and the Settle sheet it hands off to must show the loan
 * as it now is — not the snapshot taken when the first sheet opened.
 */
test("after a refusal refetches the loan, the open sheet and the settle hand-off show the current figure", async () => {
  const user = userEvent.setup();
  const latest = { ...openLoan, remainingToPayMinor: "120000" };
  let loanReads = 0;
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/vehicle/v1/loan") {
      loanReads += 1;
      return Promise.resolve([loanReads === 1 ? openLoan : latest]);
    }
    if (path.endsWith("/payment")) return Promise.resolve([payment]);
    return Promise.resolve([]);
  });
  const post = vi.fn().mockRejectedValue(
    new ApiError(409, "LOAN_PAYMENT_EXCEEDS_REMAINING", "more than left", "r1", {
      remainingToPayMinor: "120000",
    }),
  );
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    { get, post },
    undefined,
    manager,
  );

  await user.click(await screen.findByRole("button", { name: "Record a payment" }));
  const paying = screen.getByRole("dialog", { name: "Record a loan payment" });
  expect(within(paying).getByText(/remaining to pay/)).toHaveTextContent("Rs 990,000");
  await enterMoney(user, "Amount paid", "500000");
  await user.click(screen.getByRole("button", { name: "Record the payment" }));

  await vi.waitFor(() =>
    expect(within(paying).getByText(/remaining to pay/)).toHaveTextContent("Rs 1,200"),
  );
  await user.click(screen.getByRole("button", { name: "Settle and close instead" }));
  const settling = await screen.findByRole("dialog", { name: "Settle and close" });
  expect(within(settling).getByText(/remaining to pay/)).toHaveTextContent("Rs 1,200");
});

/**
 * GAP-238 review 2: a loan its instalments paid off stays open at Rs 0 —
 * the server never closes one itself. The card says it is paid in full and
 * offers to close it; it never offers another payment, and never words the
 * close as the lender letting anything go.
 */
test("a loan paid off by its instalments reads as paid in full and offers Close the loan", async () => {
  const user = userEvent.setup();
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    { get: getFor([fullyPaidLoan], [payment]) },
    undefined,
    manager,
  );

  expect(await screen.findByText("Paid in full · nothing left to pay")).toBeInTheDocument();
  expect(screen.getByText("Open")).toBeInTheDocument();
  expect(screen.queryByText("Remaining to pay")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Record a payment" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Settle and close" })).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Close the loan" }));
  const sheet = await screen.findByRole("dialog", { name: "Close the loan" });
  expect(within(sheet).queryByRole("checkbox")).not.toBeInTheDocument();
});

test("a loan closed after being paid in full says so — no 'settled', no 'paid to close Rs 0'", async () => {
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    { get: getFor([closedLoan], [payment, paidInFullClosingPayment]) },
    undefined,
    manager,
  );

  expect(
    await screen.findByText("Paid in full and closed on 14 Aug 2026 · nothing left to pay"),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Paid to close/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Settled and closed/)).not.toBeInTheDocument();
  expect(screen.getByText(/Closed, paid in full/)).toBeInTheDocument();
});

test("a failed loan read shows a failure notice — never a zero remaining", async () => {
  const get = vi.fn().mockRejectedValue(new ApiError(500, "INTERNAL_ERROR", "boom", "r1"));
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    { get },
    undefined,
    manager,
  );

  expect(await screen.findByRole("button", { name: /try again|retry/i })).toBeInTheDocument();
  expect(screen.queryByText("Remaining to pay")).not.toBeInTheDocument();
});

test("no loan on the vehicle renders nothing", async () => {
  const get = getFor([]);
  const { container } = renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    { get },
    undefined,
    manager,
  );

  await vi.waitFor(() => expect(get).toHaveBeenCalledWith("/api/vehicle/v1/loan"));
  await vi.waitFor(() => expect(container).toBeEmptyDOMElement());
});

test("payments: newest first, a settlement says waived by the lender, a voided row stays with its reason", async () => {
  const payments: LoanPaymentResponse[] = [
    {
      ...payment,
      id: "55555555-5555-4555-8555-555555555555",
      paidOn: "2026-07-12",
      voidedAt: "2026-07-13T00:00:00Z",
      voidedReason: "Entered twice",
    },
    payment,
    {
      ...payment,
      id: "66666666-6666-4666-8666-666666666666",
      paidOn: "2026-08-14",
      isSettlement: true,
      waivedMinor: "250000",
    },
  ];
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    {
      get: getFor([openLoan], payments),
    },
    undefined,
    manager,
  );

  expect(await screen.findByText("Payments · 3")).toBeInTheDocument();
  expect(screen.getByText(/Settled and closed/)).toBeInTheDocument();
  expect(screen.getByText(/Waived by the lender/)).toHaveTextContent(
    "Waived by the lender Rs 2,500",
  );
  expect(screen.getByText("Voided — Entered twice")).toBeInTheDocument();
  // Two live rows carry Void; the voided one does not.
  expect(screen.getAllByRole("button", { name: "Void" })).toHaveLength(2);
});

test("role gate: a manager (dailyOperations) can record a payment, settle and void", async () => {
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    {
      get: getFor([openLoan], [payment]),
    },
    undefined,
    manager,
  );

  expect(await screen.findByRole("button", { name: "Record a payment" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Settle and close" })).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Void" })).toBeInTheDocument();
});

test("role gate: with no role that holds dailyOperations, the figures show but every write is absent", async () => {
  renderWithProviders(<VehicleLoanSection vehicleId="v1" today={today} />, {
    get: getFor([openLoan], [payment]),
  });

  expect(await screen.findByText("Payments · 1")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Record a payment" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Settle and close" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Void" })).not.toBeInTheDocument();
});

test("Record a payment opens its sheet for this loan; Void opens the void sheet for that row", async () => {
  const user = userEvent.setup();
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    {
      get: getFor([openLoan], [payment]),
    },
    undefined,
    manager,
  );

  await user.click(await screen.findByRole("button", { name: "Record a payment" }));
  const paySheet = await screen.findByRole("dialog", { name: "Record a loan payment" });
  expect(within(paySheet).getByText(/People's Leasing · remaining to pay/)).toBeInTheDocument();
  await user.keyboard("{Escape}");

  await user.click(await screen.findByRole("button", { name: "Void" }));
  expect(await screen.findByRole("dialog", { name: "Void loan payment" })).toBeInTheDocument();
});
