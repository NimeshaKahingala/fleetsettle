import type { BusinessDate } from "@fleetsettle/shared";
import type { VehicleDailyLeaseHistoryRow } from "@fleetsettle/shared/schemas";
import { useEffect, useState } from "react";
import { formatShortDate } from "../../lib/formatShortDate.js";
import { useAtOpening } from "../../lib/useAtOpening.js";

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

/** "Running since 1 Dec 2026, last day 5 Jan 2027"; "Starts 6 Jan 2027, no last day agreed". */
export function dailyLeaseDates(row: VehicleDailyLeaseHistoryRow, today: BusinessDate): string {
  const start = row.effectiveFrom > today ? "Starts" : "Running since";
  const lastDay =
    row.effectiveTo === null
      ? "no last day agreed"
      : `last day ${formatShortDate(row.effectiveTo)}`;
  return `${start} ${formatShortDate(row.effectiveFrom)}, ${lastDay}`;
}

export interface DailyLeaseChoice {
  options: VehicleDailyLeaseHistoryRow[];
  /** The one the sheet acts on; undefined until one is chosen, when there is more than one. */
  dailyLease: VehicleDailyLeaseHistoryRow | undefined;
  choose: (id: string) => void;
  today: BusinessDate;
}

/**
 * GAP-323: which daily lease a sheet acts on. The only one, with nothing to
 * tap; or the one the person chooses, and none before that. ⚑ The one running
 * is not assumed: a next one is there because something is about to change.
 *
 * The list is the one the sheet opened with (M-58), so a read finishing behind
 * it never puts another daily lease under what was typed. `today` is the
 * sheet's own (`useDateAtOpening`): the screen behind may still be on yesterday.
 */
export function useDailyLeaseChoice(
  open: boolean,
  dailyLeases: VehicleDailyLeaseHistoryRow[],
  today: BusinessDate,
): DailyLeaseChoice {
  const options = unendedDailyLeases(useAtOpening(open, dailyLeases), today);
  const [chosenId, setChosenId] = useState<string | null>(null);
  useEffect(() => {
    if (open) setChosenId(null);
  }, [open]);

  return {
    options,
    dailyLease: options.length === 1 ? options[0] : options.find((row) => row.id === chosenId),
    choose: setChosenId,
    today,
  };
}
