import { useSyncExternalStore } from "react";

/**
 * M-28: whether the figures are put away because the person is signed out. Kept
 * here because a sheet is drawn outside the screen it belongs to, and some are
 * outside `AppShell`, which decides it.
 */
let covered = false;
const listeners = new Set<() => void>();

export function setCovered(now: boolean): void {
  if (now === covered) return;
  covered = now;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useIsCovered = (): boolean => useSyncExternalStore(subscribe, () => covered);
