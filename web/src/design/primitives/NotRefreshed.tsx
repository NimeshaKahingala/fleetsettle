import {
  QueryClientContext,
  useQueryClient,
  type Mutation,
  type QueryKey,
} from "@tanstack/react-query";
import { CircleAlert } from "lucide-react";
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { useAuthActions } from "../../lib/AuthActionsContext.js";
import { cn } from "../../lib/cn.js";
import { entryOnScreen, subscribeToPage, workOnScreen } from "../../lib/entryOnScreen.js";
import { formatTimestamp } from "../../lib/formatTimestamp.js";
import {
  readAgain,
  useNotRefreshed,
  type NotRefreshed as Note,
} from "../../lib/useNotRefreshed.js";
import { useSavesHeld } from "../../lib/savesHeld.js";
import { setCover, type Cover } from "../../lib/signedOutCover.js";
import { useTapGuard } from "../../lib/useTapGuard.js";
import { Button } from "./Button.js";

const WHY: Record<Note["why"], string> = {
  "signed-out": "You've been signed out.",
  offline: "No connection.",
  failed: "Couldn't refresh.",
  checking: "Checking the latest figure…",
};

export const wordsOf = ({ why, readAt }: Note): string =>
  readAt === null
    ? WHY[why]
    : `${WHY[why]} What is shown was read on ${formatTimestamp(new Date(readAt).toISOString(), { withTime: true })} and may have changed.`;

/** In a sheet whose Save waits for it. On a screen that is said over its own action (`WhyNotSaved`). */
const BEFORE_SAVING: Record<Note["why"], string> = {
  "signed-out": "Sign in before saving.",
  offline: "It can be saved once it has been read again.",
  failed: "Try again before saving.",
  checking: "It can be saved once that is here.",
};

function SignInButton() {
  const { signOut } = useAuthActions();
  const isMeant = useTapGuard();
  return (
    <Button
      variant="outline"
      className="shrink-0"
      onClick={(event) => {
        if (isMeant(event)) void signOut();
      }}
    >
      Sign in
    </Button>
  );
}

function TryAgainButton({ note, reads }: { note: Note; reads: readonly QueryKey[] | undefined }) {
  const queryClient = useQueryClient();
  const [tapped, setTapped] = useState(false);
  // One that is only slow is let be: asked for again it would take longer still.
  const label = !note.trying
    ? "Try again"
    : note.why !== "checking"
      ? "Trying…"
      : tapped
        ? "Still trying…"
        : "Try again";
  return (
    <Button
      variant="outline"
      className="shrink-0"
      onClick={() => {
        setTapped(true);
        void readAgain(queryClient, reads);
      }}
    >
      {label}
    </Button>
  );
}

/**
 * How long the row stays, empty, once there is nothing to say. What it covered
 * comes back where "Try again" was, and a second tap on that must not land on
 * a "Paid in full".
 */
const LEAVES_AFTER_MS = 1_000;

function useLeavesSlowly(note: Note | null): Note | null {
  const [last, setLast] = useState(note);
  if (note !== null && last !== note) setLast(note);
  useEffect(() => {
    if (note !== null) return;
    const timer = setTimeout(() => setLast(null), LEAVES_AFTER_MS);
    return () => clearTimeout(timer);
  }, [note]);
  return note ?? last;
}

const subscribeToNothing = () => () => undefined;

export interface NotRefreshedProps {
  /** `shell` for the screen, once, in `AppShell`; `sheet` under a sheet's title. */
  place: "shell" | "sheet";
  /** In a sheet: the reads it is about. The screen's row is about them all. */
  reads?: readonly QueryKey[];
  /** Called as the row comes, and not while it stands, whatever it says. Keep it the same function. */
  onComes?: () => void;
  /** True when no tab bar follows it, as for `UpdatePrompt`. */
  lowest?: boolean;
}

/**
 * M-28 (GAP-321): what is shown could not be read again, and when it was read.
 * One row for the whole screen, whichever of its reads failed.
 *
 * It stands where `UpdatePrompt` does and for the same reasons (M-55): at the
 * foot of the content, where it pushes nothing out from under a finger, but at
 * the top of a screen that takes an entry, where it leaves the save button in
 * its place. In a sheet it is at the top: a sheet grows upwards.
 */
export function NotRefreshed({ place, reads, onComes, lowest = false }: NotRefreshedProps) {
  const note = useNotRefreshed(reads);
  const { old, saves } = useSavesHeld();
  const standing = useLeavesSlowly(note);
  const shown = standing !== null;
  useLayoutEffect(() => {
    if (shown) onComes?.();
  }, [shown, onComes]);
  const watches = shown && place === "shell";
  const entry = useSyncExternalStore(watches ? subscribeToPage : subscribeToNothing, () =>
    watches ? entryOnScreen() : null,
  );
  const atTop = place === "sheet" || entry === "page" || entry === "refused";

  return (
    <div
      className={cn(
        "shrink-0",
        shown &&
          "flex min-h-14 items-center gap-3 border-line-hairline bg-surface px-4 py-1.5 lg:justify-center",
        shown && (atTop ? "border-b" : "border-t"),
        shown && place === "shell" && atTop && "order-first",
        shown && !atTop && lowest && "pb-[max(6px,env(safe-area-inset-bottom))]",
        shown && note === null && "invisible",
      )}
    >
      {/* Always in the page: a live region added together with its words is often not read out. */}
      <p aria-live="polite" className="min-w-0 flex-1 text-body-sm text-ink-primary lg:flex-none">
        {standing === null
          ? null
          : place === "sheet" && saves && old !== null
            ? `${wordsOf(standing)} ${BEFORE_SAVING[standing.why]}`
            : wordsOf(standing)}
      </p>
      {standing === null || standing.why === "offline" ? null : standing.why === "signed-out" ? (
        <SignInButton />
      ) : (
        <TryAgainButton note={standing} reads={reads} />
      )}
    </div>
  );
}

/**
 * M-28: signed out, the figures go, because whoever is looking may no longer be
 * who they were shown to. True until something can be read again. Open sheets
 * go with them.
 *
 * Not while something entered is on the screen, or a save is waiting or may have
 * been saved: those would be lost (GAP-343, M-61), and the row says it instead.
 * Entered in a sheet, only the sheet stays, over the cover. A form nobody has
 * put anything in, or a list to look at, keeps nothing. Once gone the figures
 * stay gone.
 */
export function useSignedOutCover(): Cover {
  const note = useNotRefreshed();
  const signedOut = note?.why === "signed-out";
  const saves = useContext(QueryClientContext)?.getMutationCache();
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = [subscribeToPage(listener), saves?.subscribe(listener)];
      return () => {
        for (const stop of stops) stop?.();
      };
    },
    [saves],
  );
  const work = useSyncExternalStore(signedOut ? subscribe : subscribeToNothing, () =>
    signedOut ? workOnScreen(saves?.find({ predicate: isBeingSaved }) !== undefined) : "none",
  );
  const [before, setBefore] = useState<Cover>("none");
  const cover =
    note === null
      ? "none"
      : !signedOut || before === "all"
        ? before
        : work === "none"
          ? "all"
          : work === "sheet"
            ? "behind"
            : before;
  if (cover !== before) setBefore(cover);
  useLayoutEffect(() => {
    setCover(cover);
    return () => setCover("none");
  }, [cover]);
  return cover;
}

const isBeingSaved = ({ state }: Mutation): boolean => state.status === "pending";

/** In place of the screen. The screen is only hidden: if the sign-in is renewed by itself, it is there as it was left. */
export function SignedOutCover() {
  return (
    <div
      role="alert"
      className="flex min-h-0 flex-1 flex-col items-center gap-3 px-4 py-8 text-center"
    >
      <CircleAlert className="size-6 text-critical-ink" aria-hidden />
      {/* A heading, so that focus has somewhere to go when a sheet over it closes (`returnFocus`). */}
      <h1 className="text-body text-ink-secondary">You&apos;ve been signed out.</h1>
      <SignInButton />
    </div>
  );
}

/** M-28: the row's words at the head of a printed page, where the row itself is not. */
export function NotRefreshedOnPaper() {
  const note = useNotRefreshed();
  return note === null ? null : (
    <p className="hidden text-body-sm text-ink-primary print:block">{wordsOf(note)}</p>
  );
}
