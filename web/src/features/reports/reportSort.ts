import type { Minor } from "@fleetsettle/shared";

/**
 * What a cell is ordered by — the stored value, never the text on screen.
 * `null` is "not available", which is not a small number (W-56).
 */
export type SortValue =
  | { kind: "money"; value: Minor | null }
  | { kind: "number"; value: number | null }
  /** An ISO `YYYY-MM-DD`, whose own character order is date order. */
  | { kind: "date"; value: string | null }
  | { kind: "text"; value: string | null };

export type SortDirection = "ascending" | "descending";

export interface ReportSort {
  key: string;
  direction: SortDirection;
}

/** `numeric` so CAB-9 comes before CAB-10. */
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

function compareKnown(a: SortValue, b: SortValue): number {
  if (a.kind === "text" && b.kind === "text") {
    return collator.compare(a.value as string, b.value as string);
  }
  // `<` compares two bigints exactly, and two ISO dates correctly. A column
  // only ever yields one kind, so the two sides are always the same type.
  const x = a.value as NonNullable<SortValue["value"]>;
  const y = b.value as NonNullable<SortValue["value"]>;
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * A new array, never the caller's reordered in place: the rows belong to the
 * query cache, and every other reader of them expects the order they came in.
 * Not-available rows go last in **both** directions, and ties keep the order
 * they arrived in.
 */
export function sortRows<Row>(
  rows: readonly Row[],
  valueOf: (row: Row) => SortValue,
  direction: SortDirection,
): Row[] {
  const sign = direction === "ascending" ? 1 : -1;
  return rows
    .map((row) => ({ row, by: valueOf(row) }))
    .sort((a, b) => {
      if (a.by.value === null || b.by.value === null) {
        return (a.by.value === null ? 1 : 0) - (b.by.value === null ? 1 : 0);
      }
      return sign * compareKnown(a.by, b.by);
    })
    .map(({ row }) => row);
}

/** Largest first for a figure, A–Z and earliest first for words and dates. */
function firstDirection(kind: SortValue["kind"]): SortDirection {
  return kind === "money" || kind === "number" ? "descending" : "ascending";
}

/**
 * Pressing a header: its natural direction, then the reverse, then back to
 * the report's own order (`null`). The third press matters because most
 * reports arrive in an order no column describes, and it would otherwise be
 * lost until the screen was reopened.
 */
export function nextSort(
  active: ReportSort | null,
  key: string,
  kind: SortValue["kind"],
): ReportSort | null {
  const first = firstDirection(kind);
  if (active?.key !== key) return { key, direction: first };
  if (active.direction !== first) return null;
  return { key, direction: first === "ascending" ? "descending" : "ascending" };
}

/** W-56: one unknown addend makes the total unknown. Never a sum of the ones that happened to be there. */
export function sumOrNotAvailable(values: readonly (Minor | null)[]): Minor | null {
  let sum = 0n;
  for (const value of values) {
    if (value === null) return null;
    sum += value;
  }
  return sum as Minor;
}
