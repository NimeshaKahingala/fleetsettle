import { onlineManager } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { NoAnswerError } from "../lib/api.js";
import { useAtOpening } from "../lib/useAtOpening.js";
import { markTold, type EarlierEntry } from "../lib/useEntryMutation.js";

interface LastEntryNoteProps {
  /** From `useEntryMutation`. */
  mutation: { isIdle: boolean; isPending: boolean; earlier: EarlierEntry[] };
  /** GAP-290: the last save was answered, but what it changed is still being read again. Given with the sheet's own `open`. */
  settling?: { open: boolean; now: boolean };
}

const NOT_SETTLING = { open: true, now: false };

const useOffline = () =>
  !useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
  );

/** "Your last entry is", "Your last 2 entries are". */
const lastEntries = (count: number, one: string, more: string) =>
  count === 1 ? `Your last entry ${one}` : `Your last ${count.toString()} entries ${more}`;

/**
 * M-56, M-61: what became of the entries saved before this one. A sheet opened
 * again after a save is empty, which alone reads as "it was lost, enter it
 * again". With no connection it counts the one just saved too, so that the
 * person knows it is kept and may close the sheet.
 */
export function LastEntryNote({ mutation, settling = NOT_SETTLING }: LastEntryNoteProps) {
  const { isIdle, isPending, earlier } = mutation;
  const offline = useOffline();
  const unread = useAtOpening(settling.open, settling.now);

  const failures = earlier.filter(({ error }) => error !== null);
  useEffect(() => {
    for (const { sent } of failures) if (sent !== undefined) markTold(sent);
  });

  const waiting =
    earlier.filter(({ status }) => status === "pending").length + (isPending && offline ? 1 : 0);
  // Not once this opening has a save of its own: "your last entry" is that one.
  const saved =
    isIdle && waiting === 0 && failures.length === 0 ? Math.max(earlier.length, unread ? 1 : 0) : 0;

  if (waiting === 0 && failures.length === 0 && saved === 0) return null;
  return (
    <div role="status" className="flex flex-col gap-1 text-body-sm text-ink-secondary">
      {waiting > 0 ? (
        <p>
          {offline
            ? `${lastEntries(waiting, "is", "are")} waiting for a connection. Keep the app open until ${waiting === 1 ? "it is" : "they are"} sent.`
            : `${lastEntries(waiting, "is", "are")} still being sent.`}
        </p>
      ) : null}
      {failures.map(({ error }, index) => (
        <p key={index} className="text-critical-ink">
          {error instanceof NoAnswerError
            ? `About an earlier entry: ${error.message}`
            : `An earlier entry was not saved: ${error?.message ?? ""}`}
        </p>
      ))}
      {saved > 0 ? <p>{lastEntries(saved, "was", "were")} saved.</p> : null}
    </div>
  );
}
