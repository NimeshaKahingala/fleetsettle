import { useCallback, useMemo, useState } from "react";
import { SavesHeldContext, useSavesHeld, type OnOldFigures } from "../../lib/savesHeld.js";
import { useNotRefreshed, type NotRefreshed } from "../../lib/useNotRefreshed.js";

/** M-28: every button in it that saves waits while what is on screen is old. */
export function HoldsSaves({
  rule,
  children,
}: {
  rule: OnOldFigures | undefined;
  children: React.ReactNode;
}) {
  const note = useNotRefreshed();
  const [buttons, setButtons] = useState(0);
  const join = useCallback(() => {
    setButtons((n) => n + 1);
    return () => setButtons((n) => n - 1);
  }, []);
  const old = rule === "hold" && note?.besideOnly === false ? note : null;
  const saves = buttons > 0;
  const value = useMemo(() => ({ rule, old, saves, join }), [rule, old, saves, join]);
  return <SavesHeldContext.Provider value={value}>{children}</SavesHeldContext.Provider>;
}

const WHY_NOT_SAVED: Record<NotRefreshed["why"], string> = {
  "signed-out": "You've been signed out. Sign in before saving.",
  offline: "No connection to check what is recorded. It can be saved once the connection is back.",
  failed: "Couldn't refresh what is recorded. Try again before saving.",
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
