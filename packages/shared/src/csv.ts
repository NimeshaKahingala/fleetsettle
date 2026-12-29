/**
 * How every file this app hands to a spreadsheet is written (UI M-51). One
 * rule for the reports built in the browser and the transactions file built by
 * the Worker, so neither can be safe to open while the other is not (GAP-270).
 */

/**
 * One cell. A plain string is words — names, notes, registrations, dates, or
 * the reason a figure is missing — and is made safe to open. `number` is digits
 * this app wrote itself, which a spreadsheet has to be able to add up.
 */
export type CsvCell = string | { number: string };

export interface CsvTable {
  headers: string[];
  rows: CsvCell[][];
}

/** Lets a spreadsheet know the file is UTF-8. Without it Excel shows a Sinhala or Tamil name as noise. */
const BOM = "\uFEFF";

/**
 * What a spreadsheet would run instead of show (CWE-1236): a sign at the
 * front, or behind spaces that a spreadsheet trims away. The last four are the
 * full-width forms, which some keyboards type and Excel reads as the plain ones.
 */
const RUNS_AS_FORMULA = /^(?:[\t\r\n]|\s*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20])/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

function toField(cell: CsvCell): string {
  // Only digits get past the guard, whatever a column calls itself.
  if (typeof cell !== "string" && PLAIN_NUMBER.test(cell.number)) return cell.number;
  const words = typeof cell === "string" ? cell : cell.number;
  const safe = RUNS_AS_FORMULA.test(words) ? `'${words}` : words;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** RFC 4180: CRLF after every record, quotes only where a field needs them. */
export function toCsv({ headers, rows }: CsvTable): string {
  return BOM + [headers, ...rows].map((row) => `${row.map(toField).join(",")}\r\n`).join("");
}
