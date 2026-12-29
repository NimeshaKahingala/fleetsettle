import { parse, type Minor } from "@fleetsettle/shared";
import type { VehicleMonthResponse } from "@fleetsettle/shared/schemas";

// GAP-260 code-split: these light KPI helpers live apart from VehicleMonthReportScreen
// so the eager dashboard graph (router → trend.ts → compareMonths.ts) can reach them
// without statically importing the chart screen, which would drag recharts into the
// phone's first-load bundle. Keep this module free of any recharts / chart import.

export interface KpiTotals {
  earnedMinor: Minor;
  costsMinor: Minor;
  profitMinor: Minor;
}

/** UC-70's KPI row: earned/spent/profit combined across every returned vehicle — bigint addition, never a `Number` intermediate. */
export function toKpiTotals(vehicles: VehicleMonthResponse["vehicles"]): KpiTotals {
  let earned = 0n;
  let costs = 0n;
  let profit = 0n;
  for (const v of vehicles) {
    earned += parse(v.earnedMinor);
    costs += parse(v.costsMinor);
    profit += parse(v.profitMinor);
  }
  return {
    earnedMinor: earned as Minor,
    costsMinor: costs as Minor,
    profitMinor: profit as Minor,
  };
}

/** GAP-251: why a vehicle with nothing recorded has no figures. The server says which one it is; a screen never infers it from zeros. */
export const NO_ENTRIES_YET = "no entries yet";
/** For a total when no vehicle is listed at all: none had joined, or none was shared with this manager. */
export const NO_VEHICLES = "no vehicles";
