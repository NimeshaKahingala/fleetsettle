import type { DayRecordResponse, UnconfirmedDayRecordRow } from "@fleetsettle/shared/schemas";
import { expect, test } from "vitest";
import {
  dayKey,
  daysWaitingAgain,
  earlierCards,
  leasesShownAsGroup,
  releaseWaitingAgain,
  settledCount,
  type EarlierCard,
  type HeldCard,
} from "./earlierDays.js";

const row = (lease: string, date: string): UnconfirmedDayRecordRow => ({
  id: `${lease}-${date}`,
  dailyLeaseId: lease,
  vehicleId: `v-${lease}`,
  vehicleRegistration: `CAB-${lease}`,
  driverId: `d-${lease}`,
  driverName: `Driver ${lease}`,
  businessDate: date,
  expectedMinor: "500000",
});
const recordOf = (day: UnconfirmedDayRecordRow): DayRecordResponse => ({
  id: day.id,
  dailyLeaseId: day.dailyLeaseId,
  vehicleId: day.vehicleId,
  driverId: day.driverId,
  businessDate: day.businessDate,
  state: "ran_paid_full",
  earnedMinor: "500000",
  expectedMinor: "500000",
  receivedMinor: "500000",
  lostReason: null,
  note: null,
});

const a1 = row("a", "2026-12-21");
const a2 = row("a", "2026-12-22");
const b1 = row("b", "2026-12-22");
const c1 = row("c", "2026-12-22");

const held = (
  days: UnconfirmedDayRecordRow[],
  status: HeldCard["status"],
  over: Partial<HeldCard> = {},
): HeldCard => ({
  key: days.length > 1 ? (days[0]?.dailyLeaseId ?? "") : (days[0]?.id ?? ""),
  days,
  from: days.length > 1 ? "all" : "day",
  status,
  record: null,
  problem: null,
  inDoubt: false,
  after: [],
  bulk:
    status === "recorded" && days.length > 1
      ? { confirmed: days.map(recordOf), totalReceivedMinor: "0" }
      : null,
  height: 132,
  ofToday: false,
  ...over,
});
const summary = (cards: EarlierCard[]) =>
  cards.map((card) => `${card.kind} ${card.days.map((day) => day.id).join("+")}`);

test("nothing tapped: one card per lease, in the server's order", () => {
  expect(summary(earlierCards([a1, a2, b1], [], []))).toEqual([
    "group a-2026-12-21+a-2026-12-22",
    "day b-2026-12-22",
  ]);
});

test("a recorded card stays where it was, even between two of the same date", () => {
  const order = [b1, c1, a2].map(dayKey);
  expect(summary(earlierCards([b1, a2], [held([c1], "recorded")], order))).toEqual([
    "day b-2026-12-22",
    "day c-2026-12-22",
    "day a-2026-12-22",
  ]);
});

test("a day that was not on screen at the tap goes last, below every button already there", () => {
  const order = [a2, b1].map(dayKey);
  expect(
    summary(earlierCards([row("c", "2026-12-01"), b1], [held([a2], "recorded")], order)),
  ).toEqual(["day a-2026-12-22", "day b-2026-12-22", "day c-2026-12-01"]);
});

test("being sent: the card holds its days whether or not the list still has them", () => {
  const sending = [held([a1, a2], "sending")];
  const order = [a1, a2, b1].map(dayKey);
  const shown = ["group a-2026-12-21+a-2026-12-22", "day b-2026-12-22"];
  expect(summary(earlierCards([a1, a2, b1], sending, order))).toEqual(shown);
  expect(summary(earlierCards([b1], sending, order))).toEqual(shown);
  // A day that arrives meanwhile was not sent; it is offered once the answer is in.
  expect(summary(earlierCards([a1, a2, row("a", "2026-12-23"), b1], sending, order))).toEqual(
    shown,
  );
});

test("failed: the list wins, so the card is actionable again", () => {
  expect(summary(earlierCards([a1, a2], [held([a1, a2], "failed")], [a1, a2].map(dayKey)))).toEqual(
    ["group a-2026-12-21+a-2026-12-22"],
  );
});

test("failed, but its days have left the list: nothing to press, and nothing claimed as recorded", () => {
  const [card] = earlierCards([], [held([a1, a2], "failed")], [a1, a2].map(dayKey));
  expect(card).toMatchObject({ kind: "recorded-group", confirmed: [] });
});

test("the server lists a recorded day as waiting again: it comes back as work", () => {
  const recorded = [held([b1], "recorded")];
  expect(daysWaitingAgain(recorded, [b1])).toEqual([b1]);
  expect(releaseWaitingAgain(recorded, [b1])).toEqual([]);
  expect(summary(earlierCards([b1, c1], recorded, [b1, c1].map(dayKey)))).toEqual([
    "day b-2026-12-22",
    "day c-2026-12-22",
  ]);
});

test("one of two days recorded together is waiting again: the card speaks for the other only", () => {
  const cards = earlierCards([a2], [held([a1, a2], "recorded")], [a1, a2].map(dayKey));
  expect(summary(cards)).toEqual(["recorded-group a-2026-12-21", "day a-2026-12-22"]);
  expect(cards[0]).toMatchObject({ confirmed: [{ businessDate: "2026-12-21" }] });
});

test("both days waiting again: no recorded card is left over", () => {
  expect(summary(earlierCards([a1, a2], [held([a1, a2], "recorded")], []))).toEqual([
    "group a-2026-12-21+a-2026-12-22",
  ]);
});

test("nothing to let go of returns the same array, so a refetch that changes nothing re-renders nothing", () => {
  const recorded = [held([b1], "recorded")];
  expect(releaseWaitingAgain(recorded, [c1])).toBe(recorded);
});

/** One day of lease "a", answered from its group's sheet (GAP-398). */
const answered = (day: UnconfirmedDayRecordRow, status: HeldCard["status"]): HeldCard =>
  held([day], status, {
    from: "group",
    record: status === "recorded" ? { ...recordOf(day), state: "did_not_run" } : null,
    problem: status === "failed" ? "Not saved." : null,
  });
const a3 = row("a", "2026-12-23");
const everyA = [a1, a2, a3, b1].map(dayKey);

test("GAP-398: a day answered by itself leaves the group's days, and the group keeps its place, even when it was the oldest", () => {
  const sending = [answered(a1, "sending")];
  const [group, other] = earlierCards([a1, a2, a3, b1], sending, everyA);
  expect(group).toMatchObject({
    kind: "group",
    key: "a",
    days: [a2, a3],
    answered: [{ day: a1, status: "sending" }],
    listed: [a1, a2, a3],
    waitsFor: a1.businessDate,
    height: 132,
  });
  expect(other).toMatchObject({ kind: "day", days: [b1] });
});

test("GAP-398: one day left, or none, is still the group's card, never another day's \"Paid in full\"", () => {
  const two = [answered(a1, "recorded"), answered(a2, "recorded")];
  expect(summary(earlierCards([a3, b1], two, everyA))).toEqual([
    "group a-2026-12-23",
    "day b-2026-12-22",
  ]);
  const three = [...two, answered(a3, "recorded")];
  const cards = earlierCards([b1], three, everyA);
  expect(summary(cards)).toEqual(["group ", "day b-2026-12-22"]);
  expect(settledCount(cards)).toBe(1);
});

test('GAP-398: "Confirm all" waits for each day answered by itself until it is saved, the oldest first', () => {
  const waitsFor = (rows: UnconfirmedDayRecordRow[], held: HeldCard[]) =>
    earlierCards(rows, held, everyA).map((card) =>
      card.kind === "group" ? card.waitsFor : undefined,
    );
  const rows = [a1, a2, a3];
  expect(waitsFor(rows, [answered(a2, "sending"), answered(a1, "failed")])).toEqual([
    a1.businessDate,
  ]);
  // The list can drop it before the answer comes.
  expect(waitsFor([a1, a3], [answered(a2, "sending")])).toEqual([a2.businessDate]);
  expect(waitsFor([a1, a3], [answered(a2, "recorded")])).toEqual([null]);
});

test("GAP-398: not saved from here and no longer waiting: nothing more to do, and nothing held back", () => {
  const [card] = earlierCards([a1, a3], [answered(a2, "failed")], everyA);
  expect(card).toMatchObject({ waitsFor: null, answered: [{ status: "gone" }] });
});

test('GAP-398: once "Confirm all" is recorded, its card speaks for the day answered before it too', () => {
  const rest = held([a2, a3], "recorded", { key: "a", after: [dayKey(a1)] });
  const cards = earlierCards([b1], [answered(a1, "recorded"), rest], everyA);
  expect(summary(cards)).toEqual(["recorded-group a-2026-12-22+a-2026-12-23", "day b-2026-12-22"]);
  expect(cards[0]).toMatchObject({
    confirmed: [{ businessDate: a1.businessDate, state: "did_not_run" }, {}, {}],
  });
});

test("GAP-398: a last day sent from the group's card, alone in its request, is still \"Confirm all\"'s", () => {
  const last = held([a3], "sending", { key: "a", from: "all" });
  expect(summary(earlierCards([a3, b1], [last], everyA))[0]).toBe("group a-2026-12-23");
  const done = {
    ...last,
    status: "recorded" as const,
    bulk: { confirmed: [recordOf(a3)], totalReceivedMinor: "0" },
  };
  expect(earlierCards([b1], [done], everyA)[0]).toMatchObject({ kind: "recorded-group" });
});

test("GAP-398: a day answered by itself that is waiting again is back in the count", () => {
  const [card] = earlierCards([a1, a2, a3], [answered(a1, "recorded")], everyA);
  expect(card).toMatchObject({ days: [a1, a2, a3], answered: [] });
});

test("GAP-398: while the sheet is open the group stays, and so does each day it opened with", () => {
  const open = { dailyLeaseId: "a", days: [a1, a2] };
  expect(earlierCards([a2], [], [], open)).toMatchObject([
    { kind: "group", days: [a2], listed: [a1, a2] },
  ]);
  expect(earlierCards([], [], [], open)).toMatchObject([{ kind: "group", days: [] }]);
  expect(summary(earlierCards([a2], [], []))).toEqual(["day a-2026-12-22"]);
});

test("GAP-398: a lease shown as a group stays one while it waits, and starts afresh once its group is recorded", () => {
  const shown = leasesShownAsGroup([], earlierCards([a1, a2, b1], [], []));
  expect(shown).toEqual(["a"]);
  const oneLeft = earlierCards([a2, b1], [], [], null, shown);
  expect(summary(oneLeft)).toEqual(["group a-2026-12-22", "day b-2026-12-22"]);
  // No change is the same array, or Home would be drawn for ever.
  expect(leasesShownAsGroup(shown, oneLeft)).toBe(shown);
  const done = earlierCards([b1], [held([a1, a2], "recorded")], []);
  expect(leasesShownAsGroup(shown, done)).toEqual([]);
});
