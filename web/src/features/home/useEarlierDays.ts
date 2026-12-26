import { businessToday, type BusinessDate } from "@fleetsettle/shared";
import type {
  ConfirmDaysBulkResponse,
  DayRecordResponse,
  UnconfirmedDayRecordRow,
} from "@fleetsettle/shared/schemas";
import { useQueryClient, type Mutation, type MutationCache } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  dayKey,
  daysWaitingAgain,
  earlierCards,
  releaseWaitingAgain,
  type EarlierCard,
  type HeldCard,
} from "./earlierDays.js";

export const UNCONFIRMED_DAYS_KEY = ["day-record", "unconfirmed"];

interface Held {
  /** The business date of the last tap. */
  on: BusinessDate;
  cards: HeldCard[];
  order: string[];
}

/** What a tap leaves on its own write, so a Home opened again before the answer can hold the card. */
export interface Tap {
  card: HeldCard;
  order: string[];
}

export interface EarlierDays {
  cards: EarlierCard[];
  /** At the tap: the card keeps its place, and its height, from here on. */
  onSending: (card: EarlierCard, height: number) => Tap;
  onFailed: (card: EarlierCard) => void;
  /** `bulk` is the server's answer to "Confirm all"; `null` for a single day. */
  onRecorded: (card: EarlierCard, bulk: ConfirmDaysBulkResponse | null) => Promise<void>;
}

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
 * the screen, and a business switch reloads the page), a new business date, or
 * the server listing the day as waiting again. A refetch by itself does not.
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
    return { on: today, cards: taps.map((tap) => tap.card), order: taps.at(-1)?.order ?? [] };
  });
  const held: Held = stored.on === today ? stored : { on: today, cards: [], order: [] };
  const cards = earlierCards(rows ?? [], held.cards, held.order);

  // The callbacks of a write sent by an earlier visit end in that visit's
  // state. Its answer reaches this one through the mutation itself.
  useEffect(() => {
    if (takenUp.size === 0) return;
    const cache = queryClient.getMutationCache();
    const settle = (mutation: Mutation) => {
      const tap = takenUp.get(mutation.mutationId);
      if (tap === undefined) return;
      const { status, data } = mutation.state;
      if (status === "error") setStored(change(tap.card.key, { status: "failed" }));
      if (status === "success") {
        const bulk = tap.card.days.length > 1 ? (data as ConfirmDaysBulkResponse) : null;
        setStored(change(tap.card.key, { status: "recorded", bulk }));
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
      queryClient.setQueryData<DayRecordResponse>(queryKey, {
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
      void queryClient.invalidateQueries({ queryKey });
    }
  }, [rows, stored.cards, queryClient]);

  return {
    cards,
    onSending: (card, height) => {
      const order = cards.flatMap((shown) => shown.days.map(dayKey));
      const tapped: HeldCard = {
        key: card.key,
        days: card.days,
        status: "sending",
        bulk: null,
        height,
      };
      // The date now, not the one this was drawn with: on a Home left open
      // past midnight this tap is what draws it again, and the cards on it
      // must not go at that moment.
      const on = businessToday();
      setStored((was) => ({
        on,
        cards: [
          ...(was.on === today ? was.cards : []).filter(
            (h) => h.key !== card.key || h.status === "recorded",
          ),
          tapped,
        ],
        order,
      }));
      return { card: tapped, order };
    },
    onFailed: (card) => {
      setStored(change(card.key, { status: "failed" }));
    },
    onRecorded: async (card, bulk) => {
      // A list already on its way may have been read before this write. Left
      // alone it would land after it and put the day back as waiting.
      await queryClient.cancelQueries({ queryKey: UNCONFIRMED_DAYS_KEY });
      // "Confirm all" records every waiting day of the lease, not only those shown.
      const recorded = new Set(card.days.map(dayKey));
      const leases = new Set(bulk === null ? [] : card.days.map((day) => day.dailyLeaseId));
      queryClient.setQueryData<UnconfirmedDayRecordRow[]>(UNCONFIRMED_DAYS_KEY, (list) =>
        list?.filter((row) => !recorded.has(dayKey(row)) && !leases.has(row.dailyLeaseId)),
      );
      setStored(change(card.key, { status: "recorded", bulk }));
    },
  };
}

/** The card that is waiting for an answer, not one already recorded under the same key. */
const change =
  (key: string, to: Partial<HeldCard>) =>
  (was: Held): Held => ({
    ...was,
    cards: was.cards.map((h) => (h.key === key && h.status !== "recorded" ? { ...h, ...to } : h)),
  });
