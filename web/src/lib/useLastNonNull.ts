import { useState } from "react";

/**
 * The last non-null value seen. A sheet whose subject is cleared as it closes
 * (`payment={selected}` set to `null` on dismiss) would otherwise re-render
 * its body for the empty case during the close animation — text flipping
 * under the person's eyes as it slides away (GAP-238 review). Uses React's
 * "adjust state while rendering" pattern rather than an effect, so the
 * remembered value is never one render behind.
 */
export function useLastNonNull<T>(value: T | null): T | null {
  const [last, setLast] = useState<T | null>(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
}
