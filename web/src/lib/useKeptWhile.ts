import { useState } from "react";

/** `value`, or while `kept` is true, what it was when that began. */
export function useKeptWhile<T>(kept: boolean, value: T): T {
  const [at, setAt] = useState({ kept, value });
  if (at.kept !== kept) setAt({ kept, value });
  return kept ? at.value : value;
}
