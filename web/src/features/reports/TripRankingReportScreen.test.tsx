import type { RankedTripsResponse } from "@fleetsettle/shared/schemas";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { layOutAt } from "./testLayout.js";
import { TripRankingReportScreen, toChartData } from "./TripRankingReportScreen.js";

afterEach(() => vi.restoreAllMocks());

const rows: RankedTripsResponse = [
  {
    id: "t1",
    vehicleId: "v1",
    registration: "NB-1234",
    agreedAmountMinor: "3000000",
    costsMinor: "1000000",
    driverFeeMinor: "500000",
    profitMinor: "1500000",
    distanceKm: 120,
    profitPerKmMinor: "12500",
  },
  {
    id: "t2",
    vehicleId: "v1",
    registration: "NB-1234",
    agreedAmountMinor: "500000",
    costsMinor: "900000",
    driverFeeMinor: "200000",
    profitMinor: "-600000",
    distanceKm: null,
    profitPerKmMinor: null,
  },
];

describe("toChartData (trip ranking)", () => {
  test("keeps the server's own order and renders a loss-making trip's real negative profit", () => {
    expect(toChartData(rows)).toEqual([
      { id: "t1", label: "NB-1234", value: 1500000, formattedValue: "Rs 15,000" },
      { id: "t2", label: "NB-1234", value: -600000, formattedValue: "Rs −6,000" },
    ]);
  });
});

test("the table view shows NotAvailable for a trip with no closing odometer, not a fabricated ratio", async () => {
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue(rows);
  renderWithProviders(<TripRankingReportScreen onBack={() => {}} />, { get });

  await user.click(await screen.findByRole("button", { name: "Table" }));

  expect(screen.getByText("Rs 125")).toBeInTheDocument();
  expect(screen.getByLabelText("Not available: no closing odometer")).toBeInTheDocument();
});

/** The first row is the trip the API's own test for this report closes: Rs 180 over 350 km, sent as "51". */
const perKmRows: RankedTripsResponse = [
  { profitMinor: "18000", distanceKm: 350, profitPerKmMinor: "51" },
  // Text order would put "9" above "51" and "4501".
  { profitMinor: "18002", distanceKm: 4, profitPerKmMinor: "4501" },
  { profitMinor: "3600", distanceKm: 400, profitPerKmMinor: "9" },
  { profitMinor: "2000", distanceKm: null, profitPerKmMinor: null },
  { profitMinor: "-18002", distanceKm: 4, profitPerKmMinor: "-4501" },
].map((row, index) => ({
  id: `k${String(index)}`,
  vehicleId: `v${String(index)}`,
  registration: `K-${String(index)}`,
  agreedAmountMinor: "20000",
  costsMinor: "0",
  driverFeeMinor: "2000",
  ...row,
}));

test("GAP-249: profit per km reads in rupees, and sorts by amount with not-available last both ways", async () => {
  layOutAt(900);
  const user = userEvent.setup();
  const get = vi.fn().mockResolvedValue(perKmRows);
  renderWithProviders(<TripRankingReportScreen onBack={() => {}} />, { get });

  const header = await screen.findByRole("button", { name: "Profit / km" });
  const lastCells = () =>
    screen
      .getAllByRole("row")
      .slice(1)
      .map((row) => within(row).getAllByRole("cell").at(-1)?.textContent);

  expect(lastCells()[0]).toBe("Rs 45.01");
  await user.click(header);
  const unavailable = screen
    .getByLabelText("Not available: no closing odometer")
    .closest("td")?.textContent;
  expect(lastCells()).toEqual(["Rs 45.01", "Rs 0.51", "Rs 0.09", "Rs −45.01", unavailable]);
  await user.click(header);
  expect(lastCells()).toEqual(["Rs −45.01", "Rs 0.09", "Rs 0.51", "Rs 45.01", unavailable]);
});

test("no closed trips yet reads as a real message, not an empty chart", async () => {
  const get = vi.fn().mockResolvedValue([] satisfies RankedTripsResponse);
  renderWithProviders(<TripRankingReportScreen onBack={() => {}} />, { get });

  expect(await screen.findByText("No closed trips yet.")).toBeInTheDocument();
});

test("GAP-101: a failed read shows a failure notice, never a false 'No closed trips yet.'", async () => {
  const get = vi.fn().mockRejectedValue(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"));
  renderWithProviders(<TripRankingReportScreen onBack={() => {}} />, { get });

  expect(
    await screen.findByText("Something went wrong loading which trips made money."),
  ).toBeInTheDocument();
  expect(screen.queryByText("No closed trips yet.")).not.toBeInTheDocument();
});
