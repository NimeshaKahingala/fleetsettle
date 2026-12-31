import type { QueryKey } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { SavesHeldContext, useSavesHeld } from "../../lib/savesHeld.js";
import { useNotRefreshed, type NotRefreshed } from "../../lib/useNotRefreshed.js";

const NOTHING: readonly QueryKey[] = [];

/**
 * M-28: every button in it that saves waits while one of the reads named is
 * old, because what it sends came from there. No other read on the screen holds
 * it, and naming none holds nothing.
 */
export function HoldsSaves({
  heldBy = NOTHING,
  children,
}: {
  heldBy: readonly QueryKey[] | undefined;
  children: React.ReactNode;
}) {
  const old = useNotRefreshed(heldBy);
  const [buttons, setButtons] = useState(0);
  const join = useCallback(() => {
    setButtons((n) => n + 1);
    return () => setButtons((n) => n - 1);
  }, []);
  const saves = buttons > 0;
  const value = useMemo(() => ({ old, heldBy, saves, join }), [old, heldBy, saves, join]);
  return <SavesHeldContext.Provider value={value}>{children}</SavesHeldContext.Provider>;
}

const WHY_NOT_SAVED: Record<NotRefreshed["why"], string> = {
  "signed-out": "You've been signed out. Sign in before saving.",
  offline:
    "No connection to check what is recorded. It can be saved once that has been read again.",
  failed: "Couldn't refresh what is recorded. Try again before saving.",
  checking: "Checking what is recorded. It can be saved once that has been read.",
};

/** On a screen, over its action. The button to try again is in the screen's own row; a sheet's row says both. */
export function WhyNotSaved() {
  const { old, saves } = useSavesHeld();
  if (old === null || !saves) return null;
  return (
    <p className="shrink-0 px-4 pt-3 text-body-sm text-ink-primary lg:mx-auto lg:w-full lg:max-w-2xl">
      {WHY_NOT_SAVED[old.why]}
    </p>
  );
}
