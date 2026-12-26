import type { DayRecordResponse } from "@fleetsettle/shared/schemas";

/** One recorded day's state in words, for the single day card and for "Confirm all" once recorded. */
export function dayStateLabel(state: DayRecordResponse["state"]): string {
  switch (state) {
    case "did_not_run":
      return "Didn't run";
    case "ran_unpaid":
      return "Confirmed — unpaid";
    case "ran_paid_short":
      return "Confirmed — paid short";
    case "ran_paid_full":
      return "Confirmed";
    case "open":
    case "paused_for_trip":
      return "Confirmed";
  }
}
