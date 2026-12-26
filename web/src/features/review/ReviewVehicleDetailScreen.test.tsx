import type { AccountingPeriodListRow, VehicleMonthResponse } from "@fleetsettle/shared/schemas";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { ReviewVehicleDetailScreen } from "./ReviewVehicleDetailScreen.js";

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
      ownerShares: [],
    },
  ],
};

test("renders this vehicle's figures for the given period", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    return Promise.resolve(report);
  });
  renderWithProviders(
    <ReviewVehicleDetailScreen
      vehicleId="v1"
      periodId="p-jul"
      onPeriodChange={() => {}}
      onBack={() => {}}
    />,
    { get },
  );

  expect(await screen.findByText("NB-1234")).toBeInTheDocument();
  expect(screen.getByText("Rs 134,000")).toBeInTheDocument();
});

test("GAP-101: a failed report read shows a failure notice, never the false 'No figures for this vehicle in this period.' the old isPending-only guard produced", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
  });
  renderWithProviders(
    <ReviewVehicleDetailScreen
      vehicleId="v1"
      periodId="p-jul"
      onPeriodChange={() => {}}
      onBack={() => {}}
    />,
    { get },
  );

  expect(
    await screen.findByText("Something went wrong loading this vehicle's figures."),
  ).toBeInTheDocument();
  expect(screen.queryByText("No figures for this vehicle in this period.")).not.toBeInTheDocument();
});

test("a genuinely empty result (read succeeded, no figures) still shows the honest empty message", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    return Promise.resolve({ ...report, vehicles: [] } satisfies VehicleMonthResponse);
  });
  renderWithProviders(
    <ReviewVehicleDetailScreen
      vehicleId="v1"
      periodId="p-jul"
      onPeriodChange={() => {}}
      onBack={() => {}}
    />,
    { get },
  );

  expect(
    await screen.findByText("No figures for this vehicle in this period."),
  ).toBeInTheDocument();
});

test.each([
  ["with a late entry, says the figures allow for it", true],
  ["with none, says nothing about late entries", false],
])("F-8.1: %s", async (_name, late) => {
  const lateFacts = [
    {
      id: "f1",
      line: "entry",
      label: "Mileage excess",
      amountMinor: "40000",
      sign: "earned" as const,
      belongsToPeriodStart: "2026-06-01",
    },
  ];
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    return Promise.resolve({
      ...report,
      vehicles: report.vehicles.map((v) => ({ ...v, lateFacts: late ? lateFacts : [] })),
    });
  });
  renderWithProviders(
    <ReviewVehicleDetailScreen
      vehicleId="v1"
      periodId="p-jul"
      onPeriodChange={() => {}}
      onBack={() => {}}
    />,
    { get },
  );

  expect(await screen.findByText("NB-1234")).toBeInTheDocument();
  const shown = late ? 1 : 0;
  expect(screen.queryAllByText("The figures above already allow for these")).toHaveLength(shown);
  expect(screen.queryAllByText("Belongs to June 2026")).toHaveLength(shown);
});

const monthOf = (path: string) => new URL(path, "http://test").searchParams.get("periodId");

const august: AccountingPeriodListRow = {
  id: "p-aug",
  periodStart: "2026-08-01",
  periodEnd: "2026-08-31",
  status: "open",
  closedAt: null,
};
const july: AccountingPeriodListRow = {
  id: "p-jul",
  periodStart: "2026-07-01",
  periodEnd: "2026-07-31",
  status: "closed",
  closedAt: "2026-08-02T04:00:00Z",
};

/** Figures for July and August; any other month is one the server does not know. */
function answering(list: () => Promise<AccountingPeriodListRow[]>) {
  return vi.fn((path: string) => {
    if (path === "/api/accounting-period") return list();
    const month = [july, august].find((p) => p.id === monthOf(path));
    if (month === undefined) {
      return Promise.reject(new ApiError(404, "NOT_FOUND", "No such accounting period", "r"));
    }
    return Promise.resolve({ ...report, period: month });
  });
}

test("GAP-256: with no period it waits for the list, then shows the open month", async () => {
  let resolveList: (list: AccountingPeriodListRow[]) => void = () => undefined;
  const list = new Promise<AccountingPeriodListRow[]>((resolve) => {
    resolveList = resolve;
  });
  const get = answering(() => list);
  renderWithProviders(
    <ReviewVehicleDetailScreen vehicleId="v1" onPeriodChange={() => {}} onBack={() => {}} />,
    {
      get: get as never,
    },
  );

  expect(await screen.findByText("Loading…")).toBeInTheDocument();
  expect(get.mock.calls).toEqual([["/api/accounting-period"]]);

  // The open month is not first: "open" decides, not the order.
  resolveList([july, august]);
  expect(await screen.findByText("NB-1234")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /2026-08-01 – 2026-08-31/ })).toBeInTheDocument();
});

test("GAP-256: with no period and a failed list, it says so rather than loading for ever", async () => {
  const get = answering(() => Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "r")));
  renderWithProviders(
    <ReviewVehicleDetailScreen vehicleId="v1" onPeriodChange={() => {}} onBack={() => {}} />,
    {
      get: get as never,
    },
  );
  expect(
    await screen.findByText("Something went wrong loading the accounting periods."),
  ).toBeInTheDocument();
});

test("GAP-256: a business with no months yet says so rather than loading for ever", async () => {
  const get = answering(() => Promise.resolve([]));
  renderWithProviders(
    <ReviewVehicleDetailScreen vehicleId="v1" onPeriodChange={() => {}} onBack={() => {}} />,
    {
      get: get as never,
    },
  );
  expect(await screen.findByText("There is no month to show yet.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /▾/ })).not.toBeInTheDocument();
});

test("GAP-256: an unknown month says so, and another can be chosen", async () => {
  const get = answering(() => Promise.resolve([july, august]));
  const onPeriodChange = vi.fn();
  renderWithProviders(
    <ReviewVehicleDetailScreen
      vehicleId="v1"
      periodId="p-gone"
      onPeriodChange={onPeriodChange}
      onBack={() => {}}
    />,
    { get: get as never },
  );
  expect(await screen.findByText("That month isn't here any more.")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /Choose a month/ }));
  await userEvent.click(await screen.findByRole("button", { name: /2026-07-01/ }));
  expect(onPeriodChange).toHaveBeenCalledExactlyOnceWith("p-jul");
});
