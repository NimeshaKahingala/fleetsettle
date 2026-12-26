import { parse, type BusinessDate } from "@fleetsettle/shared";
import type { AgeingResponse, VehicleMonthResponse } from "@fleetsettle/shared/schemas";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { AgeingReportScreen } from "./AgeingReportScreen.js";
import { VehicleReportTable, toKpiTotals } from "./VehicleMonthReportScreen.js";
import { ReportScreen } from "./ReportScreen.js";
import { layOutAt } from "./testLayout.js";

afterEach(() => vi.restoreAllMocks());

const noop = () => undefined;

test("a report shows one view at a time below the wide width, and both with no toggle from it", () => {
  layOutAt(767);
  const report = (
    <ReportScreen title="T" onBack={noop} chart={<p>the chart</p>} table={<p>the table</p>} />
  );
  const { unmount } = renderWithProviders(report);
  expect(screen.getByText("the chart")).toBeInTheDocument();
  expect(screen.queryByText("the table")).not.toBeInTheDocument();
  expect(screen.getByRole("group", { name: "View" })).toBeInTheDocument();
  unmount();

  layOutAt(768);
  renderWithProviders(report);
  expect(screen.getByText("the chart")).toBeInTheDocument();
  expect(screen.getByText("the table")).toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "View" })).not.toBeInTheDocument();
});

const VEHICLES: VehicleMonthResponse["vehicles"] = [
  {
    vehicleId: "v1",
    registration: "NB-1234",
    earnedMinor: "18000000",
    costsMinor: "4600000",
    profitMinor: "13400000",
    noEntriesYet: false,
    ownerShares: [
      { userId: "u1", displayName: "Kamal", shareBp: 5000, profitShareMinor: "6700000" },
    ],
    lateFacts: [
      {
        id: "late",
        line: "entry",
        label: "Brake repair",
        amountMinor: "850000",
        sign: "cost",
        belongsToPeriodStart: "2026-10-01",
      },
    ],
  },
  {
    vehicleId: "v2",
    registration: "CAB-5678",
    earnedMinor: "0",
    costsMinor: "0",
    profitMinor: "0",
    noEntriesYet: false,
    ownerShares: [],
  },
];

test("the wide vehicle table totals to the same figures as the tiles, without counting a late fact twice", () => {
  layOutAt(1000);
  renderWithProviders(<VehicleReportTable vehicles={VEHICLES} />);
  expect(toKpiTotals(VEHICLES).costsMinor).toBe(parse("4600000"));
  const total = within(screen.getByRole("row", { name: /All vehicles/ }));
  expect(total.getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
    "Rs 180,000",
    "Rs 46,000",
    "Rs 134,000",
  ]);
});

test("GAP-251: a vehicle with no entries yet has a reason in every money column, sorts last, and leaves the total alone", async () => {
  layOutAt(1000);
  const [bus, car] = VEHICLES;
  if (bus === undefined || car === undefined) throw new Error("fixture has two vehicles");
  const unused = { ...car, vehicleId: "v9", registration: "NEW-1", noEntriesYet: true };
  const { unmount } = renderWithProviders(
    <VehicleReportTable vehicles={[unused, { ...car, profitMinor: "-100" }, bus]} />,
  );
  const cells = (name: RegExp) =>
    within(screen.getByRole("row", { name }))
      .getAllByRole("cell")
      .map((cell) => cell.textContent);
  expect(cells(/NEW-1/)).toEqual(["NEW-1", ...Array<string>(3).fill("—no entries yet")]);
  expect(cells(/All vehicles/).slice(0, 2)).toEqual(["Rs 180,000", "Rs 46,000"]);
  for (const _press of ["largest first", "smallest first"]) {
    await userEvent.click(screen.getByRole("button", { name: "Profit" }));
    const rows = screen.getAllByRole("row").map((row) => row.textContent ?? "");
    expect(rows.filter((text) => /^(NEW-1|NB-1234|CAB-5678)/.test(text)).at(-1)).toMatch(/^NEW-1/);
  }
  unmount();

  renderWithProviders(<VehicleReportTable vehicles={[unused]} />);
  expect(cells(/All vehicles/)).toEqual(Array<string>(3).fill("—no entries yet"));
});

test("a late cost shows without a tap, says its own month, and sits under Spent — never under Profit", () => {
  layOutAt(1000);
  renderWithProviders(<VehicleReportTable vehicles={VEHICLES} />);
  const late = screen.getByRole("row", { name: /Brake repair/ });
  expect(late).toHaveTextContent("Belongs to October 2026");
  const [label, spent, profit] = within(late).getAllByRole<HTMLTableCellElement>("cell");
  expect(label?.colSpan).toBe(2);
  expect(spent).toHaveTextContent("Rs 8,500");
  expect(profit).toBeEmptyDOMElement();
  // The note heads the late lines and speaks for them together, once.
  expect(late.previousSibling).toHaveTextContent("The figures above already allow for these");
  expect(screen.getAllByText("The figures above already allow for these")).toHaveLength(1);
  expect(screen.getByText("Nothing earned or spent")).toBeInTheDocument();
});

test("the phone card says the same of its late lines, and nothing where there are none", async () => {
  renderWithProviders(<VehicleReportTable vehicles={VEHICLES} />);
  await userEvent.click(screen.getByRole("button", { name: /CAB-5678/ }));
  expect(screen.queryByText("The figures above already allow for these")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /NB-1234/ }));
  expect(screen.getByText("The figures above already allow for these")).toBeInTheDocument();
});

test("ageing sorts by how late, and keeps one row per age when a party has several", async () => {
  layOutAt(1000);
  const row = (bucket: AgeingResponse[number]["bucket"], outstandingMinor: string) => ({
    partyType: "customer" as const,
    partyId: "c1",
    partyName: "Lanka Tours",
    bucket,
    outstandingMinor,
  });
  const get = vi
    .fn()
    .mockResolvedValue([row("61-90", "300"), row("over-90", "100"), row("current", "200")]);
  const day = "2026-11-30" as BusinessDate;
  const onError = vi.spyOn(console, "error").mockImplementation(noop);
  renderWithProviders(
    <AgeingReportScreen asOfDate={day} today={day} onParamsChange={noop} onBack={noop} />,
    { get },
  );
  await userEvent.click(await screen.findByRole("button", { name: "Age" }));
  const ages = screen
    .getAllByRole("row")
    .slice(1)
    .map((tr) => within(tr).getAllByRole("cell")[2]?.textContent);
  expect(ages).toEqual(["Over 90 days", "61–90 days", "Current"]);
  // Two rows under one key is how a re-ordered list drops or repeats a debt.
  expect(onError).not.toHaveBeenCalled();
});
