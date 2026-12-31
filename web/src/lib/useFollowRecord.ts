import { useEffect } from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";

const revive = (_key: string, value: unknown): unknown =>
  typeof value === "object" && value !== null && "money" in value
    ? BigInt(value.money as string)
    : value;

/**
 * `usePrefill` for a whole form: a field the person has not touched follows the
 * record while the sheet is open. Left as it was at the opening, an old detail
 * would count as a change, and be sent back over a newer one (M-28, GAP-321).
 */
export function useFollowRecord<T extends FieldValues>(
  { reset, formState }: Pick<UseFormReturn<T>, "reset" | "formState">,
  open: boolean,
  recorded: T,
): void {
  // Read here, because the library only keeps count of the touched fields for a form that asks.
  void formState.dirtyFields;
  // Money is a bigint, which JSON has no word for.
  const now = JSON.stringify(recorded, (_key, value: unknown) =>
    typeof value === "bigint" ? { money: value.toString() } : value,
  );
  useEffect(() => {
    if (open) reset(JSON.parse(now, revive) as T, { keepDirtyValues: true });
  }, [open, now, reset]);
}
