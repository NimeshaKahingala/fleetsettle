import { useEffect, useRef, useState } from "react";
import type { FieldValues, Path, UseFormReturn } from "react-hook-form";

// Money is a bigint, which JSON has no word for.
const asText = (value: unknown): string =>
  JSON.stringify(value, (_key, part: unknown) =>
    typeof part === "bigint" ? { money: part.toString() } : part,
  );
const revive = (_key: string, value: unknown): unknown =>
  typeof value === "object" && value !== null && "money" in value
    ? BigInt(value.money as string)
    : value;

/**
 * `usePrefill` for a whole form: a field the person has not touched follows the
 * record while the sheet is open. Left as it was at the opening, an old detail
 * would count as a change, and be sent back over a newer one (M-28, GAP-321).
 *
 * A field they have touched is theirs until the sheet is opened again, even if
 * it reads as it did before. The library's own `dirty` would give that one back.
 *
 * Returns what the followed fields were at the opening, where that has changed.
 */
export function useFollowRecord<T extends FieldValues>(
  { reset, watch, getValues }: Pick<UseFormReturn<T>, "reset" | "watch" | "getValues">,
  open: boolean,
  recorded: T,
): Partial<T> {
  const now = asText(recorded);
  const [opening, setOpening] = useState({ open, at: now, touched: [] as readonly string[] });
  if (opening.open !== open) setOpening({ open, at: now, touched: [] });
  const touched = useRef<readonly string[]>([]);
  useEffect(() => {
    touched.current = opening.touched;
  }, [opening]);

  useEffect(() => {
    // The library names a field only when it is entered, not when it is filled in from here.
    const watching = watch((_values, { name }) => {
      if (name === undefined || touched.current.includes(name)) return;
      touched.current = [...touched.current, name];
      setOpening((o) => ({ ...o, touched: touched.current }));
    });
    return () => watching.unsubscribe();
  }, [watch]);

  useEffect(() => {
    if (!open) return;
    const theirs = touched.current.map((name) => [name, getValues(name as Path<T>)] as const);
    reset({ ...(JSON.parse(now, revive) as T), ...Object.fromEntries(theirs) });
  }, [open, now, reset, getValues]);

  if (opening.at === now) return {};
  const was = JSON.parse(opening.at, revive) as T;
  return Object.fromEntries(
    Object.entries(was).filter(
      ([name, value]) =>
        !opening.touched.includes(name) && asText(value) !== asText(recorded[name]),
    ),
  ) as Partial<T>;
}
