import type { Query, QueryCache } from "@tanstack/react-query";
import { replacesData } from "./useQueryState.js";

/** How long a read may take before what is on screen meanwhile is called old. */
export const SLOW_READ_MS = 10_000;
/** And before it is given up: a request has no time limit of its own. */
export const OVERDUE_MS = 30_000;

export interface OldReads {
  /** It could not be read again when it was asked for, and has not been since. */
  isOld: (query: Query) => boolean;
  /** Its request has had long enough, and may never be answered. */
  isOverdue: (query: Query) => boolean;
}

const kept = new WeakMap<QueryCache, OldReads>();

const gotNoAnswer = ({ state: { status, error, fetchStatus } }: Query): boolean =>
  fetchStatus === "paused" || (status === "error" && !replacesData(error));

/**
 * M-28: which reads are old. **Once old, a read stays old until it is made**:
 * not until it is asked for again, given up, or the connection is back, all of
 * which put the library's own status right with nothing read. So the fact is
 * kept here, one for each query key, and only an answer takes it away.
 *
 * Kept from the first call for a cache for as long as the cache lives, so that
 * a sheet closed and opened again finds it.
 */
export function oldReads(cache: QueryCache): OldReads {
  const known = kept.get(cache);
  if (known !== undefined) return known;

  const old = new Set<string>();
  const overdue = new Set<string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>[]>();

  const stop = ({ queryHash }: Query) => {
    timers.get(queryHash)?.forEach(clearTimeout);
    timers.delete(queryHash);
    overdue.delete(queryHash);
  };
  const start = (query: Query) => {
    stop(query);
    const after = (ms: number, note: Set<string>) =>
      setTimeout(() => {
        note.add(query.queryHash);
        // Nothing in the query has changed, so those who watch it are told by hand.
        cache.notify({ type: "observerResultsUpdated", query });
      }, ms);
    timers.set(query.queryHash, [after(SLOW_READ_MS, old), after(OVERDUE_MS, overdue)]);
  };

  for (const query of cache.getAll()) {
    if (gotNoAnswer(query)) old.add(query.queryHash);
    if (query.state.fetchStatus === "fetching") start(query);
  }
  cache.subscribe((event) => {
    const query = event.query as Query;
    if (event.type === "removed") {
      stop(query);
      old.delete(query.queryHash);
    }
    if (event.type !== "updated") return;
    const { action } = event;
    if (query.state.fetchStatus !== "fetching") stop(query);
    else if (action.type === "fetch" || action.type === "continue") start(query);
    // `manual` is what a save put there itself (`setQueryData`), which is not a read.
    if (action.type === "success" && action.manual !== true) old.delete(query.queryHash);
    if (gotNoAnswer(query)) old.add(query.queryHash);
  });

  const reads: OldReads = {
    isOld: ({ queryHash }) => old.has(queryHash),
    isOverdue: ({ queryHash }) => overdue.has(queryHash),
  };
  kept.set(cache, reads);
  return reads;
}
