import { useState } from "react";

/**
 * M-58: `value` as it was when the sheet opened, for as long as it is open.
 * What a sheet offers may come from a read that changes, or fails, behind it;
 * a choice made from it must stay on screen, and be what is sent.
 */
export function useAtOpening<T>(open: boolean, value: T): T {
  const [at, setAt] = useState({ open, value });
  if (at.open === open) return open ? at.value : value;
  setAt({ open, value });
  return value;
}
