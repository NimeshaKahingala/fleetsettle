import { describe, expect, it } from "vitest";
import { daysLeftToLease, whoHasEachDay } from "./day-holder.js";

const row = (sourceId: string, isHold = false, businessDate = "2026-12-30") => ({
  businessDate,
  sourceId,
  isHold,
});
const HOLD = row("hold", true);
const OTHER_HOLD = row("another hold", true);

/** Every order the rows could be read in. */
const orders = <T>(rows: T[]): T[][] =>
  rows.length < 2
    ? [rows]
    : rows.flatMap((first, i) =>
        orders(rows.filter((_, j) => j !== i)).map((rest) => [first, ...rest]),
      );

describe("who has a day (GAP-390)", () => {
  it.each(orders([HOLD, row("trip"), OTHER_HOLD]))(
    "a booking has it, whatever order its holds are read in (%j, %j, %j)",
    (...rows) => {
      expect(whoHasEachDay(rows).get("2026-12-30")?.sourceId).toBe("trip");
      expect(daysLeftToLease(rows, "lease").size).toBe(0);
    },
  );

  it.each(orders([HOLD, row("lease"), OTHER_HOLD]))(
    "the daily lease keeps its own day beside holds (%j, %j, %j)",
    (...rows) => {
      expect([...daysLeftToLease(rows, "lease")]).toEqual(["2026-12-30"]);
    },
  );

  it("nobody has a day only on hold, and it is left to the daily lease (ST-5)", () => {
    expect(whoHasEachDay([HOLD, OTHER_HOLD]).size).toBe(0);
    expect([...daysLeftToLease([HOLD, OTHER_HOLD], "lease")]).toEqual(["2026-12-30"]);
  });

  it("one day's booking says nothing about the next, and a day with no row is not answered for", () => {
    const rows = [row("trip"), row("hold", true, "2026-12-31")];
    expect([...daysLeftToLease(rows, "lease")]).toEqual(["2026-12-31"]);
  });
});
