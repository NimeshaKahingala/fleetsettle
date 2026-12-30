import { MutationCache, QueryCache, QueryClient, type Query } from "@tanstack/react-query";
import { ApiError, NoAnswerError } from "./api.js";
import { checkForUpdate } from "./appUpdate.js";
import { currentVisit, isDialogOpen, noteSave, subscribeToPage } from "./entryOnScreen.js";
import { shouldRetryQuery } from "./queryRetry.js";
import { clearSelectedBusinessId } from "./storage.js";

/**
 * Any write can change a report, so every one that succeeds makes every report
 * already read out of date: here, once, rather than in each sheet (GAP-261
 * review: fifteen of them did not). It runs when the write finishes, wherever
 * the person is by then, and for one held back while offline when it is sent.
 * A report on screen is read again; the rest wait until they are opened.
 *
 * One being read at that moment is dropped first and asked for again. It may
 * have been asked for before the write, and the library by itself lets a first
 * read, or one whose screen has gone, finish and pass for a fresh one.
 */
async function markReportsStale(queryClient: QueryClient): Promise<void> {
  await queryClient.cancelQueries({ queryKey: ["reports"] });
  await queryClient.invalidateQueries({ queryKey: ["reports"] });
}

/**
 * Not the session: if that read failed, FirstRunGate would replace the app,
 * and with it the message that sent the person to look.
 */
const notSession = (query: Query): boolean => query.queryKey[0] !== "session";

/**
 * GAP-271: a write with no answer may have been saved, so everything read
 * before it is in doubt. Which reads it would have changed is known only to
 * each sheet's `onSuccess`, so all of them are read again.
 *
 * With a sheet open that waits until the sheet closes. The connection has just
 * failed, and a screen whose read fails puts an error in place of its content,
 * the open sheet and what was typed in it included.
 */
function refreshAfterNoAnswer(queryClient: QueryClient): () => void {
  let waiting = false;
  const refresh = () => {
    void queryClient.invalidateQueries({
      predicate: (query) => notSession(query) && query.queryKey[0] !== "reports",
    });
    void markReportsStale(queryClient);
  };
  return () => {
    if (!isDialogOpen()) {
      refresh();
      return;
    }
    void queryClient.invalidateQueries({ predicate: notSession, refetchType: "none" });
    if (waiting) return;
    waiting = true;
    const stop = subscribeToPage(() => {
      if (isDialogOpen()) return;
      stop();
      waiting = false;
      refresh();
    });
  };
}

// A11: a role change never invalidates a token — resolveMembership runs per
// request (api/src/queries/identity.ts), so the server side of a demotion is
// already live on the next call. The client's own stale copy of "what can I
// do" is `["session"]`'s cached role (`useMe()`/`<Can>`'s own source since
// Phase 2 — was `["me"]`, corrected here: that key stopped being populated
// the moment `FirstRunGate` moved onto `/api/session`, so this invalidation
// had been a silent no-op, found while extending this file for Phase 3, not
// something Phase 3 introduced), and nothing refetches it on its own;
// without this, a demoted user keeps seeing affordances they can no longer
// use until they happen to reload. One handler here covers every screen,
// rather than each mutation remembering to invalidate it on its own 403.
export function createAppQueryClient(): QueryClient {
  /** The screen each write was sent from (GAP-266). */
  const sentOn = new WeakMap<object, number>();
  const queryClient = new QueryClient({
    mutationCache: new MutationCache({
      onMutate: (_variables, mutation) => {
        sentOn.set(mutation, currentVisit());
      },
      // Not returned: a sheet closes on its write, never on a report being read again.
      onSuccess: (_data, _variables, _result, mutation) => {
        void markReportsStale(queryClient);
        noteSave(false, sentOn.get(mutation));
      },
      onError: (err, _variables, _result, mutation) => {
        if (err instanceof NoAnswerError) refreshInDoubt();
        if (!(err instanceof ApiError)) return;
        // GAP-274: this refusal sends the person to look at what was recorded,
        // and everything read since is missing it.
        if (err.code === "REQUEST_KEY_REUSED") {
          void queryClient.invalidateQueries({ predicate: notSession });
        }
        // GAP-266: a refused body may mean this tab is older than the server.
        // Not a claim that it is: it only looks for a new version now rather
        // than at the next hourly check.
        if (err.status !== 400) return;
        noteSave(true, sentOn.get(mutation));
        checkForUpdate();
      },
    }),
    queryCache: new QueryCache({
      onError: (err) => {
        if (err instanceof ApiError && err.status === 403) {
          void queryClient.invalidateQueries({ queryKey: ["session"] });
        }
        // IG §7.5 step 4b / decision 9: the server refuses to guess between
        // more than one membership when the client sends no header — this
        // should be rare (the client sends one whenever a selection exists),
        // but can happen, e.g. a stored selection that raced a revocation.
        // The stored choice is no longer trustworthy, so drop it and let
        // FirstRunGate re-resolve — its own re-render is what gives the
        // switcher a reason to open, never an error screen.
        if (err instanceof ApiError && err.code === "BUSINESS_NOT_SELECTED") {
          clearSelectedBusinessId();
          void queryClient.invalidateQueries({ queryKey: ["session"] });
        }
      },
    }),
    // GAP-101/UI §9.5: a 4xx is a decided answer, not a hiccup — without this,
    // QueryState's error branch sits behind ~7s of the default 3-attempt
    // backoff before isError ever turns true, on every read in the client.
    defaultOptions: { queries: { retry: shouldRetryQuery } },
  });
  const refreshInDoubt = refreshAfterNoAnswer(queryClient);
  return queryClient;
}
