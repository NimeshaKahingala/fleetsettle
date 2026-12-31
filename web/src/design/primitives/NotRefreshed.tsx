import { QueryClientContext, useQueryClient } from "@tanstack/react-query";
import { CircleAlert } from "lucide-react";
import { useContext, useEffect, useState, useSyncExternalStore } from "react";
import { useAuthActions } from "../../lib/AuthActionsContext.js";
import { cn } from "../../lib/cn.js";
import { entryOnScreen, isWorkOnScreen, subscribeToPage } from "../../lib/entryOnScreen.js";
import { formatTimestamp } from "../../lib/formatTimestamp.js";
import {
  readAgain,
  useNotRefreshed,
  type NotRefreshed as Note,
} from "../../lib/useNotRefreshed.js";
import { useSavesHeld } from "../../lib/savesHeld.js";
import { useTapGuard } from "../../lib/useTapGuard.js";
import { Button } from "./Button.js";

const WHY: Record<Note["why"], string> = {
  "signed-out": "You've been signed out.",
  offline: "No connection.",
  failed: "Couldn't refresh.",
};

export const wordsOf = ({ why, readAt }: Note): string =>
  readAt === null
    ? WHY[why]
    : `${WHY[why]} What is shown was read on ${formatTimestamp(new Date(readAt).toISOString(), { withTime: true })} and may have changed.`;

/** In a sheet whose Save waits for it. On a screen that is said over its own action (`WhyNotSaved`). */
const BEFORE_SAVING: Record<Note["why"], string> = {
  "signed-out": "Sign in before saving.",
  offline: "It can be saved once the connection is back.",
  failed: "Try again before saving.",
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

function TryAgainButton({ trying }: { trying: boolean }) {
  const queryClient = useQueryClient();
  return (
    <Button
      variant="outline"
      className="shrink-0"
      onClick={() => {
        if (!trying) void readAgain(queryClient);
      }}
    >
      {trying ? "Trying…" : "Try again"}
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
export function NotRefreshed({ place, lowest = false }: NotRefreshedProps) {
  const note = useNotRefreshed();
  const { saves } = useSavesHeld();
  const standing = useLeavesSlowly(note);
  const shown = standing !== null;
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
          : place === "sheet" && saves
            ? `${wordsOf(standing)} ${BEFORE_SAVING[standing.why]}`
            : wordsOf(standing)}
      </p>
      {standing === null || standing.why === "offline" ? null : standing.why === "signed-out" ? (
        <SignInButton />
      ) : (
        <TryAgainButton trying={standing.trying} />
      )}
    </div>
  );
}

/**
 * M-28: signed out, the figures go, because whoever is looking may no longer be
 * who they were shown to. True until something can be read again.
 *
 * Not while an entry is on the screen, or a save that may have been saved: those
 * would be lost with it (GAP-343, M-61), and the row says it instead. Once gone
 * the figures stay gone, or opening a sheet would bring them back behind it.
 */
export function useSignedOutCover(): boolean {
  const note = useNotRefreshed();
  const signedOut = note?.why === "signed-out";
  const work = useSyncExternalStore(signedOut ? subscribeToPage : subscribeToNothing, () =>
    signedOut ? isWorkOnScreen() : false,
  );
  const [covered, setCovered] = useState(false);
  // Sign in empties the cache before the browser goes, which is not an answer.
  const emptied = useContext(QueryClientContext)?.getQueryCache().getAll().length === 0;
  const cover = (covered && (note !== null || emptied)) || (signedOut && !work);
  if (cover !== covered) setCovered(cover);
  return cover;
}

/** In place of the screen. The screen is only hidden: if the sign-in is renewed by itself, it is there as it was left. */
export function SignedOutCover() {
  return (
    <div
      role="alert"
      className="flex min-h-0 flex-1 flex-col items-center gap-3 px-4 py-8 text-center"
    >
      <CircleAlert className="size-6 text-critical-ink" aria-hidden />
      <p className="text-body text-ink-secondary">You&apos;ve been signed out.</p>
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
