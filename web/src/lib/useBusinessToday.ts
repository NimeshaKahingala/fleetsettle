import { businessToday, type BusinessDate } from "@fleetsettle/shared";
import { useState, useSyncExternalStore } from "react";

/**
 * Coming back to the tab, and every tap or key press that works a button. The
 * tap is heard before the button it lands on is, so a sheet it opens already
 * has the new date. No timer: nothing changes on a screen nobody is touching.
 */
function subscribe(listener: () => void): () => void {
  document.addEventListener("visibilitychange", listener);
  window.addEventListener("focus", listener);
  document.addEventListener("click", listener, true);
  return () => {
    document.removeEventListener("visibilitychange", listener);
    window.removeEventListener("focus", listener);
    document.removeEventListener("click", listener, true);
  };
}

/**
 * GAP-271: today, in the business timezone, for anything drawn. It turns over
 * after midnight in Colombo without a reload; a date worked out once and
 * handed down is yesterday's for as long as the tab stays open.
 *
 * Not for Home, which reads `businessToday()` as it is drawn: there a tap
 * records the day its card shows, so the date must not turn over between the
 * tap and the card (M-50, M-58).
 */
export function useBusinessToday(): BusinessDate {
  return useSyncExternalStore(subscribe, () => businessToday());
}

/**
 * M-58: the date a sheet starts on, which is today as it was when the sheet
 * opened. While it is open the date on it is the person's: midnight neither
 * changes it nor empties the form, which is what an effect that fills the form
 * from `today` would otherwise do.
 */
export function useDateAtOpening(open: boolean, today: BusinessDate): BusinessDate {
  const [at, setAt] = useState({ open, today });
  if (at.open === open) return open ? at.today : today;
  setAt({ open, today });
  return today;
}
