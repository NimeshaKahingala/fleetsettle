import { useCallback, useRef } from "react";

/**
 * GAP-274/GAP-271: one idempotency key per user action for a money write.
 *
 * A fast double-submit, or a write retried after a lost reply, used to record
 * money twice — the request carried nothing marking it as the same one, and no
 * constraint refused the second row. The real guard is the partial unique
 * index `(business_id, request_key)` on the money tables (API migration 0043);
 * this is its client half: the UUID the server deduplicates on.
 *
 * `current()` mints the key on first use and returns that same key for every
 * later call — so every retry of the one action (a second tap while the first
 * is still in flight, a re-tap after an error that was really a lost reply, an
 * automatic retry) carries the key the first attempt did, and the server
 * returns the first write's own result instead of a second row.
 *
 * `reset()` clears it, so the next action mints a fresh key. Call it once the
 * write has succeeded (never on error — a write that "failed" may have been a
 * lost reply whose row exists, and the re-tap must reuse the same key to find
 * it). The sheets that use this stay mounted while an error is shown, so the
 * ref survives across the taps of a single entry; a new entry (a reopened or
 * remounted sheet) starts with no key and mints its own.
 *
 * Read lazily inside the write's `mutationFn`, never precomputed — an action
 * that is never submitted never burns a key, and the key reflects the attempt
 * that actually fires.
 */
export interface RequestKey {
  current: () => string;
  reset: () => void;
}

export function useRequestKey(): RequestKey {
  const ref = useRef<string | null>(null);

  const current = useCallback(() => {
    if (ref.current === null) ref.current = crypto.randomUUID();
    return ref.current;
  }, []);

  const reset = useCallback(() => {
    ref.current = null;
  }, []);

  return { current, reset };
}
