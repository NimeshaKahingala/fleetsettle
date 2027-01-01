import { format, type Minor } from "@fleetsettle/shared";

/**
 * M-28: a figure the person has not touched has changed while they looked at
 * it, because the record was read again. Said beside it, with what it was.
 * `undefined` is no change; `null` is a figure there was not.
 */
export function ChangedSince({ was }: { was: string | bigint | null | undefined }) {
  if (was === undefined) return null;
  const before =
    typeof was === "bigint"
      ? `Rs ${format(was as Minor)}`
      : was === null || was === ""
        ? "empty"
        : was;
  return (
    <p role="status" className="text-body-sm text-ink-primary">
      Changed since you opened this: was {before}.
    </p>
  );
}
