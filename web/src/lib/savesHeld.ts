import type { QueryKey } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import type { NotRefreshed } from "./useNotRefreshed.js";

/** What a sheet or a screen that is a form says to what is in it (`HoldsSaves`). */
export interface SavesHeld {
  /** Why nothing in it may be saved now, or null if it may. */
  old: NotRefreshed | null;
  /** The reads it waits for. */
  heldBy: readonly QueryKey[];
  /** Something in it saves, so the reason is worth giving. */
  saves: boolean;
  /** Told by each button that saves. Returns how to take it back. */
  join: () => () => void;
}

export const SavesHeldContext = createContext<SavesHeld>({
  old: null,
  heldBy: [],
  saves: false,
  join: () => () => undefined,
});

export const useSavesHeld = (): SavesHeld => useContext(SavesHeldContext);
