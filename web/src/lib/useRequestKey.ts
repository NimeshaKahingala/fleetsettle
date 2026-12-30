import { useCallback, useEffect, useRef } from "react";

/**
 * GAP-274/GAP-271: the key that lets the server tell a repeated money write
 * from a new one (migration 0043's unique indexes; `requestKeySchema`).
 *
 * One key per opening of a sheet: every send from it carries the same key,
 * whether a second tap or another try after an answer that never came.
 * Opening the sheet again is a new entry and gets a new key.
 *
 * Call it where the button is tapped, and hand `mutate` the key and every
 * detail of the entry. `mutationFn` only sends them: offline, it runs when the
 * connection returns, and by then the sheet may hold the next entry. For the
 * same reason a sheet closes on success only if the key that was saved is
 * still its own.
 *
 * Deliberately not cleared on success: a tap that lands while the sheet is
 * still closing must be a repeat of the write that just landed, not a new one.
 */
export function useRequestKey(open: boolean): () => string {
  const key = useRef<string | null>(null);

  useEffect(() => {
    if (open) key.current = null;
  }, [open]);

  return useCallback(() => {
    key.current ??= crypto.randomUUID();
    return key.current;
  }, []);
}
