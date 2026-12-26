import type { BusinessDate } from "@fleetsettle/shared";
import type { ConfirmDaysBulkResponse, UnconfirmedDayRecordRow } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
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
  /** The business date these were tapped on. */
  on: BusinessDate;
  cards: HeldCard[];
  order: string[];
}

export interface EarlierDays {
  cards: EarlierCard[];
  /** At the tap: the card keeps its place, and its height, from here on. */
  onSending: (card: EarlierCard, height?: number) => void;
  onFailed: (card: EarlierCard) => void;
  /** `bulk` is the server's answer to "Confirm all"; `null` for a single day. */
  onRecorded: (card: EarlierCard, bulk: ConfirmDaysBulkResponse | null) => Promise<void>;
}

/**
 * M-50 (GAP-253). What ends a held card: leaving Home (this state goes with
 * the screen, and a business switch reloads the page), a new business date, or
 * the server listing the day as waiting again. A refetch by itself does not.
 */
export function useEarlierDays(
  today: BusinessDate,
  rows: UnconfirmedDayRecordRow[] | undefined,
): EarlierDays {
  const queryClient = useQueryClient();
  const [stored, setStored] = useState<Held>({ on: today, cards: [], order: [] });
  const held: Held = stored.on === today ? stored : { on: today, cards: [], order: [] };
  const cards = earlierCards(rows ?? [], held.cards, held.order);

  // `earlierCards` already leaves these out; this forgets them for good, so a
  // day corrected elsewhere and recorded again there does not bring back an
  // old answer, and has the day's own card read the day afresh.
  useEffect(() => {
    if (rows === undefined) return;
    const again = daysWaitingAgain(stored.cards, rows);
    if (again.length === 0) return;
    setStored((was) => ({ ...was, cards: releaseWaitingAgain(was.cards, rows) }));
    for (const day of again) {
      void queryClient.invalidateQueries({
        queryKey: ["day-record", day.dailyLeaseId, day.businessDate],
      });
    }
  }, [rows, stored.cards, queryClient]);

  const update = (key: string, change: Partial<HeldCard>) => {
    setStored((was) => ({
      ...was,
      cards: was.cards.map((h) =>
        h.key === key && h.status !== "recorded" ? { ...h, ...change } : h,
      ),
    }));
  };

  return {
    cards,
    onSending: (card, height = 0) => {
      const order = cards.flatMap((shown) => shown.days.map(dayKey));
      setStored((was) => ({
        on: today,
        cards: [
          ...(was.on === today ? was.cards : []).filter(
            (h) => h.key !== card.key || h.status === "recorded",
          ),
          { key: card.key, days: card.days, status: "sending", bulk: null, height },
        ],
        order,
      }));
    },
    onFailed: (card) => {
      update(card.key, { status: "failed" });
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
      update(card.key, { status: "recorded", bulk });
    },
  };
}
