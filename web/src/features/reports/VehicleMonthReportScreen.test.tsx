import type { AccountingPeriodListRow, VehicleMonthResponse } from "@fleetsettle/shared/schemas";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import {
  VehicleMonthReportScreen,
  VehicleKpiTiles,
  VehicleReportChart,
  VehicleReportTable,
  VehicleRow,
  toChartData,
  toKpiTotals,
} from "./VehicleMonthReportScreen.js";

const bareVehicles: VehicleMonthResponse["vehicles"] = [
  {
    vehicleId: "v1",
    registration: "NB-1234",
    earnedMinor: "18000000",
    costsMinor: "4600000",
    profitMinor: "13400000",
    noEntriesYet: false,
    ownerShares: [],
  },
  {
    vehicleId: "v2",
    registration: "CAR-5678",
    earnedMinor: "500000",
    costsMinor: "800000",
    profitMinor: "-300000",
    noEntriesYet: false,
    ownerShares: [],
  },
];

describe("toKpiTotals", () => {
  test("sums earned/costs/profit across vehicles, including a negative one", () => {
    const totals = toKpiTotals(bareVehicles);
    expect(totals.earnedMinor).toBe(18500000n);
    expect(totals.costsMinor).toBe(5400000n);
    expect(totals.profitMinor).toBe(13100000n);
  });

  test("an empty vehicle list totals to zero, not undefined", () => {
    const totals = toKpiTotals([]);
    expect(totals.earnedMinor).toBe(0n);
    expect(totals.costsMinor).toBe(0n);
    expect(totals.profitMinor).toBe(0n);
  });
});

describe("VehicleRow — GAP-162: a zero line must track earned/costs, not profit", () => {
  test("equal earned and costs (real activity, zero profit) does not say nothing was earned or spent", () => {
    render(
      <VehicleRow
        vehicle={{
          vehicleId: "v1",
          registration: "NB-1234",
          earnedMinor: "100000",
          costsMinor: "100000",
          profitMinor: "0",
          noEntriesYet: false,
          ownerShares: [],
        }}
      />,
    );
    expect(screen.queryByText("Nothing earned or spent")).not.toBeInTheDocument();
  });

  test("GAP-251: both genuinely zero is a figure, Rs 0, and says nothing was earned or spent", () => {
    render(
      <VehicleRow
        vehicle={{
          vehicleId: "v1",
          registration: "NB-1234",
          earnedMinor: "0",
          costsMinor: "0",
          profitMinor: "0",
          noEntriesYet: false,
          ownerShares: [],
        }}
      />,
    );
    expect(screen.getByText("Rs 0")).toBeInTheDocument();
    expect(screen.getByText("Nothing earned or spent")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Not available/)).not.toBeInTheDocument();
  });
});

describe("VehicleRow — GAP-188/F-8.1: a late fact is its own line, never silent", () => {
  test("a late fact renders its label, amount and 'Belongs to' badge when the row is expanded", async () => {
    const user = userEvent.setup();
    render(
      <VehicleRow
        vehicle={{
          vehicleId: "v1",
          registration: "NB-1234",
          earnedMinor: "105000",
          costsMinor: "0",
          profitMinor: "105000",
          noEntriesYet: false,
          ownerShares: [],
          lateFacts: [
            {
              id: "f1",
              line: "entry",
              label: "Rent",
              amountMinor: "5000",
              sign: "earned",
              belongsToPeriodStart: "2026-06-01",
            },
          ],
        }}
      />,
    );

    expect(screen.queryByText("Belongs to June 2026")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /NB-1234/ }));

    expect(screen.getByText("Earned · Rent")).toBeInTheDocument();
    expect(screen.getByText("Rs 50")).toBeInTheDocument();
    expect(screen.getByText("Belongs to June 2026")).toBeInTheDocument();
  });

  test("Gitar review of this PR — an earned late fact and a cost late fact carry different border markers, so direction is never inferred from the label alone", async () => {
    const user = userEvent.setup();
    render(
      <VehicleRow
        vehicle={{
          vehicleId: "v1",
          registration: "NB-1234",
          earnedMinor: "5000",
          costsMinor: "3000",
          profitMinor: "2000",
          noEntriesYet: false,
          ownerShares: [],
          lateFacts: [
            {
              id: "f1",
              line: "entry",
              label: "Rent",
              amountMinor: "5000",
              sign: "earned",
              belongsToPeriodStart: "2026-06-01",
            },
            {
              id: "f2",
              line: "entry",
              label: "Repairs",
              amountMinor: "3000",
              sign: "cost",
              belongsToPeriodStart: "2026-06-01",
            },
          ],
        }}
      />,
    );

    await user.click(screen.getByRole("button", { name: /NB-1234/ }));

    expect(screen.getByText("Earned · Rent").closest("div.border-l-\\[3px\\]")).toHaveClass(
      "border-brand",
    );
    expect(screen.getByText("Spent · Repairs").closest("div.border-l-\\[3px\\]")).toHaveClass(
      "border-direction-payable",
    );
  });

  test("GAP-250 — a charge waived in full shows both facts, the waiver as a minus, and does not say nothing was earned", async () => {
    const onError = vi.spyOn(console, "error");
    const user = userEvent.setup();
    const late = { id: "f1", sign: "earned" as const, belongsToPeriodStart: "2026-06-01" };
    render(
      <VehicleRow
        vehicle={{
          vehicleId: "v1",
          registration: "NB-1234",
          earnedMinor: "0",
          costsMinor: "0",
          profitMinor: "0",
          noEntriesYet: false,
          ownerShares: [],
          lateFacts: [
            { ...late, line: "entry", label: "Mileage excess", amountMinor: "34000" },
            { ...late, line: "waiver", label: "Waiver · Mileage excess", amountMinor: "-34000" },
          ],
        }}
      />,
    );
    expect(screen.queryByText("Nothing earned or spent")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /NB-1234/ }));

    expect(screen.getByText("Rs 340")).toBeInTheDocument();
    expect(screen.getByText("Earned · Waiver · Mileage excess")).toBeInTheDocument();
    expect(screen.getByText("Rs −340")).toBeInTheDocument();
    // The two lines share an id: a repeated key is how React drops one.
    expect(onError).not.toHaveBeenCalled();
    onError.mockRestore();
  });

  test("no lateFacts at all (the year report's own row shape) renders nothing extra", async () => {
    const user = userEvent.setup();
    render(
      <VehicleRow
        vehicle={{
          vehicleId: "v1",
          registration: "NB-1234",
          earnedMinor: "100000",
          costsMinor: "0",
          profitMinor: "100000",
          noEntriesYet: false,
          ownerShares: [],
        }}
      />,
    );
    await user.click(screen.getByRole("button", { name: /NB-1234/ }));
    expect(screen.queryByText(/Belongs to/)).not.toBeInTheDocument();
  });
});

describe("toChartData (vehicle-month)", () => {
  test("one bar per vehicle, labelled by registration, a loss renders as a real negative value", () => {
    const data = toChartData(bareVehicles);
    expect(data).toEqual([
      { id: "v1", label: "NB-1234", value: 13400000, formattedValue: "Rs 134,000" },
      { id: "v2", label: "CAR-5678", value: -300000, formattedValue: "Rs −3,000" },
    ]);
  });
});

describe("GAP-251 — a vehicle with no entries yet is not one that earned nothing", () => {
  const [bus] = bareVehicles;
  if (bus === undefined) throw new Error("fixture has a vehicle");
  const unused = {
    ...bus,
    vehicleId: "v9",
    registration: "NEW-1",
    earnedMinor: "0",
    costsMinor: "0",
    profitMinor: "0",
    noEntriesYet: true,
  };

  test("its card gives the reason and no amount, and has nothing to open", () => {
    render(<VehicleRow vehicle={unused} />);
    expect(screen.getByLabelText("Not available: no entries yet")).toBeInTheDocument();
    expect(screen.queryByText(/Rs|Nothing earned/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("the chart draws no bar for it, and on a phone names it below", () => {
    expect(toChartData([bus, unused]).map((d) => d.id)).toEqual(["v1"]);
    render(<VehicleReportChart vehicles={[unused]} wide={false} />);
    expect(screen.getByText("NEW-1")).toBeInTheDocument();
    expect(screen.getByLabelText("Not available: no entries yet")).toBeInTheDocument();
  });

  test("the tiles total the others, and are not available when there are no others", () => {
    const { unmount } = render(<VehicleKpiTiles vehicles={[bus, unused]} />);
    expect(screen.getByText("Rs 134,000")).toBeInTheDocument();
    unmount();
    render(<VehicleKpiTiles vehicles={[unused]} />);
    expect(screen.getAllByLabelText("Not available: no entries yet")).toHaveLength(3);
    expect(screen.queryByText(/Rs/)).not.toBeInTheDocument();
  });

  test("with no vehicle listed, the tiles do not claim there are no entries", () => {
    render(<VehicleKpiTiles vehicles={[]} />);
    expect(screen.getAllByLabelText("Not available: no vehicles")).toHaveLength(3);
    expect(screen.queryByText(/Rs|no entries/)).not.toBeInTheDocument();
  });

  test("a month before any vehicle says so, in both views", () => {
    render(
      <>
        <VehicleReportChart vehicles={[]} wide={false} />
        <VehicleReportTable vehicles={[]} />
      </>,
    );
    expect(screen.getAllByText("No vehicles to show for these dates")).toHaveLength(2);
  });
});

const periods: AccountingPeriodListRow[] = [
  {
    id: "p-jul",
    periodStart: "2026-07-01",
    periodEnd: "2026-07-31",
    status: "open",
    closedAt: null,
  },
  {
    id: "p-jun",
    periodStart: "2026-06-01",
    periodEnd: "2026-06-30",
    status: "closed",
    closedAt: "2026-07-01",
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
        { userId: "u1", displayName: "Nimesha", shareBp: 6000, profitShareMinor: "8040000" },
        { userId: "u2", displayName: "Tanuja", shareBp: 4000, profitShareMinor: "5360000" },
      ],
    },
  ],
};

/** G-1's own golden figure (TRACKER.md's 134,000) — the per-vehicle card must reproduce it. */
test("the per-vehicle card reads the G-1 golden figure, and expanding it shows each owner's share", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    return Promise.resolve(report);
  });
  renderWithProviders(<VehicleMonthReportScreen onPeriodChange={() => {}} onBack={() => {}} />, {
    get,
  });

  await user.click(await screen.findByRole("button", { name: "Table" }));
  expect(await screen.findByText("Rs 134,000")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: /NB-1234/ }));
  expect(await screen.findByText("Nimesha")).toBeInTheDocument();
  expect(screen.getByText("60%")).toBeInTheDocument();
  expect(screen.getByText("Rs 80,400")).toBeInTheDocument();
});

test("defaults to the open period when none is given", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    return Promise.resolve(report);
  });
  renderWithProviders(<VehicleMonthReportScreen onPeriodChange={() => {}} onBack={() => {}} />, {
    get,
  });

  expect(await screen.findByText("1 Jul 2026 – 31 Jul 2026")).toBeInTheDocument();
});

test("GAP-101: a failed period-list read shows a failure notice — without it resolvedPeriodId can never resolve", async () => {
  const get = vi.fn().mockRejectedValue(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
  renderWithProviders(<VehicleMonthReportScreen onPeriodChange={() => {}} onBack={() => {}} />, {
    get,
  });

  expect(
    await screen.findByText("Something went wrong loading the accounting periods."),
  ).toBeInTheDocument();
});

test("GAP-101: a failed vehicle-month read (period list itself fine) shows its own failure notice", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
  });
  renderWithProviders(<VehicleMonthReportScreen onPeriodChange={() => {}} onBack={() => {}} />, {
    get,
  });

  expect(
    await screen.findByText("Something went wrong loading how this month went."),
  ).toBeInTheDocument();
});
