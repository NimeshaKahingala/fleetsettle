import { addDays, type BusinessDate } from "@fleetsettle/shared";
import { describe, expect, it } from "vitest";
import { chooseWayOut, sayWayOut, type DailyLeaseInTheWay } from "./daily-lease-way-out.js";

const today = "2026-12-16" as BusinessDate;
const day = (offset: number) => addDays(today, offset);

type Days = DailyLeaseInTheWay["days"];
type Card = DailyLeaseInTheWay["cards"][number];
const card = (on: number, over: Partial<Card> = {}): Card => ({
  businessDate: day(on),
  state: "open",
  inClosedMonth: false,
  ...over,
});

/** Every day from day(-10), with an unrecorded card for each day in the way. */
function lease(
  days: [number, ...number[]],
  effectiveTo: number | null,
  over: Partial<DailyLeaseInTheWay> = {},
): DailyLeaseInTheWay {
  const [first, ...others] = days;
  return {
    effectiveFrom: day(-10),
    effectiveTo: effectiveTo === null ? null : day(effectiveTo),
    patternType: "every_day",
    patternWeekdays: null,
    days: [day(first), ...others.map(day)] satisfies Days,
    goesPastTheCalendar: false,
    cards: days.map((on) => card(on)),
    held: new Set(),
    waitingOnHome: new Set(),
    ...over,
  };
}
const says = (its: DailyLeaseInTheWay, to: number | null) => {
  const way = chooseWayOut(its, to === null ? null : day(to), today);
  return way && sayWayOut(way);
};

const END = `end the daily lease on ${day(1)}`;
const SKIP = `skip each daily lease day from ${day(2)} to ${day(4)}`;

describe("ending a daily lease", () => {
  it.each([
    ["the rental has no last day", null, null, END],
    ["the rental ends after it", 4, 9, END],
    ["the rental ends with it", 4, 4, END],
    ["it has a day left after the rental", 5, 4, SKIP],
    ["it has no last day, and the rental has", null, 4, SKIP],
  ])("is suggested only when none of its days is left: %s", (_n, effectiveTo, to, expected) => {
    expect(says(lease([2, 3, 4], effectiveTo), to)).toBe(expected);
  });

  it("is not suggested for one day, which can be skipped", () => {
    expect(says(lease([2], 2), null)).toBe(`skip ${day(2)} on the daily lease`);
  });

  it("is not suggested from its first day, nor when it ends today", () => {
    expect(says(lease([2, 3, 4], 4, { effectiveFrom: day(2) }), null)).toBe(SKIP);
    expect(says(lease([-1, 0], 0), null)).toBe(
      `skip each daily lease day from ${day(-1)} to ${day(0)}`,
    );
  });

  it("is not suggested when it cannot be done", () => {
    const past = { goesPastTheCalendar: true };
    const withCard = (over: Partial<Card>) =>
      says(lease([-1, 0, 1], 9, { ...past, cards: [card(-1), card(0, over)] }), null);
    expect(withCard({})).toBe(`end the daily lease on ${day(-2)}`);
    expect(withCard({ state: "did_not_run" })).toBeNull();
    expect(withCard({ inClosedMonth: true })).toBeNull();
    expect(withCard({ inClosedMonth: true, state: "paused_for_trip" })).not.toBeNull();
  });
});

describe("skipping a daily lease's days", () => {
  it("is suggested until its last day has passed", () => {
    expect(says(lease([-1], 0), -1)).toBe(`skip ${day(-1)} on the daily lease`);
    expect(says(lease([-1], -1), -1)).toBeNull();
  });

  it("is not suggested when a day cannot be skipped", () => {
    const its = (over: Partial<DailyLeaseInTheWay>) => says(lease([2, 3, 4], 5, over), 4);
    expect(its({ cards: [] })).toBe(SKIP);
    expect(its({ cards: [card(3, { state: "did_not_run" })] })).toBeNull();
    expect(its({ cards: [card(3, { inClosedMonth: true })] })).toBeNull();
    expect(its({ goesPastTheCalendar: true })).toBeNull();
  });

  it("is not suggested over a day between that is not in the way, unless it is none of its days", () => {
    expect(says(lease([2, 4], 5), 4)).toBeNull();
    expect(says(lease([2, 4], 5, { patternType: "alternate" }), 4)).toBe(SKIP);
  });
});

describe('recording the day as "Didn\'t run"', () => {
  /** It can be neither ended nor skipped: its card is in a closed month. */
  const its = (days: [number, ...number[]], waiting: number[], over = {}) =>
    says(
      lease(days, 9, {
        cards: days.map((on) => card(on, { inClosedMonth: true })),
        held: new Set(days.map(day)),
        waitingOnHome: new Set(waiting.map(day)),
        ...over,
      }),
      9,
    );
  const record = (on: number) => `record ${day(on)} as "Didn't run" on Home`;

  it.each([
    ["an earlier day, the only one waiting", -1, [-1], record(-1)],
    ["an earlier day, while another waits", -1, [-3, -1], null],
    ["an earlier day that is not waiting", -1, [-3], null],
    ["today, whatever waits", 0, [-3, -1], record(0)],
    ["a day to come", 1, [], null],
  ] as const)("follows what Home shows: %s", (_n, on, waiting, expected) => {
    expect(its([on], [...waiting])).toBe(expected);
  });

  it("is never suggested for two days, a day not on hold, or one with no card", () => {
    expect(its([-1, 0], [-1])).toBeNull();
    expect(its([-1], [-1], { held: new Set() })).toBeNull();
    expect(its([-1], [-1], { cards: [], effectiveTo: day(-1) })).toBeNull();
  });
});
