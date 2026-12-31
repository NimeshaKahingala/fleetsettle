import { useEffect } from "react";
import { NoAnswerError } from "../lib/api.js";
import { useAtOpening } from "../lib/useAtOpening.js";
import { markTold, type EarlierEntry } from "../lib/useEntryMutation.js";
import { useOffline } from "../lib/useOffline.js";

interface LastEntryNoteProps {
  /** From `useEntryMutation`. */
  mutation: { isIdle: boolean; isPending: boolean; retrying: boolean; earlier: EarlierEntry[] };
  /** GAP-290: the last save was answered, but what it changed is still being read again. Given with the sheet's own `open`. */
  settling?: { open: boolean; now: boolean };
}

const NOT_SETTLING = { open: true, now: false };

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
  const { isIdle, isPending, retrying, earlier } = mutation;
  const offline = useOffline();
  const unread = useAtOpening(settling.open, settling.now);

  const failures = earlier.filter(({ status }) => status === "error");
  useEffect(() => {
    for (const { tries } of failures) tries.forEach(markTold);
  });

  const pending = earlier.filter(({ status }) => status === "pending");
  // One entry, said once: it may be saved, and it is being tried again.
  const inDoubt = pending.filter(({ error }) => error !== null).map(() => "an earlier entry");
  if (retrying && offline) inDoubt.push("your last entry");
  const waiting = pending.length + (isPending && offline ? 1 : 0) - inDoubt.length;
  // Not once this opening has a save of its own: "your last entry" is that one.
  const saved =
    isIdle && pending.length === 0 && failures.length === 0
      ? Math.max(earlier.length, unread ? 1 : 0)
      : 0;

  if (waiting === 0 && inDoubt.length === 0 && failures.length === 0 && saved === 0) return null;
  return (
    <div role="status" className="flex flex-col gap-1 text-body-sm text-ink-secondary">
      {waiting > 0 ? (
        <p>
          {offline
            ? `${lastEntries(waiting, "is", "are")} waiting for a connection. Keep the app open until ${waiting === 1 ? "it is" : "they are"} sent.`
            : `${lastEntries(waiting, "is", "are")} still being sent.`}
        </p>
      ) : null}
      {inDoubt.map((which, index) => (
        <p key={`doubt ${index.toString()}`} className="text-critical-ink">
          {`About ${which}: The server didn't answer, so this may have been saved. ${
            offline
              ? "It is waiting for a connection to be tried again. Keep the app open until then."
              : "It is being tried again."
          }`}
        </p>
      ))}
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
