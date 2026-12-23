import { asBusinessDate } from "@fleetsettle/shared";
import type { LoanPaymentResponse, VehicleLoanResponse } from "@fleetsettle/shared/schemas";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { openLoan, payment } from "../../test/loanFixtures.js";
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

test("a closed loan shows when it closed and offers no payment actions", async () => {
  renderWithProviders(
    <VehicleLoanSection vehicleId="v1" today={today} />,
    {
      get: getFor([
        { ...openLoan, closedOn: "2026-08-10", remainingToPayMinor: "0", behindByMinor: "0" },
      ]),
    },
    undefined,
    owner,
  );

  expect(await screen.findByText("Closed on 10 Aug 2026")).toBeInTheDocument();
  expect(screen.getByText("Closed")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Record a payment" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Settle and close" })).not.toBeInTheDocument();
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
  expect(container).toBeEmptyDOMElement();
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
