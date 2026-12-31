import type { BusinessDate } from "@fleetsettle/shared";
import type { VehicleDailyLeaseHistoryRow } from "@fleetsettle/shared/schemas";
import type { QueryClient, QueryKey, UseQueryResult } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { formatShortDate } from "../../lib/formatShortDate.js";

/**
 * GAP-293: a vehicle's daily leases whose last day has not passed, first to
 * start first. They never overlap (DM §7), so one running today is the first,
 * and with none running the first is the next to start.
 */
export function unendedDailyLeases(
  dailyLeases: VehicleDailyLeaseHistoryRow[],
  today: BusinessDate,
): VehicleDailyLeaseHistoryRow[] {
  return dailyLeases
    .filter((row) => row.effectiveTo === null || row.effectiveTo >= today)
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : 1));
}

/** GAP-264: one that ends today has nothing left to end. */
export const canBeEnded = (row: VehicleDailyLeaseHistoryRow, today: BusinessDate): boolean =>
  row.effectiveTo !== today;

/** "Running since 1 Dec 2026, last day 5 Jan 2027"; "Starts 6 Jan 2027, no last day agreed". */
export function dailyLeaseDates(row: VehicleDailyLeaseHistoryRow, today: BusinessDate): string {
  const start = row.effectiveFrom > today ? "Starts" : "Running since";
  const lastDay =
    row.effectiveTo === null
      ? "no last day agreed"
      : `last day ${formatShortDate(row.effectiveTo)}`;
  return `${start} ${formatShortDate(row.effectiveFrom)}, ${lastDay}`;
}

/** Whether what a sheet is opened with can be trusted yet. */
export type Reading =
  | { kind: "ready" }
  | { kind: "pending" }
  /** A save has ended since it was read, and nothing is reading it again. */
  | { kind: "stale"; read: () => void }
  | { kind: "error"; error: unknown; retry: () => void };

export const READY: Reading = { kind: "ready" };

/**
 * Not only "has it loaded": a list being read again, or older than a save, may
 * name a daily lease that has just been replaced. A read waiting for a
 * connection is that only when a save has ended since the last one.
 */
export function readingOf(
  queryClient: QueryClient,
  reads: { queryKey: QueryKey; query: UseQueryResult }[],
): Reading {
  if (reads.some(({ query }) => query.isFetching)) return { kind: "pending" };
  const failed = reads.find(({ query }) => query.isError);
  const readAll = () => {
    for (const { query } of reads) void query.refetch();
  };
  if (failed !== undefined) return { kind: "error", error: failed.query.error, retry: readAll };
  const stale = reads.filter(
    ({ queryKey }) => queryClient.getQueryState(queryKey)?.isInvalidated === true,
  );
  if (stale.length === 0) return READY;
  return stale.some(({ query }) => query.isPaused)
    ? { kind: "pending" }
    : { kind: "stale", read: readAll };
}

/**
 * M-58, for what may still be on its way: `value` as it was the first time it
 * was fresh while the sheet was open, for as long as it is open and while it
 * slides away. Undefined until then.
 */
function useOnceFresh<T>(open: boolean, value: T, fresh: boolean): T | undefined {
  const take = (): T | undefined => (open && fresh ? value : undefined);
  const [held, setHeld] = useState(() => ({ open, value: take() }));
  if (held.open !== open) {
    setHeld({ open, value: open ? take() : held.value });
  } else if (open && held.value === undefined && fresh) {
    setHeld({ open, value });
  }
  return held.value;
}

/** The dates a sheet can save for one daily lease. */
export interface SavableDays {
  first: BusinessDate;
  /** Null when there is no last one. */
  last: BusinessDate | null;
  /** Days in between that are not to be had. */
  taken?: string[];
  /** What is offered on one that has not begun, if not `first`; null when there is no day left. */
  offered?: BusinessDate | null;
}

/** Why the date shown cannot be saved. `none`: no date can. */
export type DateProblem = "none" | "early" | "late" | "taken";

function problemWith(days: SavableDays, date: BusinessDate): DateProblem | null {
  if (days.offered === null || (days.last !== null && days.first > days.last)) return "none";
  if (date < days.first) return "early";
  if (days.last !== null && date > days.last) return "late";
  return days.taken?.includes(date) === true ? "taken" : null;
}

export interface DailyLeaseEntry {
  reading: Reading;
  options: VehicleDailyLeaseHistoryRow[];
  /** The one the sheet acts on; undefined while the list is read, and until one is chosen when none is taken by itself. */
  dailyLease: VehicleDailyLeaseHistoryRow | undefined;
  /** One is running, so it was taken without asking. */
  running: boolean;
  /** Chosen or taken, and not begun yet. */
  notBegun: boolean;
  choose: (id: string) => void;
  date: BusinessDate;
  setDate: (date: BusinessDate) => void;
  problem: DateProblem | null;
  /** There is a daily lease, and the date can be saved for it. */
  ready: boolean;
  today: BusinessDate;
}

/**
 * GAP-323: which daily lease a sheet acts on, and from which day. The one
 * running, or the only one; with none running and more than one agreed ahead,
 * the one the person chooses and none before that. ⚑ The one running is taken
 * without asking: the sheet names it, and another is one tap away.
 *
 * `today` is the sheet's own (`useDateAtOpening`): the screen behind may still
 * be on yesterday.
 */
export function useDailyLeaseEntry<TList extends { dailyLeases: VehicleDailyLeaseHistoryRow[] }>(
  open: boolean,
  today: BusinessDate,
  list: TList,
  reading: Reading,
  daysOf: (row: VehicleDailyLeaseHistoryRow, list: TList) => SavableDays,
  offers: (row: VehicleDailyLeaseHistoryRow, today: BusinessDate) => boolean = () => true,
): DailyLeaseEntry {
  const held = useOnceFresh(open, list, reading.kind === "ready");
  const [chosenId, setChosenId] = useState<string | null>(null);
  // Null until the person sets it, so it follows the daily lease.
  const [pickedDate, setPickedDate] = useState<BusinessDate | null>(null);
  useEffect(() => {
    if (!open) return;
    setChosenId(null);
    setPickedDate(null);
  }, [open]);

  // After an answer that never came, reading again waits for every sheet to
  // close (GAP-271), so this one has to ask for itself.
  const waiting = open && held === undefined;
  useEffect(() => {
    if (waiting && reading.kind === "stale") reading.read();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `read` is new at every render; once per time it is found stale
  }, [waiting, reading.kind]);

  const options =
    held === undefined
      ? []
      : unendedDailyLeases(held.dailyLeases, today).filter((row) => offers(row, today));
  const [first] = options;
  const running = first !== undefined && first.effectiveFrom <= today;
  const dailyLease =
    options.find((row) => row.id === chosenId) ??
    (running || options.length === 1 ? first : undefined);
  const days =
    held !== undefined && dailyLease !== undefined ? daysOf(dailyLease, held) : undefined;
  const notBegun = dailyLease !== undefined && dailyLease.effectiveFrom > today;
  const offered = notBegun ? (days?.offered ?? days?.first ?? today) : today;
  const date = pickedDate ?? offered;
  const problem = days === undefined ? null : problemWith(days, date);

  return {
    reading: held === undefined ? reading : READY,
    options,
    dailyLease,
    running,
    notBegun,
    choose: (id) => {
      const row = options.find((option) => option.id === id);
      if (held === undefined || row === undefined) return;
      // A date set for another one is kept only where it can be saved.
      if (pickedDate !== null && problemWith(daysOf(row, held), pickedDate) !== null) {
        setPickedDate(null);
      }
      setChosenId(id);
    },
    date,
    setDate: setPickedDate,
    problem,
    ready: dailyLease !== undefined && problem === null,
    today,
  };
}
