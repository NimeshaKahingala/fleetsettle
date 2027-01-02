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

/** In date order: the list's own order within one lease. `YYYY-MM-DD` compares as text. */
export const byDate = (a: { businessDate: string }, b: { businessDate: string }): number =>
  a.businessDate.localeCompare(b.businessDate, "en");

/** A waiting day as its own read would give it. */
export const openRecord = (day: UnconfirmedDayRecordRow): DayRecordResponse => ({
  id: day.id,
  dailyLeaseId: day.dailyLeaseId,
  vehicleId: day.vehicleId,
  driverId: day.driverId,
  businessDate: day.businessDate,
  state: "open",
  earnedMinor: "0",
  expectedMinor: day.expectedMinor,
  receivedMinor: "0",
  lostReason: null,
  note: null,
});

export interface HeldCard {
  /** The key of the card this was when it was tapped, so React keeps it mounted. */
  key: string;
  days: UnconfirmedDayRecordRow[];
  /**
   * What was tapped: a day on its own card, "Confirm all", or one day of a
   * group (GAP-398), which has no card of its own and is told on the group's.
   */
  from: "day" | "all" | "group";
  status: "sending" | "failed" | "recorded";
  /** What the server said it recorded, for "Confirm all". */
  bulk: ConfirmDaysBulkResponse | null;
  /** The same for one day. */
  record: DayRecordResponse | null;
  /** Why it was not saved. */
  problem: string | null;
  /** No answer came, so it may have been (M-58). */
  inDoubt: boolean;
  /** "Confirm all": the days of its group answered by themselves before it, which its card speaks for too. */
  after: string[];
  /** The card's height when it was tapped, in CSS px. */
  height: number;
  /** One of today's cards when it was tapped. After midnight it keeps that place, not one in "Earlier days". */
  ofToday: boolean;
}

/** One day of a group, answered by itself. `gone`: not saved from here, and no longer waiting either. */
export interface AnsweredDay {
  day: UnconfirmedDayRecordRow;
  status: HeldCard["status"] | "gone";
  record: DayRecordResponse | null;
  problem: string | null;
  inDoubt: boolean;
}

/** The sheet that lists the days of one group, while it is open: which lease, and the days it opened with. */
export interface OpenGroup {
  dailyLeaseId: string;
  days: UnconfirmedDayRecordRow[];
}

export interface GroupCard {
  kind: "group";
  key: string;
  /** What "Confirm all" shows, counts and sends. Fewer than two once some are answered by themselves. */
  days: UnconfirmedDayRecordRow[];
  answered: AnsweredDay[];
  /** All of them, and any that left the list while the sheet is open, oldest first. */
  listed: UnconfirmedDayRecordRow[];
  /** A day of the same lease that is not yet saved. "Confirm all" waits for it (M-50). */
  waitsFor: string | null;
  /** How tall the card was when one of its days was answered, in CSS px. 0 before that. */
  height: number;
}

export type EarlierCard =
  | { kind: "day"; key: string; days: [UnconfirmedDayRecordRow]; recorded: boolean }
  | GroupCard
  | {
      kind: "recorded-group";
      key: string;
      days: UnconfirmedDayRecordRow[];
      confirmed: DayRecordResponse[];
      height: number;
    };

/** Every day a card shows, the ones answered by themselves included. */
export const daysOn = (card: EarlierCard): UnconfirmedDayRecordRow[] =>
  card.kind === "group" ? card.listed : card.days;

/** Nothing more will come of it, and nothing is left to press. */
export const isSettled = ({ status }: AnsweredDay): boolean =>
  status === "recorded" || status === "gone";

const dayCard = (day: UnconfirmedDayRecordRow, recorded: boolean): EarlierCard => ({
  kind: "day",
  key: day.id,
  days: [day],
  recorded,
});

function groupCard(
  key: string,
  days: UnconfirmedDayRecordRow[],
  held: HeldCard[],
  waiting: ReadonlySet<string>,
  opened: UnconfirmedDayRecordRow[] = [],
): GroupCard {
  const answered = held.flatMap(
    ({ days: [day], status, record, problem, inDoubt }): AnsweredDay[] => {
      if (day === undefined) return [];
      const gone = status === "failed" && !waiting.has(dayKey(day));
      return [{ day, status: gone ? "gone" : status, record, problem, inDoubt }];
    },
  );
  const listed = new Map(
    [...opened, ...days, ...answered.map(({ day }) => day)].map((day) => [dayKey(day), day]),
  );
  return {
    kind: "group",
    key,
    days,
    answered,
    listed: [...listed.values()].sort(byDate),
    waitsFor: null,
    height: Math.max(0, ...held.map((h) => h.height)),
  };
}

/**
 * F-4.6/GAP-2: a driver with several days waiting gets one card for them all.
 * A `Map`'s insertion order is a lease's own first appearance in the (already
 * oldest-first) list, so the cards come out oldest first with no separate sort.
 *
 * GAP-398: it stays that one card, however few days are left on it, once one
 * of them has been answered from it or while its sheet is open, and once it
 * has been on screen at all. A day card in its place would put a day's "Paid in
 * full" where the group's buttons were.
 */
function waitingCards(
  rows: UnconfirmedDayRecordRow[],
  answered: HeldCard[],
  open: OpenGroup | null,
  shownAsGroup: readonly string[],
  waiting: ReadonlySet<string>,
): EarlierCard[] {
  const byLease = new Map<string, UnconfirmedDayRecordRow[]>();
  for (const row of rows) {
    const days = byLease.get(row.dailyLeaseId);
    if (days) days.push(row);
    else byLease.set(row.dailyLeaseId, [row]);
  }
  const groups = new Set(answered.flatMap((h) => h.days.map((day) => day.dailyLeaseId)));
  if (open !== null) groups.add(open.dailyLeaseId);
  for (const leaseId of groups) if (!byLease.has(leaseId)) byLease.set(leaseId, []);
  const isGroup = (leaseId: string) => groups.has(leaseId) || shownAsGroup.includes(leaseId);
  return [...byLease].map(([leaseId, days]) => {
    const [only] = days;
    if (only !== undefined && days.length === 1 && !isGroup(leaseId)) return dayCard(only, false);
    return groupCard(
      leaseId,
      days,
      answered.filter((h) => h.days[0]?.dailyLeaseId === leaseId),
      waiting,
      open?.dailyLeaseId === leaseId ? open.days : [],
    );
  });
}

function heldCard(
  held: HeldCard,
  answeredBefore: HeldCard[],
  waiting: ReadonlySet<string>,
): EarlierCard[] {
  const [first] = held.days;
  if (first === undefined) return [];
  if (held.from !== "all") return [dayCard(first, held.status === "recorded")];
  if (held.status === "sending") return [groupCard(held.key, held.days, answeredBefore, waiting)];
  // A failed "Confirm all" is held only once its days have left the list, so
  // there is nothing left to press: the card says they are no longer waiting.
  const alone = answeredBefore.flatMap(({ record }) => record ?? []);
  return [
    {
      kind: "recorded-group",
      key: `recorded-${dayKey(first)}`,
      days: held.days,
      confirmed: held.bulk === null ? [] : [...alone, ...held.bulk.confirmed],
      height: held.height,
    },
  ];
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
 * - One day of a group, whatever became of it: on the group's card, not its own.
 *
 * `order` is the order on screen at the last tap. A day that was not on screen
 * then goes last, so it cannot push a button down either.
 */
export function earlierCards(
  rows: UnconfirmedDayRecordRow[],
  held: HeldCard[],
  order: string[],
  open: OpenGroup | null = null,
  shownAsGroup: readonly string[] = [],
): EarlierCard[] {
  const kept = releaseWaitingAgain(held, rows);
  const waiting = new Set(rows.map(dayKey));
  const all = kept.filter((h) => h.from === "all");
  const ownCard = new Set(kept.flatMap((h) => h.days.map(dayKey)));
  // A day of the same lease that arrives meanwhile was not sent. It waits for the
  // answer, because a second "Confirm all" here would take up the first one's write.
  const sentLeases = new Set(
    all.filter((h) => h.status === "sending").flatMap((h) => h.days.map((day) => day.dailyLeaseId)),
  );
  const inGroups = kept.filter((h) => h.from === "group");
  const among = (keys: string[]) =>
    inGroups.filter((h) => keys.includes(h.days.map(dayKey)[0] ?? ""));
  const spoken = new Set(all.flatMap((h) => among(h.after)));
  const unsaved = unsavedDays(kept, waiting);
  const cards = [
    ...waitingCards(
      rows.filter((row) => !ownCard.has(dayKey(row)) && !sentLeases.has(row.dailyLeaseId)),
      inGroups.filter((h) => !spoken.has(h)),
      open,
      // A lease whose "Confirm all" is over has its card. A later day is a new one.
      shownAsGroup.filter((leaseId) => !all.some((h) => h.days[0]?.dailyLeaseId === leaseId)),
      waiting,
    ).map((card) =>
      card.kind === "group"
        ? { ...card, waitsFor: unsaved.get(card.listed[0]?.dailyLeaseId ?? "") ?? null }
        : card,
    ),
    ...kept
      .filter((h) => !h.ofToday && h.from !== "group")
      .flatMap((h) => heldCard(h, among(h.after), waiting)),
  ];
  if (order.length === 0) return cards;
  const place = new Map(order.map((key, index) => [key, index]));
  const placeOf = (card: EarlierCard) =>
    Math.min(...daysOn(card).map((day) => place.get(dayKey(day)) ?? order.length));
  return cards.sort((a, b) => placeOf(a) - placeOf(b));
}

/**
 * By lease, the oldest day the server still has to be told about by itself.
 * "Confirm all" holds back until then (M-50). It names its days (GAP-262), so
 * it could not record this one; the hold keeps the lease to one write at a time.
 */
function unsavedDays(held: HeldCard[], waiting: ReadonlySet<string>): Map<string, string> {
  const unsaved = new Map<string, string>();
  for (const { from, status, days } of held) {
    const [day] = days;
    if (day === undefined || from === "all" || status === "recorded") continue;
    // One of today's is not on the list, and does not hold back the days before it.
    const awaited = from === "group" && status === "sending";
    if (!awaited && !waiting.has(dayKey(day))) continue;
    const before = unsaved.get(day.dailyLeaseId);
    if (before === undefined || day.businessDate < before) {
      unsaved.set(day.dailyLeaseId, day.businessDate);
    }
  }
  return unsaved;
}

/**
 * The leases that have had a group's card on screen, which they keep while
 * they wait. Once it has become the recorded card, a later day starts afresh.
 * Returns the same array when there is no change.
 */
export function leasesShownAsGroup(
  was: readonly string[],
  cards: EarlierCard[],
): readonly string[] {
  const over = new Set(
    cards.flatMap((card) => (card.kind === "recorded-group" ? [card.days[0]?.dailyLeaseId] : [])),
  );
  const now = cards.flatMap((card) => (card.kind === "group" ? [card.key] : []));
  const next = [...new Set([...was.filter((leaseId) => !over.has(leaseId)), ...now])];
  return next.length === was.length && next.every((leaseId) => was.includes(leaseId)) ? was : next;
}

/** Cards with nothing left to do on them. "Earlier days" shows this many more, so they use up no room for work. */
export const settledCount = (cards: EarlierCard[]): number =>
  cards.filter(
    (card) =>
      card.kind === "recorded-group" ||
      (card.kind === "day" && card.recorded) ||
      (card.kind === "group" && card.days.length === 0 && card.answered.every(isSettled)),
  ).length;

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
    if (h.status === "failed") return h.from === "all" ? [] : [h];
    const days = h.days.filter(still);
    if (days.length === 0) return [];
    const bulk = h.bulk === null ? null : { ...h.bulk, confirmed: h.bulk.confirmed.filter(still) };
    // Every day it had recorded is waiting again: it has nothing left to say.
    if (bulk?.confirmed.length === 0) return [];
    return [{ ...h, days, bulk }];
  });
  return next.length === held.length && next.every((h, i) => h === held[i]) ? held : next;
}
