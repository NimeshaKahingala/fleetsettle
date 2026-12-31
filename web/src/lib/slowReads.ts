import type { Query, QueryClient } from "@tanstack/react-query";

/** How long a read may take before what is on screen meanwhile is called old. */
export const SLOW_READ_MS = 10_000;

const slow = new WeakSet<Query>();

/** It has been waited for longer than that, and may never come: a request has no time limit of its own. */
export const isSlow = (query: Query): boolean => slow.has(query);

/** Called once for a query client. */
export function watchSlowReads(queryClient: QueryClient): void {
  const cache = queryClient.getQueryCache();
  const timers = new WeakMap<Query, ReturnType<typeof setTimeout>>();
  const stop = (query: Query) => {
    clearTimeout(timers.get(query));
    slow.delete(query);
  };
  cache.subscribe((event) => {
    const { type } = event;
    const query = event.query as Query;
    if (type === "removed") stop(query);
    if (type !== "updated") return;
    if (query.state.fetchStatus === "idle") stop(query);
    if (event.action.type !== "fetch") return;
    stop(query);
    timers.set(
      query,
      setTimeout(() => {
        slow.add(query);
        // Nothing in the query has changed, so those who watch it are told by hand.
        cache.notify({ type: "observerResultsUpdated", query });
      }, SLOW_READ_MS),
    );
  });
}
