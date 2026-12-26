import type { DayRecordResponse, UnconfirmedDayRecordRow } from "@fleetsettle/shared/schemas";
import { expect, test } from "vitest";
import {
  dayKey,
  daysWaitingAgain,
  earlierCards,
  releaseWaitingAgain,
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
  status,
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
  // The server records every waiting day of the lease, so a new one is not a second card.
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
