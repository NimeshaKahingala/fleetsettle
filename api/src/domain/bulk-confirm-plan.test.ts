import { asBusinessDate } from "@fleetsettle/shared";
import { describe, expect, it } from "vitest";
import { DayNotYetEligibleError, ValidationError } from "../errors/app-error.js";
import type { DayRecordRow } from "../queries/day-record.js";
import { namedDays, planBulkConfirm } from "./bulk-confirm-plan.js";

const d22 = asBusinessDate("2026-12-22");
const d23 = asBusinessDate("2026-12-23");
const d24 = asBusinessDate("2026-12-24");
const d25 = asBusinessDate("2026-12-25");

const card = (businessDate: string, over: Partial<DayRecordRow> = {}): DayRecordRow => ({
  id: businessDate,
  dailyLeaseId: "dl",
  vehicleId: "v",
  driverId: "d",
  businessDate,
  state: "open",
  earnedMinor: 0n,
  expectedMinor: 500000n,
  lostReason: null,
  note: null,
  voidedAt: null,
  ...over,
});

describe("namedDays (GAP-262)", () => {
  it("each date once, oldest first", () => {
    expect(namedDays([d24, d22, d24], d25)).toEqual([d22, d24]);
  });

  it("does not add the days that have passed since: named before midnight, handled after it", () => {
    expect(namedDays([d22, d23], d25)).toEqual([d22, d23]);
  });

  it.each([
    { what: "today", dates: [d23, d24], refused: [d24] },
    { what: "a later day", dates: [d25, d22], refused: [d25] },
  ])("$what refuses the whole batch and names the day", ({ dates, refused }) => {
    let thrown: unknown;
    try {
      namedDays(dates, d24);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(DayNotYetEligibleError);
    expect(thrown).toMatchObject({ status: 409, details: { dates: refused, today: d24 } });
  });
});

describe("planBulkConfirm (GAP-262)", () => {
  it("never plans a day that was not named, even one waiting between two that were", () => {
    const cards = [card(d22), card(d23), card(d24)];
    expect(planBulkConfirm([d22, d24], cards).map((d) => d.businessDate)).toEqual([d22, d24]);
  });

  it("records each day at its own card's amount", () => {
    const cards = [card(d23, { expectedMinor: 700000n }), card(d22)];
    expect(planBulkConfirm([d22, d23], cards)).toEqual([
      { businessDate: d22, expectedMinor: 500000n },
      { businessDate: d23, expectedMinor: 700000n },
    ]);
  });

  it.each([
    { what: "already confirmed", over: { state: "ran_paid_short" } as const },
    { what: "recorded as didn't run", over: { state: "did_not_run" } as const },
    { what: "paused for a trip", over: { state: "paused_for_trip" } as const },
    { what: "voided while still open", over: { voidedAt: "2026-12-20" } },
  ])("a day $what is left alone", ({ over }) => {
    expect(planBulkConfirm([d22, d23], [card(d22, over), card(d23)])).toEqual([
      { businessDate: d23, expectedMinor: 500000n },
    ]);
  });

  it("a day with no card refuses the whole batch, open days and all, and is named", () => {
    let thrown: unknown;
    try {
      planBulkConfirm([d22, d23, d24], [card(d22), card(d24)]);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(ValidationError);
    expect(thrown).toMatchObject({ status: 400, details: { dates: [d23] } });
    expect((thrown as Error).message).toContain(d23);
  });
});
