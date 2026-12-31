import {
  notifyManager,
  QueryClientContext,
  type Query,
  type QueryClient,
} from "@tanstack/react-query";
import { useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import { ApiError } from "./api.js";
import { replacesData } from "./useQueryState.js";

export interface NotRefreshed {
  why: "signed-out" | "offline" | "failed";
  /** When the oldest of what is shown was read. Null if only the sign-in is in question. */
  readAt: number | null;
  /** It is being read again now. */
  trying: boolean;
}

/** On screen from an earlier read, because reading it again failed or is waiting for a connection. */
const isOld = ({ queryKey, state }: Query): boolean =>
  // Not the session: it is not something shown, and its age says nothing of what is.
  queryKey[0] !== "session" &&
  state.data !== undefined &&
  (state.fetchStatus === "paused" || (state.status === "error" && !replacesData(state.error)));

const isSignedOut = ({ state: { data, status, error } }: Query): boolean =>
  data !== undefined && status === "error" && error instanceof ApiError && error.status === 401;

function notRefreshed(queryClient: QueryClient): NotRefreshed | null {
  const shown = queryClient.getQueryCache().findAll({ type: "active" });
  const old = shown.filter(isOld);
  const signedOut = shown.some(isSignedOut);
  if (old.length === 0 && !signedOut) return null;
  const waiting = old.some(({ state }) => state.fetchStatus === "paused");
  return {
    why: signedOut ? "signed-out" : waiting ? "offline" : "failed",
    readAt: old.length === 0 ? null : Math.min(...old.map(({ state }) => state.dataUpdatedAt)),
    trying: old.some(({ state }) => state.fetchStatus === "fetching"),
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
export const readAgain = (queryClient: QueryClient): void => {
  void queryClient.refetchQueries({ type: "active", predicate: isOld });
};
