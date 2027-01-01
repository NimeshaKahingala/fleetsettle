import {
  notifyManager,
  QueryClientContext,
  type Query,
  type QueryCache,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import { ApiError } from "./api.js";
import { oldReads } from "./oldReads.js";
import { replacesData } from "./useQueryState.js";

export interface NotRefreshed {
  /** `checking`: being asked for now, and nothing has failed; it is only taking long, or was asked for late. */
  why: "signed-out" | "offline" | "failed" | "checking";
  /** When the oldest of what is shown was read. Null if only the sign-in is in question. */
  readAt: number | null;
  /** It is being read again now. */
  trying: boolean;
}

/**
 * The read whose figures are on screen in place of one that has none yet: the
 * last day's list while the new day's is read, or one named by the query itself
 * in `meta.standIn`, which goes on being shown if the read fails.
 */
function standIn(cache: QueryCache, query: Query): Query | undefined {
  const named = query.meta?.["standIn"] as QueryKey | undefined;
  if (named !== undefined) return cache.find({ queryKey: named, exact: true });
  const shown: unknown = query.observers
    .map((observer) => observer.getCurrentResult())
    .find(({ isPlaceholderData }) => isPlaceholderData)?.data;
  return shown === undefined
    ? undefined
    : cache.getAll().find(({ state }) => state.data === shown && state.dataUpdatedAt > 0);
}

/** When what is on screen for this read was read, if that is too long ago to pass for now. Otherwise null. */
function oldSince(cache: QueryCache, query: Query): number | null {
  if (!oldReads(cache).isOld(query)) return null;
  const { state } = query.state.data === undefined ? (standIn(cache, query) ?? query) : query;
  return state.data === undefined ? null : state.dataUpdatedAt;
}

const isSignedOut = ({ state: { data, status, error } }: Query): boolean =>
  data !== undefined && status === "error" && error instanceof ApiError && error.status === 401;

/** What is on screen or, given their keys, just those reads. */
function readsOf(cache: QueryCache, keys: readonly QueryKey[] | undefined): Query[] {
  if (keys !== undefined) {
    return keys.flatMap((queryKey) => cache.find({ queryKey, exact: true }) ?? []);
  }
  return cache.findAll({ type: "active" });
}

function oldOnes(cache: QueryCache, keys: readonly QueryKey[] | undefined): Query[] {
  return readsOf(cache, keys).filter(
    (query) =>
      oldSince(cache, query) !== null &&
      // On a screen: not the session, which is not something shown, nor what an answer has replaced.
      (keys !== undefined || (query.queryKey[0] !== "session" && !replacesData(query.state.error))),
  );
}

function notRefreshed(
  cache: QueryCache,
  keys: readonly QueryKey[] | undefined,
): NotRefreshed | null {
  const { isOverdue } = oldReads(cache);
  const old = oldOnes(cache, keys);
  const signedOut = readsOf(cache, keys).some(isSignedOut);
  if (old.length === 0 && !signedOut) return null;
  const inFlight = old.filter((q) => q.state.fetchStatus === "fetching" && !isOverdue(q));
  const why = signedOut
    ? "signed-out"
    : old.some(({ state }) => state.fetchStatus === "paused")
      ? "offline"
      : old.every((query) => inFlight.includes(query) && query.state.status !== "error")
        ? "checking"
        : "failed";
  return {
    why,
    readAt:
      old.length === 0
        ? null
        : Math.min(...old.map((query) => oldSince(cache, query)).filter((at) => at !== null)),
    trying: inFlight.length > 0,
  };
}

/**
 * M-28 (GAP-321): whether something is from an earlier read that could not be
 * made again. Of the reads named, or of every one on screen, so that a new
 * screen is covered without saying so. Null without a query client, as in a
 * primitive's own tests.
 */
export function useNotRefreshed(keys?: readonly QueryKey[]): NotRefreshed | null {
  const cache = useContext(QueryClientContext)?.getQueryCache();
  const subscribe = useCallback(
    (listener: () => void) => {
      if (cache === undefined) return () => undefined;
      // First, so that it has heard of a change before the listener asks.
      oldReads(cache);
      // Batched: the cache also speaks while a screen is being drawn.
      return cache.subscribe(notifyManager.batchCalls(listener));
    },
    [cache],
  );
  // As words, so that an unchanged answer is the same one.
  const now = useSyncExternalStore(subscribe, () =>
    cache === undefined ? "null" : JSON.stringify(notRefreshed(cache, keys)),
  );
  return useMemo(() => JSON.parse(now) as NotRefreshed | null, [now]);
}

/**
 * Asks again for what is old. Not for one that is being asked for already and
 * has not failed: starting it over would put the answer further off. Unless it
 * has had its time, and then it is given up.
 */
export async function readAgain(
  queryClient: QueryClient,
  keys?: readonly QueryKey[],
): Promise<void> {
  const cache = queryClient.getQueryCache();
  const { isOverdue } = oldReads(cache);
  const ask = new Set(
    oldOnes(cache, keys).filter(
      (query) =>
        query.state.fetchStatus !== "fetching" ||
        query.state.fetchFailureCount > 0 ||
        isOverdue(query),
    ),
  );
  const isAsked = (query: Query) => ask.has(query);
  // One with nothing read yet would otherwise go on waiting for its first request.
  await queryClient.cancelQueries({ predicate: isAsked });
  await queryClient.refetchQueries({ predicate: isAsked });
}

/** M-51: figures may be handed over unless they could not be read again, which a file would not say. With no connection they are the newest there are. */
export const mayHandOver = (note: NotRefreshed | null): boolean =>
  note === null || note.why === "offline";
