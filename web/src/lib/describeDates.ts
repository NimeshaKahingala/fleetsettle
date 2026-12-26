import { addDays, asBusinessDate } from "@fleetsettle/shared";

const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const format = (date: string): string => day.format(new Date(`${date}T00:00:00Z`));

/** `YYYY-MM-DD` in code-unit order is date order, in every locale. */
const byDate = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** As many separate runs of dates as fit two lines on a 320px screen. */
const MOST_RUNS = 3;

/**
 * Business dates in words: "17 Dec–20 Dec, 22 Dec". Only days that follow one
 * another become a range, because a range that skipped a day would claim it.
 * Past three runs it gives the ends and says so: "1 Dec to 23 Dec, not every day".
 */
export function describeDates(dates: string[]): string {
  const runs: [string, string][] = [];
  for (const date of [...new Set(dates)].sort(byDate)) {
    const run = runs.at(-1);
    if (run !== undefined && addDays(asBusinessDate(run[1]), 1) === date) run[1] = date;
    else runs.push([date, date]);
  }
  const first = runs[0];
  const last = runs.at(-1);
  if (runs.length > MOST_RUNS && first !== undefined && last !== undefined) {
    return `${format(first[0])} to ${format(last[1])}, not every day`;
  }
  return runs
    .map(([from, to]) => (from === to ? format(from) : `${format(from)}–${format(to)}`))
    .join(", ");
}
