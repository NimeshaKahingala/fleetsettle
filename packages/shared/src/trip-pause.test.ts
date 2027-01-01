import { describe, expect, it } from "vitest";
import type { VehicleCalendarDay, VehicleDailyLeaseHistoryRow } from "./schemas/index.js";
import { pausedByTrip } from "./trip-pause.js";

const day = (businessDate: string, over: Partial<VehicleCalendarDay> = {}): VehicleCalendarDay => ({
  businessDate,
  arrangement: "B",
  sourceType: "daily_lease",
  sourceId: "next",
  isHold: false,
  dayRecordState: "open",
  ...over,
});
const hold = (businessDate: string, over: Partial<VehicleCalendarDay> = {}) =>
  day(businessDate, {
    arrangement: "C",
    sourceType: "trip",
    sourceId: "t9",
    isHold: true,
    dayRecordState: null,
    ...over,
  });

const agreed = (dailyLeaseAmountMinor: string, effectiveFrom: string, effectiveTo?: string) => ({
  dailyLeaseAmountMinor,
  effectiveFrom,
  effectiveTo: effectiveTo ?? null,
});
/** Rs 5,000 with the driver before; Rs 7,000 with the next, and Rs 8,000 from the 20th. */
const dailyLeases: VehicleDailyLeaseHistoryRow[] = [
  {
    id: "next",
    effectiveFrom: "2026-07-13",
    effectiveTo: null,
    dailyLeaseAmountMinor: "700000",
    amounts: [agreed("700000", "2026-07-13", "2026-07-19"), agreed("800000", "2026-07-20")],
    driverId: "d2",
    driverName: "Kamal Silva",
  },
  {
    id: "first",
    effectiveFrom: "2026-01-01",
    effectiveTo: "2026-07-12",
    dailyLeaseAmountMinor: "500000",
    amounts: [agreed("500000", "2026-01-01")],
    driverId: "d1",
    driverName: "Sunil Perera",
  },
];
const paused = (...days: VehicleCalendarDay[]) => pausedByTrip(days, dailyLeases);
const NOTHING = { days: 0, incomeMinor: 0n };

describe("pausedByTrip: which days count", () => {
  it("one nobody has recorded, with a card or with none yet", () => {
    expect(paused(day("2026-07-15"), day("2026-07-16", { dayRecordState: null }))).toEqual({
      days: 2,
      incomeMinor: 1400000n,
    });
  });

  it.each(["ran_paid_full", "ran_paid_short", "ran_unpaid", "did_not_run", "paused_for_trip"])(
    "not one that is %s (GAP-314)",
    (state) => {
      const dayRecordState = state as VehicleCalendarDay["dayRecordState"];
      expect(paused(day("2026-07-15", { dayRecordState }))).toEqual(NOTHING);
    },
  );

  it("not a rental's or a trip's, nor a hold that names no daily lease, nor no days at all", () => {
    const over = { dayRecordState: null };
    expect(paused(day("2026-07-15", { ...over, arrangement: "A" }))).toEqual(NOTHING);
    expect(paused(day("2026-07-15", { ...over, arrangement: "C" }))).toEqual(NOTHING);
    expect(paused(hold("2026-07-15"))).toEqual(NOTHING);
    expect(paused()).toEqual(NOTHING);
  });

  it("one on hold that names its daily lease, once however many holds share it (GAP-345)", () => {
    const heldDailyLeaseId = "next";
    expect(
      paused(
        hold("2026-07-15", { heldDailyLeaseId }),
        hold("2026-07-15", { heldDailyLeaseId, sourceId: "t10" }),
      ),
    ).toEqual({ days: 1, incomeMinor: 700000n });
  });

  it("one on hold that did not run for the driver before and waits for the next", () => {
    expect(
      paused(
        hold("2026-07-15", { heldDailyLeaseId: "next" }),
        day("2026-07-15", { sourceId: "first", dayRecordState: "did_not_run" }),
      ),
    ).toEqual({ days: 1, incomeMinor: 700000n });
  });
});

describe("pausedByTrip: what they are worth", () => {
  it("each day at its own daily lease's amount, and at the one in force that day (GAP-315)", () => {
    expect(
      paused(
        hold("2026-07-12", { heldDailyLeaseId: "first" }),
        day("2026-07-19"),
        hold("2026-07-20", { heldDailyLeaseId: "next" }),
      ),
    ).toEqual({ days: 3, incomeMinor: 2000000n });
  });

  it.each([
    ["a daily lease not in the list", day("2026-07-15", { sourceId: "unknown" })],
    ["the same under a hold", hold("2026-07-15", { heldDailyLeaseId: "unknown" })],
    ["a day no amount covers", day("2026-07-01")],
  ])("%s: the days are counted and the amount is not known, never 0 (W-56)", (_, unknown) => {
    const expected = { days: 2, incomeMinor: undefined };
    expect(paused(unknown, day("2026-07-16"))).toEqual(expected);
    expect(paused(day("2026-07-16"), unknown)).toEqual(expected);
  });

  it("an answer from before the amounts were sent: the one amount given, for every day", () => {
    const [next] = dailyLeases;
    const { amounts: _, ...old } = next as VehicleDailyLeaseHistoryRow;
    expect(pausedByTrip([day("2026-07-20")], [old as VehicleDailyLeaseHistoryRow])).toEqual({
      days: 1,
      incomeMinor: 700000n,
    });
  });
});
