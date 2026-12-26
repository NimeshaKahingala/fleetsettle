import type {
  AccountingPeriodListRow,
  MeResponse,
  VehicleMonthResponse,
} from "@fleetsettle/shared/schemas";
import { screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { ReviewVehiclesScreen } from "./ReviewVehiclesScreen.js";

const me: MeResponse = { userId: "u1", businessId: "b1", role: "owner" };

const periods: AccountingPeriodListRow[] = [
  {
    id: "p-jul",
    periodStart: "2026-07-01",
    periodEnd: "2026-07-31",
    status: "open",
    closedAt: null,
  },
];

const report: VehicleMonthResponse = {
  period: { id: "p-jul", periodStart: "2026-07-01", periodEnd: "2026-07-31" },
  vehicles: [
    {
      vehicleId: "v1",
      registration: "NB-1234",
      earnedMinor: "18000000",
      costsMinor: "4600000",
      profitMinor: "13400000",
      noEntriesYet: false,
      ownerShares: [
        { userId: "u1", displayName: "Me", shareBp: 10000, profitShareMinor: "13400000" },
      ],
    },
  ],
};

test("lists every vehicle for the current open period", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    return Promise.resolve(report);
  });
  renderWithProviders(<ReviewVehiclesScreen onSelectVehicle={() => {}} />, { get }, undefined, me);

  expect(await screen.findByText("NB-1234")).toBeInTheDocument();
});

test("GAP-251: a vehicle with no entries yet is listed with the reason, never at Rs 0", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    return Promise.resolve({
      ...report,
      vehicles: report.vehicles.map((v) => ({ ...v, noEntriesYet: true })),
    });
  });
  renderWithProviders(<ReviewVehiclesScreen onSelectVehicle={() => {}} />, { get }, undefined, me);
  const card = await screen.findByRole("button", { name: /NB-1234/ });
  expect(within(card).getByLabelText("Not available: no entries yet")).toBeInTheDocument();
  expect(card).not.toHaveTextContent(/Rs|Earned|My share/);
});

test("GAP-101: a failed period-list read shows a failure notice — without it the vehicle-month read can never resolve", async () => {
  const get = vi.fn().mockRejectedValue(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
  renderWithProviders(<ReviewVehiclesScreen onSelectVehicle={() => {}} />, { get }, undefined, me);

  expect(
    await screen.findByText("Something went wrong loading the accounting periods."),
  ).toBeInTheDocument();
});

test("GAP-101: a failed vehicle-month read (periods themselves fine) shows its own failure notice", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
  });
  renderWithProviders(<ReviewVehiclesScreen onSelectVehicle={() => {}} />, { get }, undefined, me);

  expect(
    await screen.findByText("Something went wrong loading this month's vehicles."),
  ).toBeInTheDocument();
});

test("F-8.1: a late entry inside the month's totals keeps its 'Belongs to' label", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    return Promise.resolve({
      ...report,
      vehicles: report.vehicles.map((v) => ({
        ...v,
        lateFacts: [
          {
            id: "f1",
            line: "entry",
            label: "Repairs",
            amountMinor: "450000",
            sign: "cost",
            belongsToPeriodStart: "2026-06-01",
          },
        ],
      })),
    });
  });
  renderWithProviders(<ReviewVehiclesScreen onSelectVehicle={() => {}} />, { get }, undefined, me);

  expect(await screen.findByText("Belongs to June 2026")).toBeInTheDocument();
  expect(screen.getByText("Rs 4,500")).toBeInTheDocument();
  expect(screen.getByText("The figures above already allow for these")).toBeInTheDocument();
});
