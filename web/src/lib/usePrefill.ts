import { useState } from "react";

/**
 * A field filled in from a record: the record's figure as it is now, until the
 * person enters their own, and again at the next opening. Kept as it was when
 * the sheet opened, it would still be there to save after the record had been
 * read again and had changed (M-28, GAP-321).
 */
export function usePrefill<T>(open: boolean, recorded: T): [T, (entered: T) => void] {
  const [own, setOwn] = useState<{ open: boolean; entered?: { value: T } }>({ open });
  if (own.open !== open) setOwn({ open });
  const entered = own.open === open ? own.entered : undefined;
  return [
    entered === undefined ? recorded : entered.value,
    (value) => setOwn({ open, entered: { value } }),
  ];
}
