import { useCallback, useEffect, useRef } from "react";

/**
 * GAP-274/GAP-271/GAP-279: the key that lets the server tell a repeated money
 * write from a new one (the unique indexes of migrations 0043 and 0049;
 * `requestKeySchema`).
 *
 * One key per opening of a sheet: every send from it carries the same key,
 * whether a second tap or another try after an answer that never came. That
 * holds when what was entered was changed in between: the server refuses it
 * (`REQUEST_KEY_REUSED`), where a new key would let it record both.
 * Opening the sheet again is a new entry and gets a new key.
 *
 * Call it where the button is tapped, and hand `mutate` the key and every
 * detail of the entry (`useEntryMutation`, M-61). `mutationFn` only sends them:
 * offline, it runs when the connection returns, and by then the sheet may hold
 * the next entry.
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
