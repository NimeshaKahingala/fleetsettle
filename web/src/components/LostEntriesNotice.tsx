import type { SessionResponse } from "@fleetsettle/shared/schemas";
import { useState } from "react";
import { Button } from "../design/primitives/Button.js";
import { Sheet } from "../design/primitives/Sheet.js";
import { entriesAre } from "../lib/entryNames.js";
import { forgetLostEntries, lostEntriesOf } from "../lib/heldEntries.js";
import { EntryList } from "./EntryList.js";

/**
 * GAP-347: says, at the next sign-in, which entries were lost with the last
 * page. Said once, until it is closed, and only to the person who saved them.
 */
export function LostEntriesNotice({ session }: { session: SessionResponse }) {
  const [lost, setLost] = useState(() => lostEntriesOf(session.userId));
  if (lost.length === 0) return null;

  const notSaved = lost.reduce((sum, one) => sum + one.notSaved.length, 0);
  const inDoubt = lost.reduce((sum, one) => sum + one.inDoubt.length, 0);
  const close = () => {
    forgetLostEntries(lost.map(({ id }) => id));
    setLost([]);
  };
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={
        notSaved > 0
          ? entriesAre(notSaved, "was not saved", "were not saved")
          : entriesAre(inDoubt, "may not have been saved", "may not have been saved")
      }
    >
      <div className="flex flex-col gap-4 pb-2 text-body text-ink-secondary">
        <p>The app closed, or you were signed out, before these were finished.</p>
        {lost.map(({ id, businessName, ...kinds }) => (
          <div key={id} className="flex flex-col gap-2">
            {businessName !== null && session.businesses.length > 1 ? (
              <h3 className="text-label font-medium text-ink-primary">{businessName}</h3>
            ) : null}
            {kinds.notSaved.length > 0 ? (
              <>
                <p>Not recorded. Enter again if still needed:</p>
                <EntryList kinds={kinds.notSaved} />
              </>
            ) : null}
            {kinds.inDoubt.length > 0 ? (
              <>
                <p>
                  Sent, but the server didn&apos;t answer, so this may have been saved. Check what
                  is recorded before entering it again:
                </p>
                <EntryList kinds={kinds.inDoubt} />
              </>
            ) : null}
          </div>
        ))}
        <Button size="cta" onClick={close}>
          I&apos;ve read this
        </Button>
      </div>
    </Sheet>
  );
}
