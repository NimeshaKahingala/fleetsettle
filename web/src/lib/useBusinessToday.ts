import { businessToday, type BusinessDate } from "@fleetsettle/shared";
import { createContext, useContext, useEffect, useState } from "react";
import { whenNoDialog } from "./entryOnScreen.js";

const listeners = new Set<() => void>();
let waiting = false;

function turnOver(): void {
  if (waiting) return;
  waiting = true;
  whenNoDialog(() => {
    waiting = false;
    for (const listener of listeners) listener();
  });
}

/** Heard first, whatever the button does with the event, and acted on once the button has done all of it. */
const afterTheTap = () => setTimeout(turnOver, 0);
const onReturn = () => {
  if (document.visibilityState === "visible") turnOver();
};

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    document.addEventListener("click", afterTheTap, true);
    document.addEventListener("visibilitychange", onReturn);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    document.removeEventListener("click", afterTheTap, true);
    document.removeEventListener("visibilitychange", onReturn);
  };
}

/**
 * GAP-271: today, in the business timezone, for a screen. It is read when the
 * screen opens and turns over after midnight in Colombo without a reload.
 *
 * **A tap acts on the screen as it was drawn.** The date never moves between a
 * tap and what it does: it turns over once the tap's own handlers have run, on
 * coming back to the tab, and never while a sheet or dialog is open, whose
 * choices may come from a read keyed by the date. Not on the window taking
 * focus, which the tap itself can cause. No timer either: nothing moves on a
 * screen nobody is touching. So what a tap opens may be drawn by a screen that
 * is still on yesterday, and asks for itself: `useDateAtOpening`.
 *
 * Not for Home, whose held cards date themselves by the clock as it is drawn
 * (M-50, M-58).
 */
export function useBusinessToday(): BusinessDate {
  const [today, setToday] = useState(() => businessToday());
  useEffect(() => subscribe(() => setToday(businessToday())), []);
  return today;
}

/** The app's clock, given by `App`. Without it a component goes by the date it is handed, as its own tests do. */
export const BusinessClock = createContext<(() => BusinessDate) | null>(null);

/**
 * M-58: the date a sheet starts on, which is today by the clock when the sheet
 * opens. While it is open the date on it is the person's: midnight neither
 * changes it nor empties the form.
 */
export function useDateAtOpening(open: boolean, today: BusinessDate): BusinessDate {
  const now = useTodayNow(today);
  const [at, setAt] = useState({ open, date: now });
  if (at.open === open) return open ? at.date : today;
  setAt({ open, date: now });
  return now;
}

/** Today by the clock at this moment, for refusing a future date in a sheet that may have been open since yesterday. */
export function useTodayNow(today: BusinessDate): BusinessDate {
  return useContext(BusinessClock)?.() ?? today;
}
