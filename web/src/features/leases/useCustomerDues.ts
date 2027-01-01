import type { LeaseObligationRow } from "@fleetsettle/shared/schemas";
import { focusManager, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useApi } from "../../lib/ApiContext.js";
import { useQueryState } from "../../lib/useQueryState.js";

/** Counts openings of the sheet, returns to the app and writes that ended, so that a read of the dues can be placed before or after each. */
interface Clock {
  tick: () => number;
  /** When a write last ended, saved or not: one whose answer was lost may still have been saved. */
  lastWrite: () => number;
  subscribe: (listener: () => void) => () => void;
}

const clocks = new WeakMap<QueryClient, Clock>();

/** One per query client, and never dropped: a write may end on a screen that has no sheet. */
function clockOf(queryClient: QueryClient): Clock {
  const known = clocks.get(queryClient);
  if (known !== undefined) return known;

  let now = 0;
  let lastWrite = 0;
  const listeners = new Set<() => void>();
  const clock: Clock = {
    tick: () => (now += 1),
    lastWrite: () => lastWrite,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  queryClient.getMutationCache().subscribe((event) => {
    if (event.type !== "updated") return;
    if (event.action.type !== "success" && event.action.type !== "error") return;
    lastWrite = clock.tick();
    for (const listener of listeners) listener();
  });
  clocks.set(queryClient, clock);
  return clock;
}

/** The newest list read for this customer, and the moment its read was asked for. */
function newestRead(queryClient: QueryClient, customerId: string) {
  let newest: { at: number; rows: LeaseObligationRow[] } | undefined;
  for (const [key, rows] of queryClient.getQueriesData<LeaseObligationRow[]>({
    queryKey: ["dues-to-pay", customerId],
  })) {
    const at = key[2] as number;
    if (rows !== undefined && (newest === undefined || at > newest.at)) newest = { at, rows };
  }
  return newest;
}

/**
 * Every open due of one customer, oldest first: the list the server pays off,
 * read through the same query (GAP-263).
 *
 * `dues` is only ever a list whose read started after this opening of the sheet,
 * after the last write this client knows of (GAP-290) and after the person last
 * came back to the app with the sheet open (GAP-319). That holds because the
 * moment is part of the query's key: each of them asks for a list under a key nothing has used before, so a list already held,
 * or a read already on its way, cannot answer for it. Marking one key out of
 * date does not do this: TanStack Query lets a first read in flight finish and
 * pass for the new one. (`queryClient.ts` cancels its reads for that reason.)
 *
 * Offline no new read can start. Then the newest list serves, so a payment can
 * still be held, unless a write has ended since. That is why it is also read
 * once before the sheet is opened, and why no list is dropped while the page is
 * open: one that serves is no longer the query being watched.
 */
export function useCustomerDues(customerId: string, open: boolean) {
  const api = useApi();
  const queryClient = useQueryClient();
  const clock = clockOf(queryClient);
  const lastWrite = useSyncExternalStore(clock.subscribe, clock.lastWrite);

  // Set while rendering, not in an effect: nothing is drawn, and no effect
  // runs, with the new opening beside the old one's dues.
  const [opening, setOpening] = useState(() => ({ open, at: open ? clock.tick() : 0 }));
  if (opening.open !== open) setOpening({ open, at: open ? clock.tick() : opening.at });

  const [returnedAt, setReturnedAt] = useState(0);
  const query = useQuery({
    queryKey: ["dues-to-pay", customerId, Math.max(opening.at, lastWrite, returnedAt)],
    queryFn: () => api.get<LeaseObligationRow[]>(`/api/customer/${customerId}/obligation`),
    staleTime: Infinity,
    gcTime: Infinity,
  });
  useEffect(() => {
    if (!open) return;
    return focusManager.subscribe((isBack) => {
      if (isBack) setReturnedAt(clock.tick());
    });
  }, [open, clock]);
  // A payment is not split over dues that may since have been paid (M-57).
  const state = useQueryState(query, { latestOnly: true });
  const newest = newestRead(queryClient, customerId);

  let dues: LeaseObligationRow[] | undefined;
  if (state.kind === "ready" && !query.isFetching) dues = state.data;
  else if (query.isPaused && newest !== undefined && newest.at >= lastWrite) dues = newest.rows;

  return {
    dues,
    failure: dues === undefined && state.kind === "error" && !query.isFetching ? state : null,
    /** Names this opening of the sheet. */
    opening: opening.at,
    /** The moment now, to compare with `readAt`. */
    tick: clock.tick,
    /** When the newest list was asked for: before every opening and write counted later. */
    readAt: newest?.at ?? 0,
  };
}
