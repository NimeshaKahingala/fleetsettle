import { MutationCache, QueryCache, QueryClient, type Query } from "@tanstack/react-query";
import { ApiError, isFromApi, NoAnswerError } from "./api.js";
import { checkForUpdate } from "./appUpdate.js";
import { currentVisit, isDialogOpen, noteSave, whenNoDialog } from "./entryOnScreen.js";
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

const FIRST_ASK_MS = 1_000;
const SLOWEST_ASK_MS = 30_000;
const ASK_TIMEOUT_MS = 10_000;

/**
 * GAP-271: a write with no answer may have been saved, so everything read
 * before it is in doubt. Which reads it would have changed is known only to
 * each sheet's `onSuccess`, so all of them are read again.
 *
 * Not at once. The connection has just failed, and a screen whose read fails
 * puts an error in place of its content: the form that was filled in, or the
 * message that this may have been saved. So the server is first asked, quietly
 * and with one small request at a time, until it answers: soon, then less and
 * less often, and whenever the browser says the connection or the person is
 * back. Only then is anything on screen read.
 *
 * Nor behind an open sheet, whose choices may come from those reads: there it
 * starts when the sheet has closed.
 *
 * If the connection goes again meanwhile, or the sign-in runs out, a screen
 * keeps what it was showing and the asking starts over.
 */
function rereadWhenAnswered(queryClient: QueryClient, ask: () => Promise<unknown>): () => void {
  let running = false;
  /** A write was lost since the last time everything was read again. */
  let inDoubt = false;

  /**
   * The API's own 500 is an answer: that read shows its error, as it would
   * have without a lost save, rather than an old figure with nothing to say so.
   *
   * A 401 is not. Every read would get one, and "You've been signed out" would
   * take the place of the entry and of the message that it may have been saved.
   * The token may yet be renewed; if not, the next thing the person opens says so.
   */
  const saidNo = (err: unknown) => isFromApi(err) && err.status !== 401;

  const answered = async (): Promise<boolean> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooLong = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("no answer")), ASK_TIMEOUT_MS);
    });
    try {
      await Promise.race([ask(), tooLong]);
      return true;
    } catch (err) {
      return saidNo(err);
    } finally {
      clearTimeout(timer);
    }
  };

  /** Until `ms` have passed, or the connection or the person comes back. */
  const pause = (ms: number) =>
    new Promise<void>((resolve) => {
      const done = () => {
        if (document.visibilityState === "hidden" || !navigator.onLine) return;
        clearInterval(timer);
        window.removeEventListener("online", done);
        document.removeEventListener("visibilitychange", done);
        resolve();
      };
      const timer = setInterval(done, ms);
      window.addEventListener("online", done);
      document.addEventListener("visibilitychange", done);
    });
  const noDialog = () => new Promise<void>((resolve) => whenNoDialog(resolve));

  /** False if a read of it got no answer, and what was on screen before was put back. */
  const reread = async (): Promise<boolean> => {
    const cache = queryClient.getQueryCache();
    const shown = new Set<unknown>(
      cache
        .findAll({ type: "active", predicate: notSession })
        .filter((query) => query.state.status === "success"),
    );
    let complete = true;
    const stop = cache.subscribe((event) => {
      if (event.type !== "updated" || event.action.type !== "error") return;
      if (!shown.has(event.query) || saidNo(event.action.error)) return;
      complete = false;
      event.query.setState({ status: "success", error: null, isInvalidated: true });
    });
    await Promise.all([
      queryClient.invalidateQueries({
        predicate: (query) => notSession(query) && query.queryKey[0] !== "reports",
      }),
      markReportsStale(queryClient),
    ]);
    stop();
    return complete;
  };

  const run = async () => {
    let wait = FIRST_ASK_MS;
    for (;;) {
      await noDialog();
      await pause(wait);
      if (isDialogOpen()) continue;
      if ((await answered()) && !isDialogOpen()) {
        inDoubt = false;
        if ((await reread()) && !inDoubt) break;
      }
      wait = Math.min(wait * 2, SLOWEST_ASK_MS);
    }
    running = false;
  };

  return () => {
    // For a screen opened before then: it reads for itself.
    void queryClient.invalidateQueries({ predicate: notSession, refetchType: "none" });
    inDoubt = true;
    if (running) return;
    running = true;
    void run();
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
/** `ask` is a small read whose only use is to learn whether the server can be reached. */
export function createAppQueryClient(ask: () => Promise<unknown>): QueryClient {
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
        if (err instanceof NoAnswerError) rereadInDoubt();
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
  const rereadInDoubt = rereadWhenAnswered(queryClient, ask);
  return queryClient;
}
