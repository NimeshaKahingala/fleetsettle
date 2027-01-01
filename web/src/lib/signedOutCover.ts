import { useSyncExternalStore } from "react";

/**
 * M-28: what is put away because the person is signed out: nothing, the screen
 * behind the sheet that holds their entry, or the sheets too.
 */
export type Cover = "none" | "behind" | "all";

/**
 * Kept here because a sheet is drawn outside the screen it belongs to, and some
 * are outside `AppShell`, which decides it.
 */
let cover: Cover = "none";
const listeners = new Set<() => void>();

export function setCover(now: Cover): void {
  if (now === cover) return;
  cover = now;
  // Of sheets over sheets, only the top one is shown (`tokens.css`).
  document.documentElement.toggleAttribute("data-only-top-sheet", now === "behind");
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For a sheet or dialog: it goes with the screen. */
export const useIsCovered = (): boolean => useSyncExternalStore(subscribe, () => cover === "all");
