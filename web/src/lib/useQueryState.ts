import type { UseQueryResult } from "@tanstack/react-query";
import { ApiError } from "./api.js";

/**
 * M-28: an answer about the record itself, that it is not there or not this
 * person's to see. Anything else only says that it could not be read just now.
 */
export const replacesData = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 403 || error.status === 404);

/**
 * UI §6.4/M-28 (GAP-101): the state a single read is actually in — four
 * outcomes, not TanStack Query's own three. **`idle` is distinct from
 * `pending`**: a query built with `enabled: false` sits in
 * `isPending: true, fetchStatus: "idle"` forever, and a naive
 * `isPending ? <Loading/> : …` would spin on a read that was never asked —
 * reproducing GAP-101 in the twenty-three call sites that use `enabled`.
 */
export type QueryState<T> =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "error"; error: unknown; retry: () => void }
  | { kind: "ready"; data: T };

/**
 * M-28 (GAP-321): a read that worked once and then fails is still `ready`, with
 * what it last read. `NotRefreshed` says on every screen that it is old, and
 * from when; a caller has nothing to add.
 *
 * `latestOnly` is for what must not be acted on once it is old: then a failed
 * re-read is an error even with data in hand.
 */
export function stateOfQuery<T>(
  query: UseQueryResult<T>,
  { latestOnly = false }: { latestOnly?: boolean } = {},
): QueryState<T> {
  if (query.isError && (latestOnly || query.data === undefined || replacesData(query.error))) {
    return {
      kind: "error",
      error: query.error,
      retry: () => {
        void query.refetch();
      },
    };
  }
  if (query.isPending) {
    return query.fetchStatus === "idle" ? { kind: "idle" } : { kind: "pending" };
  }
  return { kind: "ready", data: query.data as T };
}

/** `stateOfQuery` for the one read of a component; the other is for a list of them. */
export const useQueryState = stateOfQuery;

type CombinedQueryState =
  { kind: "idle" } | { kind: "pending" } | { kind: "error"; retry: () => void } | { kind: "ready" };

/**
 * Resolves several reads into one outcome for a screen that needs all of
 * them: **error beats pending beats idle beats ready**. A screen with one
 * read that failed and never worked has already failed regardless of what else is in flight — GAP-
 * 101's `HomeScreen` instance ran six queries and let a single failure hide
 * behind five that were still loading. `retry` refetches every failed
 * member, not just the first.
 */
export function combineQueryStates(...states: QueryState<unknown>[]): CombinedQueryState {
  const errors = states.filter(
    (s): s is Extract<QueryState<unknown>, { kind: "error" }> => s.kind === "error",
  );
  if (errors.length > 0) {
    return {
      kind: "error",
      retry: () => {
        for (const e of errors) e.retry();
      },
    };
  }
  if (states.some((s) => s.kind === "pending")) return { kind: "pending" };
  if (states.some((s) => s.kind === "idle")) return { kind: "idle" };
  return { kind: "ready" };
}
