import { businessToday, type BusinessDate } from "@fleetsettle/shared";
import type {
  ConfirmDaysBulkResponse,
  DayRecordResponse,
  UnconfirmedDayRecordRow,
} from "@fleetsettle/shared/schemas";
import { useQueryClient, type Mutation, type MutationCache } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { NoAnswerError } from "../../lib/api.js";
import { writeErrorMessage } from "../../lib/writeErrorMessage.js";
import {
  dayKey,
  daysWaitingAgain,
  daysOn,
  earlierCards,
  leasesShownAsGroup,
  openRecord,
  releaseWaitingAgain,
  type EarlierCard,
  type HeldCard,
  type OpenGroup,
} from "./earlierDays.js";

export const UNCONFIRMED_DAYS_KEY = ["day-record", "unconfirmed"];

interface Held {
  /** The business date of the last tap. */
  on: BusinessDate;
  cards: HeldCard[];
  order: string[];
  /** The group whose sheet is open (GAP-398). */
  open: OpenGroup | null;
}

/** What a tap leaves on its own write, so a Home opened again before the answer can hold the card. */
export interface Tap {
  card: HeldCard;
  order: string[];
}

export interface EarlierDays {
  cards: EarlierCard[];
  /** Cards of the day before that keep their place among today's: unanswered when the date changed. */
  heldFromToday: HeldCard[];
  /** Days still to do under "Earlier days". */
  waiting: number;
  /** At the tap: the card keeps its place, and its height, from here on. */
  onSending: (card: Tapped, height: number) => Tap;
  onFailed: (card: Tapped, error: Error) => void;
  onRecorded: (card: Tapped, answer: Answer) => Promise<void>;
  /** The lease whose group has its sheet open. */
  open: string | null;
  /** `null`: closed. */
  onOpen: (group: OpenGroup | null) => void;
}

type Answer = ConfirmDaysBulkResponse | DayRecordResponse;

/** What was tapped: a card of "Earlier days", one of today's, or one day of a group. */
export type Tapped = Pick<HeldCard, "key" | "days" | "from"> & { ofToday?: boolean };

const recordedAs = (from: HeldCard["from"], answer: Answer): Partial<HeldCard> => ({
  status: "recorded",
  ...(from === "all"
    ? { bulk: answer as ConfirmDaysBulkResponse }
    : { record: answer as DayRecordResponse }),
});
const failedFor = (error: Error): Partial<HeldCard> => ({
  status: "failed",
  problem: writeErrorMessage(error),
  inDoubt: error instanceof NoAnswerError,
});

/**
 * What is still held on `date`. A new date lets go of everything, unless an
 * answer is awaited: then nothing goes, or the card would leave from under the
 * finger as the answer lands. Today's cards are the exception. The new day's
 * take their places, except where the write itself is unanswered.
 *
 * An open sheet keeps everything as well: it is drawn by its group's card, and
 * would go with it from under the finger.
 */
function heldOn(date: BusinessDate, was: Held): Held {
  if (was.on === date) return was;
  if (was.open === null && !was.cards.some((h) => h.status === "sending")) {
    return { on: date, cards: [], order: [], open: null };
  }
  return turnedTo(date, was);
}

const turnedTo = (date: BusinessDate, was: Held): Held =>
  was.on === date
    ? was
    : { ...was, on: date, cards: was.cards.filter((h) => !h.ofToday || h.status === "sending") };

const tapOf = (mutation: Mutation): Tap | undefined =>
  (mutation.state.context as { held?: Tap } | undefined)?.held;

/** Taps from an earlier visit whose write is still unanswered, by the id of that write. */
function unansweredTaps(cache: MutationCache): Map<number, Tap> {
  const taps = new Map<number, Tap>();
  for (const mutation of cache.findAll({ status: "pending" })) {
    const tap = tapOf(mutation);
    if (tap !== undefined) taps.set(mutation.mutationId, tap);
  }
  return taps;
}

/**
 * M-50 (GAP-253). What ends a held card: leaving Home (this state goes with
 * the screen, and a business switch reloads the page), a new business date once
 * every answer is in, or the server listing the day as waiting again. A refetch
 * by itself does not.
 *
 * A card whose write is unanswered is the exception to the first: a Home
 * opened again takes it up, still sending, and settles it when the answer lands.
 */
export function useEarlierDays(
  today: BusinessDate,
  rows: UnconfirmedDayRecordRow[] | undefined,
): EarlierDays {
  const queryClient = useQueryClient();
  const [takenUp] = useState(() => unansweredTaps(queryClient.getMutationCache()));
  const [stored, setStored] = useState<Held>(() => {
    const taps = [...takenUp.values()];
    return {
      on: today,
      cards: taps.map(({ card }) => ({
        ...card,
        // Its place among today's cards went with the visit that ended before midnight.
        ofToday: card.ofToday && card.days[0]?.businessDate === today,
      })),
      order: taps.at(-1)?.order ?? [],
      open: null,
    };
  });
  const [groups, setGroups] = useState<readonly string[]>([]);
  const held = heldOn(today, stored);
  const cards = earlierCards(rows ?? [], held.cards, held.order, held.open, groups);
  const nowGroups = leasesShownAsGroup(groups, cards);
  if (nowGroups !== groups) setGroups(nowGroups);

  // The callbacks of a write sent by an earlier visit end in that visit's
  // state. Its answer reaches this one through the mutation itself.
  useEffect(() => {
    if (takenUp.size === 0) return;
    const cache = queryClient.getMutationCache();
    const settle = (mutation: Mutation) => {
      const tap = takenUp.get(mutation.mutationId);
      if (tap === undefined) return;
      const { status, data, error } = mutation.state;
      if (status === "error" && error !== null) {
        setStored(change(tap.card.key, failedFor(error)));
      }
      if (status === "success") {
        setStored(change(tap.card.key, recordedAs(tap.card.from, data as Answer)));
      }
    };
    // Answered between this screen's first render and now.
    cache.getAll().forEach(settle);
    return cache.subscribe((event) => {
      if (event.type === "updated") settle(event.mutation as Mutation);
    });
  }, [takenUp, queryClient]);

  // `earlierCards` already leaves these out; this forgets them for good, so a
  // day corrected elsewhere and recorded again there does not bring back an
  // old answer, and puts the list's word in place of the old answer the day's
  // own card would show, before that card reads the day afresh.
  useEffect(() => {
    if (rows === undefined) return;
    const again = daysWaitingAgain(stored.cards, rows);
    if (again.length === 0) return;
    setStored((was) => ({ ...was, cards: releaseWaitingAgain(was.cards, rows) }));
    for (const day of again) {
      const queryKey = ["day-record", day.dailyLeaseId, day.businessDate];
      queryClient.setQueryData<DayRecordResponse>(queryKey, openRecord(day));
      void queryClient.invalidateQueries({ queryKey });
    }
  }, [rows, stored.cards, queryClient]);

  const heldFromToday = held.cards.filter(
    (h) => h.ofToday && h.days.some((day) => day.businessDate !== today),
  );
  const elsewhere = new Set(heldFromToday.flatMap((h) => h.days.map(dayKey)));

  return {
    cards,
    // A recorded one the list has waiting again is let go of by the effect above.
    heldFromToday,
    waiting: (rows ?? []).filter((row) => !elsewhere.has(dayKey(row))).length,
    onSending: (card, height) => {
      const order = cards.flatMap((shown) => daysOn(shown).map(dayKey));
      const group = cards.find((shown) => shown.kind === "group" && shown.key === card.key);
      const tapped: HeldCard = {
        key: card.key,
        days: card.days,
        from: card.from,
        status: "sending",
        bulk: null,
        record: null,
        problem: null,
        inDoubt: false,
        after: group?.kind === "group" ? group.answered.map(({ day }) => dayKey(day)) : [],
        height,
        ofToday: card.ofToday ?? false,
      };
      // The date now, not the one this was drawn with: on a Home left open
      // past midnight this tap is what draws it again, and the cards on it
      // must not go at that moment.
      const on = businessToday();
      setStored((was) => ({
        on,
        open: was.open,
        cards: [
          ...turnedTo(on, heldOn(today, was)).cards.filter(
            (h) => h.status === "recorded" || !isTriedAgain(h, tapped),
          ),
          tapped,
        ],
        order,
      }));
      return { card: tapped, order };
    },
    onFailed: (card, error) => {
      setStored(change(card.key, failedFor(error)));
    },
    open: held.open?.dailyLeaseId ?? null,
    // As at a tap: the cards keep the order they have, so that an older day
    // arriving cannot put this one behind "Show all", its sheet with it; and on
    // a Home left open past midnight nothing goes at this moment.
    onOpen: (group) => {
      const on = businessToday();
      setStored((was) => ({
        ...turnedTo(on, heldOn(today, was)),
        open: group,
        order: cards.flatMap((shown) => daysOn(shown).map(dayKey)),
      }));
    },
    onRecorded: async (card, answer) => {
      // One of today's days is not on the list until midnight.
      const listed = card.days.some((day) => day.businessDate < businessToday());
      const reading = queryClient.isFetching({ queryKey: UNCONFIRMED_DAYS_KEY }) > 0;
      // A list already on its way may have been read before this write. Left
      // alone it would land after it and put the day back as waiting.
      if (listed) await queryClient.cancelQueries({ queryKey: UNCONFIRMED_DAYS_KEY });
      const recorded = new Set(card.days.map(dayKey));
      queryClient.setQueryData<UnconfirmedDayRecordRow[]>(UNCONFIRMED_DAYS_KEY, (list) =>
        list?.filter((row) => !recorded.has(dayKey(row))),
      );
      setStored(change(card.key, recordedAs(card.from, answer)));
      // The read given up above may have been bringing new days.
      if (listed && reading) void queryClient.invalidateQueries({ queryKey: UNCONFIRMED_DAYS_KEY });
    },
  };
}

/** The same card again, or a day out of a "Confirm all" that failed. */
const isTriedAgain = (held: HeldCard, tapped: HeldCard): boolean => {
  const days = new Set(tapped.days.map(dayKey));
  return (
    held.key === tapped.key ||
    (held.status === "failed" && held.days.some((day) => days.has(dayKey(day))))
  );
};

/** The card that is waiting for an answer, not one already recorded under the same key. */
const change =
  (key: string, to: Partial<HeldCard>) =>
  (was: Held): Held => {
    // Dated now, with the answer: a card must not go because its answer came after midnight.
    const held = turnedTo(businessToday(), was);
    return {
      ...held,
      cards: held.cards.map((h) =>
        h.key === key && h.status !== "recorded" ? { ...h, ...to } : h,
      ),
    };
  };
