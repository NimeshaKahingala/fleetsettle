/**
 * The row a sheet was opened on, as the list has it now. The row kept from the
 * tap would go on showing its old figures after the list had been read again
 * (M-28). One that has left the list stays as it was.
 */
export function asItIsNow<T extends object>(
  tapped: T | null,
  list: readonly T[] | undefined,
  /** What names a row. */
  name: keyof T,
): T | null {
  if (tapped === null) return null;
  return list?.find((row) => row[name] === tapped[name]) ?? tapped;
}
