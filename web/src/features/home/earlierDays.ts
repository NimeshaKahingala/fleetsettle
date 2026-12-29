import type {
  ConfirmDaysBulkResponse,
  DayRecordResponse,
  UnconfirmedDayRecordRow,
} from "@fleetsettle/shared/schemas";

/**
 * M-50 (GAP-253): what "Earlier days" shows, and in what order, while days are
 * being recorded. A recorded day leaves the server's list; taking its card
 * away moved the next driver's "Paid in full" or "Confirm all" under the same
 * finger. So a card stays in its place from the tap until the person leaves
 * Home. Pure functions; `useEarlierDays` holds the state.
 */

/** One day of one daily lease: `day_record`'s own unique key. */
export function dayKey(day: { dailyLeaseId: string; businessDate: string }): string {
  return `${day.dailyLeaseId}/${day.businessDate}`;
}

export interface HeldCard {
  /** The key of the card this was when it was tapped, so React keeps it mounted. */
  key: string;
  days: UnconfirmedDayRecordRow[];
  status: "sending" | "failed" | "recorded";
  /** What the server said it recorded. `null` for a single day, whose card reads its own day. */
  bulk: ConfirmDaysBulkResponse | null;
  /** The card's height when it was tapped, in CSS px. */
  height: number;
  /** One of today's cards when it was tapped. After midnight it keeps that place, not one in "Earlier days". */
  ofToday: boolean;
}

export type EarlierCard =
  | { kind: "day"; key: string; days: [UnconfirmedDayRecordRow]; recorded: boolean }
  | {
      kind: "group";
      key: string;
      days: UnconfirmedDayRecordRow[];
      /** A day of the same lease, on its own card and not yet saved. "Confirm all" waits for it (M-50). */
      waitsFor: string | null;
    }
  | {
      kind: "recorded-group";
      key: string;
      days: UnconfirmedDayRecordRow[];
      confirmed: DayRecordResponse[];
      height: number;
    };

/**
 * F-4.6/GAP-2: a driver with several days waiting gets one card for them all.
 * A `Map`'s insertion order is a lease's own first appearance in the (already
 * oldest-first) list, so the cards come out oldest first with no separate sort.
 */
function waitingCards(rows: UnconfirmedDayRecordRow[]): EarlierCard[] {
  const byLease = new Map<string, UnconfirmedDayRecordRow[]>();
  for (const row of rows) {
    const days = byLease.get(row.dailyLeaseId);
    if (days) days.push(row);
    else byLease.set(row.dailyLeaseId, [row]);
  }
  return [...byLease].map(([leaseId, days]) => toCard(leaseId, days));
}

function toCard(key: string, days: UnconfirmedDayRecordRow[], recorded = false): EarlierCard {
  const [only] = days;
  return only !== undefined && days.length === 1
    ? { kind: "day", key: only.id, days: [only], recorded }
    : { kind: "group", key, days, waitsFor: null };
}

function heldCard(held: HeldCard): EarlierCard {
  const [first] = held.days;
  // A failed "Confirm all" is held only once its days have left the list, so
  // there is nothing left to press: the card says they are no longer waiting.
  if (held.bulk !== null || (held.status === "failed" && held.days.length > 1)) {
    return {
      kind: "recorded-group",
      key: `recorded-${first === undefined ? held.key : dayKey(first)}`,
      days: held.days,
      confirmed: held.bulk?.confirmed ?? [],
      height: held.height,
    };
  }
  return toCard(held.key, held.days, held.status === "recorded");
}

/**
 * The server's list with the held cards put back where they were.
 *
 * - Being sent: the held card stands in for its days even if a refetch that
 *   was already running drops them first.
 * - Failed: a single day keeps its own card, actionable and saying why. For
 *   "Confirm all" the server's list wins; it is held only if its days have gone
 *   from the list (the write landed, its answer did not).
 * - Recorded: held, less any day the server says is waiting again.
 *
 * `order` is the order on screen at the last tap. A day that was not on screen
 * then goes last, so it cannot push a button down either.
 */
export function earlierCards(
  rows: UnconfirmedDayRecordRow[],
  held: HeldCard[],
  order: string[],
): EarlierCard[] {
  const kept = releaseWaitingAgain(held, rows);
  const sending = kept.filter((h) => h.status === "sending");
  const ownCard = new Set(kept.flatMap((h) => h.days.map(dayKey)));
  // A day of the same lease that arrives meanwhile was not sent. It waits for the
  // answer, because a second "Confirm all" here would take up the first one's write.
  const sentLeases = new Set(
    sending.filter((h) => h.days.length > 1).flatMap((h) => h.days.map((day) => day.dailyLeaseId)),
  );
  const unsaved = unsavedDays(kept, rows);
  const cards = [
    ...waitingCards(
      rows.filter((row) => !ownCard.has(dayKey(row)) && !sentLeases.has(row.dailyLeaseId)),
    ).map((card) =>
      card.kind === "group"
        ? { ...card, waitsFor: unsaved.get(card.days[0]?.dailyLeaseId ?? "") ?? null }
        : card,
    ),
    ...kept.filter((h) => !h.ofToday).map(heldCard),
  ];
  if (order.length === 0) return cards;
  const place = new Map(order.map((key, index) => [key, index]));
  const placeOf = (card: EarlierCard) =>
    Math.min(...card.days.map((day) => place.get(dayKey(day)) ?? order.length));
  return cards.sort((a, b) => placeOf(a) - placeOf(b));
}

/**
 * By lease, a day the server still has to be told about from its own card.
 * "Confirm all" holds back until then (M-50). It names its days (GAP-262), so
 * it could not record this one; the hold keeps the lease to one write at a time.
 */
function unsavedDays(held: HeldCard[], rows: UnconfirmedDayRecordRow[]): Map<string, string> {
  const waiting = new Set(rows.map(dayKey));
  return new Map(
    held
      .filter((h) => h.days.length === 1 && h.status !== "recorded")
      .flatMap((h) => h.days)
      .filter((day) => waiting.has(dayKey(day)))
      .map((day) => [day.dailyLeaseId, day.businessDate]),
  );
}

/** Cards with nothing left to do on them. "Earlier days" shows this many more, so they use up no room for work. */
export const settledCount = (cards: EarlierCard[]): number =>
  cards.filter((card) => card.kind === "recorded-group" || (card.kind === "day" && card.recorded))
    .length;

/** Every day a held card speaks for: the ones it showed, and any more the server recorded with them. */
const spokenFor = (held: HeldCard): { dailyLeaseId: string; businessDate: string }[] => [
  ...held.days,
  ...(held.bulk?.confirmed ?? []),
];

/** Recorded days the server now lists as waiting: real work, which must not sit behind a recorded card. */
export function daysWaitingAgain(
  held: HeldCard[],
  rows: UnconfirmedDayRecordRow[],
): UnconfirmedDayRecordRow[] {
  const recorded = new Set(
    held
      .filter((h) => h.status === "recorded")
      .flatMap(spokenFor)
      .map(dayKey),
  );
  return rows.filter((row) => recorded.has(dayKey(row)));
}

/** Lets go of whatever the server lists as waiting. Returns the same array when there is nothing to let go. */
export function releaseWaitingAgain(held: HeldCard[], rows: UnconfirmedDayRecordRow[]): HeldCard[] {
  const waiting = new Set(rows.map(dayKey));
  const still = (day: { dailyLeaseId: string; businessDate: string }) => !waiting.has(dayKey(day));
  const next = held.flatMap((h) => {
    if (h.status === "sending" || spokenFor(h).every(still)) return [h];
    if (h.status === "failed" && h.days.length === 1) return [h];
    if (h.status === "failed") return [];
    const days = h.days.filter(still);
    if (days.length === 0) return [];
    const bulk = h.bulk === null ? null : { ...h.bulk, confirmed: h.bulk.confirmed.filter(still) };
    // Every day it had recorded is waiting again: it has nothing left to say.
    if (bulk?.confirmed.length === 0) return [];
    return [{ ...h, days, bulk }];
  });
  return next.length === held.length && next.every((h, i) => h === held[i]) ? held : next;
}
