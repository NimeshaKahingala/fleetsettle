import { createContext, useContext } from "react";
import type { NotRefreshed } from "./useNotRefreshed.js";

/**
 * M-28 (GAP-321): a form that fills in, shows as its basis, or sends a figure
 * taken from a read may not be saved while that read is old. The server cannot
 * tell: several of them write what they are sent over what is there.
 *
 * What a sheet or a screen does while something it shows is old:
 *
 * - `"hold"`: what saves in it waits.
 * - `"typed-only"`: nothing in it comes from a read but names to choose from, so
 *   it goes on as before. Not for one that shows or fills in a figure.
 * - `"own-rule"`: it looks after this itself (`latestOnly`).
 */
export type OnOldFigures = "hold" | "typed-only" | "own-rule";

/** What a sheet or a screen says to what is in it. */
export interface SavesHeld {
  /** Undefined for a screen that is not such a form. */
  rule: OnOldFigures | undefined;
  /** Why nothing in it may be saved now, or null if it may. */
  old: NotRefreshed | null;
  /** Something in it saves, so the reason is worth giving. */
  saves: boolean;
  /** Told by each button that saves. Returns how to take it back. */
  join: () => () => void;
}

export const SavesHeldContext = createContext<SavesHeld>({
  rule: undefined,
  old: null,
  saves: false,
  join: () => () => undefined,
});

export const useSavesHeld = (): SavesHeld => useContext(SavesHeldContext);
