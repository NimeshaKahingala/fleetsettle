import { asBusinessDate } from "@fleetsettle/shared";
import type {
  AccountingPeriodListRow,
  LateFactLine,
  VehicleMonthRow,
} from "@fleetsettle/shared/schemas";
import { expect, test } from "vitest";
import { buildTrend, calendarMonths, lateFromBefore, spanOf, type MonthRead } from "./trend.js";

function period(month: string, status: "open" | "closed" = "closed"): AccountingPeriodListRow {
  return {
    id: `p-${month}`,
    periodStart: `${month}-01`,
    periodEnd: `${month}-28`,
    status,
    closedAt: null,
  };
}

function vehicle(id: string, earned: string, spent: string, over: Partial<VehicleMonthRow> = {}) {
  return {
    vehicleId: id,
    registration: id.toUpperCase(),
    earnedMinor: earned,
    costsMinor: spent,
    profitMinor: (BigInt(earned) - BigInt(spent)).toString(),
    ownerShares: [],
    noEntriesYet: false,
    ...over,
  };
}

const read = (month: string, vehicles: VehicleMonthRow[]): MonthRead => ({
  kind: "ready",
  report: {
    period: { id: `p-${month}`, periodStart: `${month}-01`, periodEnd: `${month}-28` },
    vehicles,
  },
});

test("a span ends with the open month, oldest first, and stops at the business's first month", () => {
  const list = [
    period("2027-01"),
    period("2026-12", "open"),
    ...["2026-11", "2026-10"].map((m) => period(m)),
  ];
  const span = spanOf(list, 6);
  expect(span?.months.map((p) => p.id)).toEqual(["p-2026-10", "p-2026-11", "p-2026-12"]);
  expect(span).toMatchObject({ from: "2026-10-01", to: "2026-12-28", recorded: 3 });
  expect(spanOf([], 6)).toBeUndefined();
  expect(spanOf([period("2026-11"), period("2026-10")], 6)?.to).toBe("2026-11-28");
});

test("not read, not in the fleet, no entries, and a real zero are four different things", () => {
  const months = ["2026-09", "2026-10", "2026-11", "2026-12"].map((m) => period(m));
  const trend = buildTrend(months, [
    read("2026-09", [vehicle("bus", "500", "100")]),
    { kind: "error", error: new Error("x"), retry: () => undefined },
    read("2026-11", [vehicle("bus", "300", "400"), vehicle("car", "0", "0")]),
    read("2026-12", [
      vehicle("bus", "0", "0"),
      vehicle("car", "70", "0"),
      vehicle("new", "0", "0", { noEntriesYet: true }),
    ]),
  ]);
  expect(trend.vehicles.map((v) => v.registration)).toEqual(["BUS", "CAR", "NEW"]);
  const of = (id: string) => trend.months.map((m) => m.figures?.vehicles.get(id));
  expect(of("bus")).toEqual([{ value: 400n }, undefined, { value: -100n }, { value: 0n }]);
  expect(of("car")).toEqual([
    { missing: "not in the fleet yet" },
    undefined,
    { value: 0n },
    { value: 70n },
  ]);
  expect(of("new")[3]).toEqual({ missing: "no entries yet" });
  expect(trend.months.map((m) => m.figures?.profit)).toEqual([
    { value: 400n },
    undefined,
    { value: -100n },
    { value: 70n },
  ]);
});

test("a month with no figure at all has no total, and says which of the two reasons it is", () => {
  const nothing = vehicle("bus", "0", "0", { noEntriesYet: true });
  for (const [vehicles, missing] of [
    [[], "no vehicles"],
    [[nothing], "no entries yet"],
  ] as const) {
    const trend = buildTrend([period("2026-12", "open")], [read("2026-12", [...vehicles])]);
    expect(trend.months[0]?.figures?.earned).toEqual({ missing });
  }
});

test("only late entries from before the span that come to something move the months", () => {
  const line = (amountMinor: string, over: Partial<LateFactLine> = {}): LateFactLine => ({
    id: "l",
    line: "entry",
    label: "Mileage excess",
    amountMinor,
    sign: "earned",
    belongsToPeriodStart: "2026-05-01",
    ...over,
  });
  const moved = (...byVehicle: LateFactLine[][]) =>
    lateFromBefore(
      buildTrend(
        [period("2026-12")],
        [
          read(
            "2026-12",
            byVehicle.map((lateFacts, i) => vehicle(`v${i.toString()}`, "0", "0", { lateFacts })),
          ),
        ],
      ),
      "2026-07-01",
    );
  expect(moved([line("34000")])).toBe(true);
  expect(moved([line("34000", { belongsToPeriodStart: "2026-07-01" })])).toBe(false);
  // Waived in full: listed twice, and it moved nothing.
  expect(moved([line("34000"), line("-34000", { line: "waiver" })])).toBe(false);
  // Equal amounts that do move something: earned and spent, and two vehicles.
  expect(moved([line("34000"), line("34000", { sign: "cost" })])).toBe(true);
  expect(moved([line("34000")], [line("-34000")])).toBe(true);
});

test("calendar months run across a year's end, and a mid-month span names both ends", () => {
  expect(calendarMonths(asBusinessDate("2026-11-15"), asBusinessDate("2027-02-14"))).toEqual([
    "2026-11",
    "2026-12",
    "2027-01",
    "2027-02",
  ]);
});
