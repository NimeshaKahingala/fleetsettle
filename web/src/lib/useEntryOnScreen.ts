import { useSyncExternalStore } from "react";
import { entryOnScreen, subscribeToPage, type EntryOnScreen } from "./entryOnScreen.js";

const subscribeToNothing = () => () => undefined;
const nothing = () => null;

/** `entryOnScreen`, kept up to date. Null, and nothing is watched, while the caller has nothing to show. */
export function useEntryOnScreen(watches: boolean): EntryOnScreen {
  return useSyncExternalStore(
    watches ? subscribeToPage : subscribeToNothing,
    watches ? entryOnScreen : nothing,
  );
}
