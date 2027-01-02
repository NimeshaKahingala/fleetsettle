import { asBusinessDate } from "@fleetsettle/shared";
import { describe, expect, it } from "vitest";
import type { LeaseDayFacts } from "../queries/scheduled.js";
import { isPatternDay, planLeaseDays } from "./day-card-plan.js";

const d = (day: number) => asBusinessDate(`2026-12-${String(day).padStart(2, "0")}`);

const lease = {
  id: "lease",
  vehicleId: "van",
  patternType: "every_day" as const,
  patternWeekdays: null,
  effectiveFrom: d(1) as string,
  effectiveTo: null as string | null,
};
const holder = (day: number, over: Partial<LeaseDayFacts["holders"][number]> = {}) => ({
  vehicleId: "van",
  businessDate: d(day),
  sourceId: "lease",
  isHold: false,
  ...over,
});
const card = (day: number, over: Partial<LeaseDayFacts["cards"][number]> = {}) => ({
  dailyLeaseId: "lease",
  vehicleId: "van",
  businessDate: d(day),
  voided: false,
  ran: false,
  ...over,
});
const plan = (facts: Partial<LeaseDayFacts>, over: Partial<typeof lease> = {}) =>
  planLeaseDays(
    { ...lease, ...over },
    { holders: [], rentals: [], skipped: [], cards: [], ...facts },
    d(1),
    d(3),
  );

describe("planLeaseDays (GAP-276)", () => {
  it("a day the lease itself has reserved still needs its card", () => {
    expect(plan({ holders: [holder(1), holder(2), holder(3)] })).toEqual({
      toReserve: [],
      needsCard: [d(1), d(2), d(3)],
      voidedCardOnly: [],
    });
  });

  it("a day nobody has is reserved and needs a card", () => {
    expect(plan({ holders: [holder(1)], cards: [card(1)] })).toEqual({
      toReserve: [d(2), d(3)],
      needsCard: [d(2), d(3)],
      voidedCardOnly: [],
    });
  });

  it("a trip takes the day; a hold does not (ST-5), and keeps its reservation", () => {
    const { toReserve, needsCard } = plan({
      holders: [
        holder(1, { sourceId: "trip" }),
        holder(2, { sourceId: "enquiry", isHold: true }),
        holder(3),
      ],
    });
    expect(needsCard).toEqual([d(2), d(3)]);
    expect(toReserve).toEqual([]);
  });

  it("a booking keeps its day whichever row comes first, its own or a hold's (GAP-390)", () => {
    const hold = (day: number) => holder(day, { sourceId: "enquiry", isHold: true });
    const trip = (day: number) => holder(day, { sourceId: "trip" });
    const holders = [hold(1), trip(1), trip(2), hold(2), hold(3)];
    expect(plan({ holders })).toMatchObject({ toReserve: [], needsCard: [d(3)] });
  });

  it("a skipped day is neither reserved nor given a card, even one still reserved from before", () => {
    const skipped = [1, 2].map((day) => ({ dailyLeaseId: "lease", businessDate: d(day) }));
    expect(plan({ skipped, holders: [holder(1)] })).toMatchObject({
      toReserve: [d(3)],
      needsCard: [d(3)],
    });
  });

  it("another lease's skip is not this one's", () => {
    const skipped = [{ dailyLeaseId: "other", businessDate: d(2) }];
    expect(plan({ skipped }).needsCard).toEqual([d(1), d(2), d(3)]);
  });

  it("stays inside the lease's own dates and pattern", () => {
    expect(plan({}, { effectiveFrom: d(2), effectiveTo: d(2) }).needsCard).toEqual([d(2)]);
    expect(isPatternDay(d(2), { ...lease, patternType: "alternate" })).toBe(false);
    expect(isPatternDay(d(3), { ...lease, patternType: "alternate" })).toBe(true);
  });

  it("a card that stays voided is reported, not made again", () => {
    expect(plan({ cards: [card(1, { voided: true }), card(2), card(3)] })).toMatchObject({
      needsCard: [],
      voidedCardOnly: [d(1)],
    });
  });

  it("a day the vehicle already ran for the driver before is not asked for again (F-4.7)", () => {
    const cards = [
      card(1, { dailyLeaseId: "before", ran: true }),
      // Voided when the driver changed: the day is the new driver's to answer for.
      card(2, { dailyLeaseId: "before", voided: true }),
    ];
    expect(plan({ cards }).needsCard).toEqual([d(2), d(3)]);
  });

  it("a card of the lease before for a day the vehicle did not run does not stand in this one's way", () => {
    const cards = [card(1, { dailyLeaseId: "before" })];
    expect(plan({ cards }).needsCard).toEqual([d(1), d(2), d(3)]);
  });

  it("a rental's days are the rental's, whether or not the calendar shows them", () => {
    const rental = (startDate: string, endDate: string | null) => ({
      rentals: [{ id: "rental", vehicleId: "van", startDate, endDate }],
    });
    const lastDayOnly = { toReserve: [d(3)], needsCard: [d(3)] };
    expect(plan(rental("2026-11-20", d(2)))).toMatchObject(lastDayOnly);
    expect(plan({ ...rental("2026-11-20", d(2)), holders: [holder(1)] })).toMatchObject(
      lastDayOnly,
    );
    expect(plan(rental(d(2), null)).needsCard).toEqual([d(1)]);
  });

  it("another vehicle's days say nothing about this one", () => {
    const facts = {
      rentals: [{ id: "rental", vehicleId: "car", startDate: d(1), endDate: null }],
      holders: [holder(1, { vehicleId: "car", sourceId: "trip" })],
      cards: [card(2, { vehicleId: "car", dailyLeaseId: "other", ran: true })],
    };
    expect(plan(facts).needsCard).toEqual([d(1), d(2), d(3)]);
  });
});
