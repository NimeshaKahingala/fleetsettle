import { asBusinessDate } from "@fleetsettle/shared";
import { describe, expect, it } from "vitest";
import { rentalDays } from "./lease-days-plan.js";

const d = asBusinessDate;
const lease = (startDate: string, endDate: string | null) => ({
  id: "l1",
  businessId: "b1",
  vehicleId: "v1",
  startDate,
  endDate,
});
const dates = (startDate: string, endDate: string | null) =>
  rentalDays(lease(startDate, endDate), d("2026-03-10"), d("2026-03-13")).map(
    (r) => r.businessDate,
  );

describe("the days a rental reserves", () => {
  it.each([
    ["running, no end date", "2026-01-01", null, ["10", "11", "12", "13"]],
    ["starts inside the window", "2026-03-12", null, ["12", "13"]],
    ["ends inside the window, last day included", "2026-01-01", "2026-03-11", ["10", "11"]],
    ["one day", "2026-03-11", "2026-03-11", ["11"]],
    ["over before the window", "2026-01-01", "2026-03-09", []],
    ["starts after the window", "2026-03-14", null, []],
  ])("%s", (_name, start, end, want) => {
    expect(dates(start, end)).toEqual(want.map((day) => `2026-03-${day}`));
  });
});
