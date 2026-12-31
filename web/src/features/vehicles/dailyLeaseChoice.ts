import type { BusinessDate } from "@fleetsettle/shared";
import type { VehicleDailyLeaseHistoryRow } from "@fleetsettle/shared/schemas";
import {
  useMutationState,
  type QueryClient,
  type QueryKey,
  type UseQueryResult,
} from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { formatShortDate } from "../../lib/formatShortDate.js";
import type { HeldRequest } from "../../lib/useEntryMutation.js";
import { useKeptWhile } from "../../lib/useKeptWhile.js";
import { agreedAmounts } from "./dailyLeaseAmounts.js";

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
  const hasEnded = row.effectiveTo !== null && row.effectiveTo < today;
  const start = row.effectiveFrom > today ? "Starts" : hasEnded ? "Ran from" : "Running since";
  const lastDay =
    row.effectiveTo === null
      ? "no last day agreed"
      : `last day ${formatShortDate(row.effectiveTo)}`;
  return `${start} ${formatShortDate(row.effectiveFrom)}, ${lastDay}`;
}

/** Whether what a sheet is opened with can be used. */
export type Reading =
  | { kind: "ready" }
  | { kind: "pending" }
  /** To be read, once there is a connection. */
  | { kind: "offline" }
  /** Out of date, and nothing is reading it again. */
  | { kind: "stale"; read: () => void }
  | { kind: "error"; error: unknown; retry: () => void };

export const READY: Reading = { kind: "ready" };

const outOfDate = new WeakMap<QueryClient, WeakSet<object>>();

/**
 * The reads a save has made out of date, by `invalidateQueries`, and that have
 * not been answered since. TanStack Query's own `isInvalidated` does not tell:
 * it is also set when a read only fails, and what was read before is then as
 * good as it was. Nor would a save after such a failure be heard of, so the
 * flag is taken off again. One per query client, and never dropped: a save may
 * be made on another screen.
 */
function madeOutOfDate(queryClient: QueryClient): WeakSet<object> {
  const known = outOfDate.get(queryClient);
  if (known !== undefined) return known;
  const queries = new WeakSet();
  const cache = queryClient.getQueryCache();
  // From before anybody was listening, and so not known to be only a failure.
  for (const query of cache.getAll()) if (query.state.isInvalidated) queries.add(query);
  cache.subscribe((event) => {
    if (event.type !== "updated") return;
    const { query, action } = event;
    if (action.type === "invalidate") queries.add(query);
    else if (action.type === "success") queries.delete(query);
    else if (
      action.type === "error" &&
      !queries.has(query) &&
      isDailyLeaseRead(query.queryKey as QueryKey)
    ) {
      query.setState({ isInvalidated: false });
    }
  });
  outOfDate.set(queryClient, queries);
  return queries;
}

export const dailyLeasesKey = (vehicleId: string) => ["vehicle", vehicleId, "daily-lease"];
export const skipsKey = (dailyLeaseId: string) => ["daily-lease", dailyLeaseId, "exception"];
const isDailyLeaseRead = (key: QueryKey) => key[2] === "daily-lease" || key[2] === "exception";

/**
 * A sheet waits only when there is nothing to use: no list at all, or one older
 * than a save, which may name a daily lease that has just been replaced. A list
 * only being read again, or that could not be, is used as it is: with a weak
 * signal and then none, an entry must still be held (M-61).
 */
export function readingOf(
  queryClient: QueryClient,
  reads: { queryKey: QueryKey; query: UseQueryResult }[],
): Reading {
  const stale = madeOutOfDate(queryClient);
  const cache = queryClient.getQueryCache();
  // Every field is read whatever the others say: a component is drawn again only for those it has read.
  const needed = reads
    .map(({ queryKey, query: { data, isFetching, isPaused, isError, error, refetch } }) => {
      const cached = cache.find({ queryKey });
      const old = cached !== undefined && stale.has(cached);
      return { missing: data === undefined || old, isFetching, isPaused, isError, error, refetch };
    })
    .filter(({ missing }) => missing);
  if (needed.length === 0) return READY;
  if (needed.some(({ isFetching }) => isFetching)) return { kind: "pending" };
  if (needed.some(({ isPaused }) => isPaused)) return { kind: "offline" };
  const read = () => {
    for (const { refetch } of needed) void refetch();
  };
  const failed = needed.find(({ isError }) => isError);
  return failed !== undefined
    ? { kind: "error", error: failed.error, retry: read }
    : { kind: "stale", read };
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

/** M-28: what the newest list says of the daily lease named that the sheet did not say when it opened. */
export interface ChangedSinceOpening {
  /** It is not in the list any more. */
  gone: boolean;
  /** What its driver and dates were. */
  driver?: string;
  dates?: string;
  /** The newest amount agreed for it, when the amounts are not the same. */
  amount?: { minor: string; from: string };
  /** Another daily lease that has the date shown, where this one has not. */
  other?: VehicleDailyLeaseHistoryRow;
}

const amountsOf = (row: VehicleDailyLeaseHistoryRow) =>
  agreedAmounts(row)
    .map(({ dailyLeaseAmountMinor, effectiveFrom }) => ({
      minor: dailyLeaseAmountMinor,
      from: effectiveFrom,
    }))
    .sort((a, b) => (a.from < b.from ? 1 : -1));

function changedSince(
  was: VehicleDailyLeaseHistoryRow,
  now: VehicleDailyLeaseHistoryRow | undefined,
  dailyLeases: VehicleDailyLeaseHistoryRow[],
  date: BusinessDate,
  today: BusinessDate,
): ChangedSinceOpening | null {
  const has = (row: VehicleDailyLeaseHistoryRow) =>
    row.effectiveFrom <= date && (row.effectiveTo === null || row.effectiveTo >= date);
  const [dates, amounts] = [dailyLeaseDates(was, today), amountsOf(was)];
  const [amount] = now === undefined ? [] : amountsOf(now);
  const changed: ChangedSinceOpening = {
    gone: now === undefined,
    ...(now !== undefined && now.driverName !== was.driverName ? { driver: was.driverName } : {}),
    ...(now !== undefined && dailyLeaseDates(now, today) !== dates ? { dates } : {}),
    ...(now !== undefined &&
    amount !== undefined &&
    JSON.stringify(amountsOf(now)) !== JSON.stringify(amounts)
      ? { amount }
      : {}),
  };
  if (!changed.gone && Object.keys(changed).length === 1) return null;
  const other =
    now !== undefined && has(now)
      ? undefined
      : dailyLeases.find((row) => row.id !== was.id && has(row));
  return other === undefined ? changed : { ...changed, other };
}

export interface DailyLeaseEntry {
  reading: Reading;
  options: VehicleDailyLeaseHistoryRow[];
  /** The list has been read, and there is no daily lease in it to act on. */
  nothing: boolean;
  /** The one the sheet acts on; undefined while the list is read, and until one is chosen when none is taken by itself. */
  dailyLease: VehicleDailyLeaseHistoryRow | undefined;
  /** Null when the newest list says of it what the sheet did when it opened. */
  changed: ChangedSinceOpening | null;
  /** One is running, so it was taken without asking. */
  running: boolean;
  /** Chosen or taken, and not begun yet. */
  notBegun: boolean;
  choose: (id: string) => void;
  date: BusinessDate;
  /** The person has yet to set the date: nothing is filled in, and nothing can be saved. */
  dateUnset: boolean;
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
  {
    offers = () => true,
    askForDate = false,
  }: {
    offers?: (row: VehicleDailyLeaseHistoryRow, today: BusinessDate) => boolean;
    /** No date is filled in except for the one running. */
    askForDate?: boolean;
  } = {},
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
  const chosen =
    options.find((row) => row.id === chosenId) ??
    (running || options.length === 1 ? first : undefined);

  // The choice is made from the list the sheet opened with, and does not move.
  // What is said of the one chosen is what the newest list says (M-28), except
  // while the save made in this very sheet is on its way or the sheet slides away.
  const unanswered = useMutationState({
    filters: { mutationKey: ["entry"], status: "pending" },
    select: ({ mutationId, state: { variables } }) => ({
      id: mutationId,
      path: (variables as { request?: HeldRequest } | undefined)?.request?.path,
    }),
  });
  // One sent before this sheet opened is another sheet's, or an earlier entry's.
  const [atOpening, setAtOpening] = useState({ open, unanswered });
  if (atOpening.open !== open) setAtOpening({ open, unanswered });
  const saving = unanswered.some(
    ({ id, path }) =>
      chosen !== undefined &&
      path?.startsWith(`/api/daily-lease/${chosen.id}/`) === true &&
      !atOpening.unanswered.some((one) => one.id === id),
  );
  const newest = useKeptWhile(!open || saving, list);
  const now = (row: VehicleDailyLeaseHistoryRow) =>
    newest.dailyLeases.find(({ id }) => id === row.id);
  const dailyLease = chosen && (now(chosen) ?? chosen);

  const wasDays = held !== undefined && chosen !== undefined ? daysOf(chosen, held) : undefined;
  const notBegun = dailyLease !== undefined && dailyLease.effectiveFrom > today;
  const offered =
    chosen !== undefined && chosen.effectiveFrom > today
      ? (wasDays?.offered ?? wasDays?.first ?? today)
      : today;
  const date = pickedDate ?? offered;
  const dateUnset = askForDate && pickedDate === null && (dailyLease === undefined || notBegun);
  const problem = dailyLease === undefined ? null : problemWith(daysOf(dailyLease, newest), date);
  const changed =
    chosen === undefined
      ? null
      : changedSince(chosen, now(chosen), newest.dailyLeases, date, today);

  return {
    reading: held === undefined ? reading : READY,
    options: options.map((row) => now(row) ?? row),
    nothing: held !== undefined && options.length === 0,
    dailyLease,
    changed,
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
    dateUnset,
    setDate: setPickedDate,
    problem,
    ready: dailyLease !== undefined && changed?.gone !== true && problem === null && !dateUnset,
    today,
  };
}
