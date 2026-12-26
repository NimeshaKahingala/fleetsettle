import { parse } from "@fleetsettle/shared";
import type { VehicleMonthResponse, VehicleMonthRow } from "@fleetsettle/shared/schemas";
import { describe, expect, test } from "vitest";
import {
  axisForMeasures,
  axisOver,
  barGeometry,
  changeBetween,
  compareTotals,
  compareVehicles,
  computeMyShare,
  scaleOver,
} from "./compareMonths.js";

describe("computeMyShare", () => {
  test("sums this user's own share across every vehicle", () => {
    const vehicles: VehicleMonthResponse["vehicles"] = [
      {
        vehicleId: "v1",
        registration: "NB-1234",
        earnedMinor: "0",
        costsMinor: "0",
        profitMinor: "13400000",
        noEntriesYet: false,
        ownerShares: [
          { userId: "u1", displayName: "Me", shareBp: 6000, profitShareMinor: "8040000" },
          { userId: "u2", displayName: "Partner", shareBp: 4000, profitShareMinor: "5360000" },
        ],
      },
      {
        vehicleId: "v2",
        registration: "CAR-5678",
        earnedMinor: "0",
        costsMinor: "0",
        profitMinor: "1000000",
        noEntriesYet: false,
        ownerShares: [
          { userId: "u1", displayName: "Me", shareBp: 10000, profitShareMinor: "1000000" },
        ],
      },
    ];

    expect(computeMyShare(vehicles, "u1")).toBe(9040000n);
  });

  test("a vehicle this user holds no share of contributes nothing, not an error", () => {
    const vehicles: VehicleMonthResponse["vehicles"] = [
      {
        vehicleId: "v1",
        registration: "NB-1234",
        earnedMinor: "0",
        costsMinor: "0",
        profitMinor: "1000000",
        noEntriesYet: false,
        ownerShares: [
          { userId: "u2", displayName: "Partner", shareBp: 10000, profitShareMinor: "1000000" },
        ],
      },
    ];
    expect(computeMyShare(vehicles, "u1")).toBe(0n);
  });
});

describe("changeBetween", () => {
  const change = (current: string, previous: string) =>
    changeBetween(parse(current), parse(previous));

  test("a rise and a fall, whole percent", () => {
    expect(change("11000", "10000")).toEqual({ direction: "up", amount: 1000n, percent: "10%" });
    expect(change("9000", "10000")).toEqual({ direction: "down", amount: 1000n, percent: "10%" });
  });

  test("rounds half-up", () => {
    expect(change("1005", "1000").percent).toBe("1%");
    expect(change("1014", "1000").percent).toBe("1%");
    expect(change("1015", "1000").percent).toBe("2%");
  });

  test("a move too small to round to 1% never reads as 0%", () => {
    expect(change("10001", "10000").percent).toBe("under 1%");
    expect(change("10000", "10000")).toEqual({ direction: "same", amount: 0n, percent: "0%" });
  });

  test("against zero there is an amount but no percentage", () => {
    expect(change("5000", "0")).toEqual({ direction: "up", amount: 5000n, percent: null });
  });

  test("a loss turning into a profit is a rise", () => {
    expect(change("5000", "-10000")).toEqual({ direction: "up", amount: 15000n, percent: "150%" });
  });

  test("figures past what a number can hold stay exact", () => {
    expect(change("90071992547409931", "90071992547409930").amount).toBe(1n);
  });
});

function row(vehicleId: string, profit: string, owners = ["u1"]): VehicleMonthRow {
  return {
    vehicleId,
    registration: vehicleId.toUpperCase(),
    earnedMinor: profit,
    costsMinor: "0",
    profitMinor: profit,
    noEntriesYet: false,
    ownerShares: owners.map((userId) => ({
      userId,
      displayName: null,
      shareBp: 10000,
      profitShareMinor: profit,
    })),
  };
}

describe("compareVehicles", () => {
  test("defensive: a vehicle only last month reported (a manager whose vehicles changed) keeps its entry, this month not available", () => {
    const result = compareVehicles([row("v1", "100")], { vehicles: [row("v2", "50")] }, "u1");
    expect(result.map((c) => c.vehicleId)).toEqual(["v1", "v2"]);
    expect(result[1]?.measures[0]).toMatchObject({
      current: { missing: "not in that month's report" },
      previous: { value: 50n },
    });
  });

  test("GAP-251: an owner's vehicle missing from last month was not in the fleet; it has no zero to change from", () => {
    const [joined] = compareVehicles([row("v1", "100")], { vehicles: [] }, "u1");
    expect(joined?.measures).toHaveLength(4);
    for (const m of joined?.measures ?? []) {
      expect(m.previous).toEqual({ missing: "not in the fleet yet" });
    }
  });

  test("GAP-251: for a manager it may only not have been shared, so the reason claims no more than that", () => {
    const [added] = compareVehicles([row("v1", "100")], { vehicles: [] }, "u1", false);
    expect(added?.measures[0]?.previous).toEqual({ missing: "not in that month's report" });
  });

  test("a share not held is not a share of zero", () => {
    const [only] = compareVehicles(
      [row("v1", "100")],
      { vehicles: [row("v1", "100", ["u2"])] },
      "u1",
    );
    expect(only?.measures.find((m) => m.key === "share")).toMatchObject({
      current: { value: 100n },
      previous: { missing: "no share held" },
    });
  });

  test("last month not read yet leaves its figures out rather than calling them not available", () => {
    const [only] = compareVehicles([row("v1", "100")], undefined, "u1");
    expect(only?.measures.every((m) => m.previous === undefined)).toBe(true);
  });
});

test("compareTotals adds up each month, and refuses a manager whose vehicles differ", () => {
  const current = [row("v1", "100"), row("v2", "50")];
  expect(
    compareTotals(current, { vehicles: [row("v2", "10"), row("v1", "20")] }, "u1")[2],
  ).toMatchObject({ current: { value: 150n }, previous: { value: 30n } });
  const fewer = { vehicles: [row("v1", "20")] };
  expect(compareTotals(current, fewer, "u1", false)[2]?.previous).toEqual({
    missing: "different vehicles that month",
  });
  // An owner's total is the whole business's, whenever each vehicle joined it.
  expect(compareTotals(current, fewer, "u1")[2]).toMatchObject({
    current: { value: 150n },
    previous: { value: 20n },
  });
});

test("GAP-251: a vehicle with no entries yet adds nothing to a total and is not a total by itself", () => {
  const unused = { ...row("v9", "0"), noEntriesYet: true };
  const noOne = { vehicles: [] };
  expect(compareTotals([row("v1", "100", ["u2"]), unused], noOne, "u1")).toMatchObject([
    { current: { value: 100n }, previous: { missing: "no entries yet" } },
    { current: { value: 0n } },
    { current: { value: 100n } },
    // The one vehicle this reader holds a share of is the one with no entries.
    { current: { missing: "no entries yet" } },
  ]);
  for (const m of compareTotals([unused], noOne, "u1")) {
    expect(m.current).toEqual({ missing: "no entries yet" });
  }
});

describe("bars", () => {
  test("one scale spans every vehicle and both months, and always includes zero", () => {
    const measures = compareVehicles(
      [row("v1", "300"), row("v2", "-100")],
      { vehicles: [row("v1", "500"), row("v2", "200")] },
      "u1",
    ).flatMap((c) => c.measures);
    expect(axisForMeasures(measures).scale).toEqual({ low: -100n, high: 500n });
    expect(scaleOver([5n, 9n])).toEqual({ low: 0n, high: 9n });
  });

  test("every amount on an axis gets the room the longest one needs, cents included", () => {
    expect(axisOver([parse("100"), parse("1234550")])).toMatchObject({
      cents: true,
      amountWidth: "12ch", // "Rs 12,345.50"
    });
    expect(axisOver([parse("-650000"), parse("100")]).amountWidth).toBe("14ch"); // "loss Rs −6,500"
    expect(axisOver([]).amountWidth).toBe("0ch");
  });

  test("lengths are measured from the zero line, in either direction", () => {
    const scale = { low: -100n, high: 300n };
    expect(barGeometry(300n, scale)).toEqual({
      zero: "calc(2500% / 100)",
      length: "calc(7500% / 100)",
    });
    expect(barGeometry(-100n, scale)).toEqual({
      zero: "calc(2500% / 100)",
      length: "calc(2500% / 100)",
    });
  });

  test("nothing but zeros has no length and does not divide by zero", () => {
    expect(barGeometry(0n, scaleOver([0n])).length).toBe("calc(0% / 100)");
  });
});
