import { describe, expect, it } from "vitest";
import type { VehicleCardRow } from "../queries/day-record.js";
import type { VehicleOccupiedDayRow } from "../queries/vehicle.js";
import { planVehicleCalendar } from "./vehicle-calendar.js";

const ON = "2026-12-10";
const reserved = (sourceId: string, over: Partial<VehicleOccupiedDayRow> = {}) => ({
  businessDate: ON,
  arrangement: "B" as const,
  sourceType: "daily_lease",
  sourceId,
  isHold: false,
  ...over,
});
const card = (dailyLeaseId: string, state: VehicleCardRow["state"], businessDate = ON) => ({
  dailyLeaseId,
  driverId: `driver of ${dailyLeaseId}`,
  businessDate,
  state,
});
const shown = (...args: Parameters<typeof planVehicleCalendar>) =>
  planVehicleCalendar(...args).map((d) => [d.businessDate, d.sourceId, d.dayRecordState]);

describe("planVehicleCalendar (GAP-314)", () => {
  it("shows the lease's own card, or none", () => {
    expect(shown([reserved("next")], [card("next", "open")])).toEqual([[ON, "next", "open"]]);
    expect(shown([reserved("next")], [])).toEqual([[ON, "next", null]]);
  });

  it("the card that ran wins, on either lease and in either order", () => {
    const ran = card("first", "ran_unpaid");
    const open = card("next", "open");
    for (const cards of [
      [ran, open],
      [open, ran],
    ]) {
      expect(shown([reserved("next")], cards)).toEqual([[ON, "first", "ran_unpaid"]]);
    }
    const both = [card("first", "did_not_run"), card("next", "ran_paid_full")];
    expect(shown([reserved("next")], both)).toEqual([[ON, "next", "ran_paid_full"]]);
  });

  it("another lease's lost or open day says nothing about this one's", () => {
    const cards = [card("first", "did_not_run")];
    expect(shown([reserved("next")], cards)).toEqual([[ON, "next", null]]);
    expect(shown([reserved("next")], [card("first", "open")])).toEqual([[ON, "next", null]]);
  });

  it("a trip's or a rental's day is its own", () => {
    const trip = reserved("trip", { arrangement: "C", sourceType: "trip" });
    expect(shown([trip], [card("first", "ran_paid_full")])).toEqual([[ON, "trip", null]]);
  });

  // The client keeps the last row of a date, so the last one has to be who
  // really has the vehicle. A hold only asks for the day (ST-5).
  describe("a hold on the same day comes first", () => {
    const hold = reserved("hold", { arrangement: "C", sourceType: "trip", isHold: true });

    it("the rental is last, whichever order they were read in", () => {
      const rental = reserved("rental", { arrangement: "A", sourceType: "lease" });
      const expected = [
        [ON, "hold", null],
        [ON, "rental", null],
      ];
      expect(shown([hold, rental], [])).toEqual(expected);
      expect(shown([rental, hold], [])).toEqual(expected);
    });

    it("the daily-lease day that ran is last, whether or not it is still reserved", () => {
      const cards = [card("first", "ran_paid_full")];
      const expected = [
        [ON, "hold", null],
        [ON, "first", "ran_paid_full"],
      ];
      expect(shown([hold, reserved("next")], cards)).toEqual(expected);
      // Placing a hold takes the daily lease's reservation away.
      expect(shown([hold], cards)).toEqual(expected);
    });

    it("an unrecorded day shows the hold alone", () => {
      expect(shown([hold], [card("next", "open")])).toEqual([[ON, "hold", null]]);
    });

    describe("and names the daily lease a trip would take the day from (GAP-345)", () => {
      const named = (...args: Parameters<typeof planVehicleCalendar>) =>
        planVehicleCalendar(...args).map((d) => [d.sourceId, d.heldDailyLeaseId]);
      const noCard = new Map([[ON, "next"]]);

      it("the one with the open card, or the one that has the day with no card yet", () => {
        expect(named([hold], [card("next", "open")])).toEqual([["hold", "next"]]);
        expect(named([hold], [], noCard)).toEqual([["hold", "next"]]);
        expect(named([hold], [])).toEqual([["hold", undefined]]);
      });

      it("another lease's day that did not run leaves it; one that ran does not", () => {
        const lost = card("first", "did_not_run");
        const expected = [
          ["hold", "next"],
          ["first", undefined],
        ];
        expect(named([hold], [lost, card("next", "open")])).toEqual(expected);
        expect(named([hold], [lost], noCard)).toEqual(expected);
        const ran = card("first", "ran_unpaid");
        expect(named([hold], [ran, card("next", "open")])).toEqual([
          ["hold", undefined],
          ["first", undefined],
        ]);
      });

      it("none when somebody has the day", () => {
        const trip = reserved("trip", { arrangement: "C", sourceType: "trip" });
        expect(named([hold, trip], [card("next", "open")], noCard)).toEqual([
          ["hold", undefined],
          ["trip", undefined],
        ]);
        expect(named([hold, reserved("next")], [card("next", "open")])).toEqual([
          ["hold", undefined],
          ["next", undefined],
        ]);
      });
    });
  });

  it("a day nobody has reserved is shown in its place once recorded, and not before", () => {
    const cards = [
      card("first", "did_not_run", "2026-12-08"),
      card("first", "open", "2026-12-09"),
      card("first", "ran_paid_full", "2026-12-12"),
    ];
    expect(shown([reserved("next")], cards)).toEqual([
      ["2026-12-08", "first", "did_not_run"],
      [ON, "next", null],
      ["2026-12-12", "first", "ran_paid_full"],
    ]);
  });
});
