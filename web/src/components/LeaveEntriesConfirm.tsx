import { Button } from "../design/primitives/Button.js";
import { entriesAre } from "../lib/entryNames.js";
import { anyHeld, type HeldEntries } from "../lib/heldEntries.js";
import { useOffline } from "../lib/useOffline.js";
import { EntryList } from "./EntryList.js";

interface LeaveEntriesConfirmProps {
  held: HeldEntries;
  /** "Signing out", "Changing business". */
  leaving: string;
  stayLabel: string;
  /** "Sign out", "Change business". */
  leaveLabel: string;
  onStay: () => void;
  onLeave: () => void;
}

/**
 * GAP-347 (M-61): the inside of the confirm sheet when entries would be lost by
 * leaving. Staying is the main button and comes first, the other way round from
 * `DialogConfirmFooter`, because here staying is what loses nothing. The buttons
 * keep their places when the last entry is sent while this is being read.
 */
export function LeaveEntriesConfirm({
  held,
  leaving,
  stayLabel,
  leaveLabel,
  onStay,
  onLeave,
}: LeaveEntriesConfirmProps) {
  const { waiting, sending, retrying } = held;
  const count = waiting.length;
  const forWhat = useOffline() ? "for a connection" : "to be sent";
  return (
    <div className="flex flex-col gap-4 pb-2">
      <div role="status" className="flex flex-col gap-2 text-body text-ink-secondary">
        {count > 0 ? (
          <>
            <p>
              {entriesAre(count, "is waiting", "are waiting")} {forWhat}:
            </p>
            <EntryList kinds={waiting} />
            <p>
              {leaving} discards {count === 1 ? "it. It" : "them. They"} will not be recorded.
            </p>
          </>
        ) : null}
        {sending.length > 0 ? (
          <>
            <p>{entriesAre(sending.length, "has", "have")} been sent and not answered yet:</p>
            <EntryList kinds={sending} />
            <p>
              {leaving} now leaves it unknown whether{" "}
              {sending.length === 1 ? "it was" : "they were"} saved.
            </p>
          </>
        ) : null}
        {retrying.length > 0 ? (
          <>
            <p>
              {entriesAre(retrying.length, "was", "were")} sent, but the server didn&apos;t answer:
            </p>
            <EntryList kinds={retrying} />
            <p>
              {retrying.length === 1
                ? `It is waiting to be tried again. ${leaving} discards that try, and leaves it unknown whether it was saved.`
                : `They are waiting to be tried again. ${leaving} discards those tries, and leaves it unknown whether they were saved.`}
            </p>
          </>
        ) : null}
        {anyHeld(held) ? null : <p>Nothing is waiting any more.</p>}
      </div>
      <Button size="cta" onClick={onStay}>
        {stayLabel}
      </Button>
      <Button variant="destructive" onClick={onLeave}>
        {count > 0 ? `${leaveLabel} and discard ${entriesAre(count, "", "").trim()}` : leaveLabel}
      </Button>
    </div>
  );
}
