import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useAuthActions } from "../../lib/AuthActionsContext.js";
import { cn } from "../../lib/cn.js";
import { entryOnScreen, subscribeToPage } from "../../lib/entryOnScreen.js";
import { formatTimestamp } from "../../lib/formatTimestamp.js";
import {
  readAgain,
  useNotRefreshed,
  type NotRefreshed as Note,
} from "../../lib/useNotRefreshed.js";
import { useTapGuard } from "../../lib/useTapGuard.js";
import { Button } from "./Button.js";

const WHY: Record<Note["why"], string> = {
  "signed-out": "You've been signed out.",
  offline: "No connection.",
  failed: "Couldn't refresh.",
};

const wordsOf = ({ why, readAt }: Note): string =>
  readAt === null
    ? WHY[why]
    : `${WHY[why]} What is shown was read on ${formatTimestamp(new Date(readAt).toISOString(), { withTime: true })} and may have changed.`;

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
        if (!trying) readAgain(queryClient);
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
        {standing === null ? null : wordsOf(standing)}
      </p>
      {standing === null || standing.why === "offline" ? null : standing.why === "signed-out" ? (
        <SignInButton />
      ) : (
        <TryAgainButton trying={standing.trying} />
      )}
    </div>
  );
}
