import { addDays, asBusinessDate } from "@fleetsettle/shared";

const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const format = (date: string): string => day.format(new Date(`${date}T00:00:00Z`));

/**
 * Business dates in words: "17 Dec–20 Dec, 22 Dec". Only days that follow one
 * another become a range, because a range that skipped a day would claim it.
 */
export function describeDates(dates: string[]): string {
  const runs: [string, string][] = [];
  for (const date of [...new Set(dates)].sort()) {
    const run = runs.at(-1);
    if (run !== undefined && addDays(asBusinessDate(run[1]), 1) === date) run[1] = date;
    else runs.push([date, date]);
  }
  return runs
    .map(([from, to]) => (from === to ? format(from) : `${format(from)}–${format(to)}`))
    .join(", ");
}
