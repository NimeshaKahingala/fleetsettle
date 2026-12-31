import { useState } from "react";

/**
 * M-28: what a figure from a record was when the sheet opened, if the record
 * has been read again since and it has changed. For `ChangedSince`.
 */
export function useWasAtOpening<T>(open: boolean, recorded: T): T | undefined {
  const [at, setAt] = useState({ open, recorded });
  if (at.open !== open) setAt({ open, recorded });
  return at.open === open && at.recorded !== recorded ? at.recorded : undefined;
}

/**
 * A field filled in from a record: the record's figure as it is now, until the
 * person enters their own, and again at the next opening. Kept as it was when
 * the sheet opened, it would still be there to save after the record had been
 * read again and had changed (M-28, GAP-321).
 *
 * Whatever they enter is theirs, even the same figure again. Third, what the
 * figure was at the opening, if it has changed under them since.
 */
export function usePrefill<T>(
  open: boolean,
  recorded: T,
): [value: T, enter: (entered: T) => void, was: T | undefined] {
  const [own, setOwn] = useState<{ open: boolean; entered?: { value: T } }>({ open });
  if (own.open !== open) setOwn({ open });
  const was = useWasAtOpening(open, recorded);
  const entered = own.open === open ? own.entered : undefined;
  const enter = (value: T) => setOwn({ open, entered: { value } });
  return entered === undefined ? [recorded, enter, was] : [entered.value, enter, undefined];
}
