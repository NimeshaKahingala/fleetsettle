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
import { isSlow } from "./slowReads.js";
import { replacesData } from "./useQueryState.js";

export interface NotRefreshed {
  why: "signed-out" | "offline" | "failed";
  /** When the oldest of what is shown was read. Null if only the sign-in is in question. */
  readAt: number | null;
  /** It is being read again now. */
  trying: boolean;
  /** All that is old is shown beside the form, such as who did what before: nothing saved could come from it. */
  besideOnly: boolean;
}

/** `meta: { beside: true }` on every use of the read that is on screen. */
const isBeside = (query: Query): boolean =>
  query.observers.every(({ options }) => options.meta?.["beside"] === true);

/** It was asked for and did not come: it failed, waits for a connection, or is taking too long. */
const didNotCome = (query: Query): boolean =>
  query.state.fetchStatus === "paused" ||
  isSlow(query) ||
  (query.state.status === "error" && !replacesData(query.state.error));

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
  // Not the session: it is not something shown, and its age says nothing of what is.
  if (query.queryKey[0] === "session" || !didNotCome(query)) return null;
  const { state } = query.state.data === undefined ? (standIn(cache, query) ?? query) : query;
  return state.data === undefined ? null : state.dataUpdatedAt;
}

const isSignedOut = ({ state: { data, status, error } }: Query): boolean =>
  data !== undefined && status === "error" && error instanceof ApiError && error.status === 401;

function notRefreshed(queryClient: QueryClient): NotRefreshed | null {
  const cache = queryClient.getQueryCache();
  const shown = cache.findAll({ type: "active" });
  const since = shown.map((query) => oldSince(cache, query));
  const old = shown.filter((_, i) => since[i] !== null);
  const signedOut = shown.some(isSignedOut);
  if (old.length === 0 && !signedOut) return null;
  const waiting = old.some(({ state }) => state.fetchStatus === "paused");
  return {
    why: signedOut ? "signed-out" : waiting ? "offline" : "failed",
    readAt: old.length === 0 ? null : Math.min(...since.filter((at) => at !== null)),
    trying: old.some((query) => query.state.fetchStatus === "fetching" && !isSlow(query)),
    besideOnly: !signedOut && old.every(isBeside),
  };
}

/**
 * M-28 (GAP-321): whether anything on screen is from an earlier read that could
 * not be made again. Asked of every read on screen at once, so that a new
 * screen is covered without saying so. Null without a query client, as in a
 * primitive's own tests.
 */
export function useNotRefreshed(): NotRefreshed | null {
  const queryClient = useContext(QueryClientContext);
  const subscribe = useCallback(
    (listener: () => void) =>
      // Batched: the cache also speaks while a screen is being drawn.
      queryClient?.getQueryCache().subscribe(notifyManager.batchCalls(listener)) ??
      (() => undefined),
    [queryClient],
  );
  // As words, so that an unchanged answer is the same one.
  const now = useSyncExternalStore(subscribe, () =>
    queryClient === undefined ? "null" : JSON.stringify(notRefreshed(queryClient)),
  );
  return useMemo(() => JSON.parse(now) as NotRefreshed | null, [now]);
}

/** Reads again everything on screen that is from an earlier read. */
export async function readAgain(queryClient: QueryClient): Promise<void> {
  const cache = queryClient.getQueryCache();
  const old = new Set(
    cache.findAll({ type: "active" }).filter((query) => oldSince(cache, query) !== null),
  );
  // One that never came is given up first, or asking again would wait for it.
  await queryClient.cancelQueries({ predicate: isSlow });
  await queryClient.refetchQueries({ predicate: (query) => old.has(query) });
}

/** M-51: figures may be handed over unless they could not be read again, which a file would not say. With no connection they are the newest there are. */
export const mayHandOver = (note: NotRefreshed | null): boolean =>
  note === null || note.why === "offline";
