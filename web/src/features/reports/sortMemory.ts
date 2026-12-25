import { createContext, useContext, useMemo, useState } from "react";
import type { ReportSort } from "./reportSort.js";

type SetSort = (sort: ReportSort | null) => void;

interface SortMemory {
  sorts: ReadonlyMap<object, ReportSort | null>;
  set: (table: object, sort: ReportSort | null) => void;
}

/**
 * Held by the report, not the table: below the wide width a report shows its
 * chart *or* its table, so narrowing a window takes the table away and, with
 * it, anything only the table knew.
 */
export const SortMemoryContext = createContext<SortMemory | null>(null);

export function useSortMemory(): SortMemory {
  const [sorts, setSorts] = useState<SortMemory["sorts"]>(new Map());
  return useMemo(
    () => ({
      sorts,
      set: (table, sort) => setSorts((was) => new Map(was).set(table, sort)),
    }),
    [sorts],
  );
}

/** `table` tells a report's tables apart: its column list, which each defines once, outside the component. */
export function useChosenSort(table: object): [ReportSort | null, SetSort] {
  const memory = useContext(SortMemoryContext);
  const [own, setOwn] = useState<ReportSort | null>(null);
  if (memory === null) return [own, setOwn];
  return [memory.sorts.get(table) ?? null, (sort) => memory.set(table, sort)];
}
