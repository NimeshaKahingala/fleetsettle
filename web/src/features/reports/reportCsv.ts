import { toDecimal } from "@fleetsettle/shared";
import type {
  ReportFileColumn,
  ReportTableDetailLine,
  ReportTableMoneyColumn,
} from "./ReportTable.js";

/**
 * One cell of a downloaded report (M-51). A plain string is words — names,
 * notes, registrations, dates, or the reason a figure is missing — and is
 * made safe to open. `number` is digits this app wrote itself, which a
 * spreadsheet has to be able to add up.
 */
export type FileCell = string | { number: string };

/** What a missing figure says when its column gives no reason of its own. */
export const NOT_RECORDED = "not recorded";

export interface FileTable {
  headers: string[];
  rows: FileCell[][];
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

function toField(cell: FileCell): string {
  // Only digits get past the guard, whatever a column calls itself.
  if (typeof cell !== "string" && PLAIN_NUMBER.test(cell.number)) return cell.number;
  const words = typeof cell === "string" ? cell : cell.number;
  const safe = RUNS_AS_FORMULA.test(words) ? `'${words}` : words;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** RFC 4180: CRLF after every record, quotes only where a field needs them. */
export function toCsv({ headers, rows }: FileTable): string {
  return BOM + [headers, ...rows].map((row) => `${row.map(toField).join(",")}\r\n`).join("");
}

function moneyCell<Row>(column: ReportTableMoneyColumn<Row>, row: Row): FileCell {
  const value = column.money(row);
  // The screen's own words. A sum skips them, so a missing figure is never a 0 (W-56).
  return value === null ? (column.unavailable ?? NOT_RECORDED) : { number: toDecimal(value) };
}

/** A column's place in the file: usually one column, two where the screen writes a pair like "4 / 24", which Excel would read as a date. */
function fileColumnsOf<Row>(
  column: ReportFileColumn<Row>,
): { header: string; value: (row: Row) => FileCell }[] {
  const header = headerWithUnit(column);
  if (column.money !== undefined) return [{ header, value: (row) => moneyCell(column, row) }];
  if (column.figure !== undefined) {
    const { figure, unavailable } = column;
    return [
      {
        header,
        value: (row) => {
          const digits = figure(row);
          return digits === null ? unavailable : { number: digits };
        },
      },
    ];
  }
  return column.file ?? [{ header, value: column.text }];
}

/** The currency or unit goes in the heading, so the cells stay numbers. */
function headerWithUnit<Row>(column: ReportFileColumn<Row>): string {
  if (column.money !== undefined) return `${column.header} (Rs)`;
  return column.unit === undefined ? column.header : `${column.header} (${column.unit})`;
}

export interface FileTableSource<Row> {
  columns: ReportFileColumn<Row>[];
  /** In the report's own order: a sort is a view, and the file never sees it (M-48). */
  rows: Row[];
  detail?: (row: Row) => ReportTableDetailLine[];
  /** The money columns whose parts `detail` lists, by key. */
  detailColumns?: readonly string[];
  /** Whether those lines can belong to an earlier month. The columns are the report's, not the day's: one that is empty today is still there. */
  detailMonths?: boolean;
}

/**
 * The file's version of a report's table.
 *
 * A row's own lines become rows of their own: the first column repeats, so
 * each stands alone, and "Line" says what it is. Their amounts are parts of
 * the figure above, so they go in "Included in …" columns, never in the
 * figure's own column, where a sum would count them twice. The closing total
 * is left out for the same reason: the column adds up to it.
 */
export function toFileTable<Row>({
  columns,
  rows,
  detail,
  detailColumns = [],
  detailMonths = false,
}: FileTableSource<Row>): FileTable {
  const fileColumns = columns.flatMap(fileColumnsOf);
  const own = (row: Row) => fileColumns.map((column) => column.value(row));
  const headers = fileColumns.map((column) => column.header);
  if (detail === undefined) return { headers, rows: rows.map(own) };

  const [firstHeader = "", ...otherHeaders] = headers;
  const parts = columns.filter((column) => detailColumns.includes(column.key));
  const blanks = otherHeaders.map(() => "");
  const month = (value: string) => (detailMonths ? [value] : []);
  return {
    headers: [
      firstHeader,
      "Line",
      ...otherHeaders,
      ...parts.map((column) => `Included in ${column.header.toLowerCase()} (Rs)`),
      ...month("Belongs to"),
    ],
    rows: rows.flatMap((row) => {
      const [first = "", ...others] = own(row);
      return [
        [first, firstHeader, ...others, ...parts.map(() => ""), ...month("")],
        ...detail(row)
          // "The figures above already allow for these" is what the "Included in …" headings say.
          .filter((line) => line.heading !== true)
          .map((line) => [
            first,
            line.text,
            ...blanks,
            ...parts.map((column) => {
              const amount = line.amounts?.[column.key];
              return amount === undefined ? "" : { number: toDecimal(amount) };
            }),
            ...month(line.belongsTo ?? ""),
          ]),
      ];
    }),
  };
}

/** ASCII letters and digits only; anything else, a Sinhala registration included, becomes a hyphen or nothing. */
function slug(words: string): string {
  return words
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-|-$/g, "");
}

/** What a report is saved as, by either button, before `.csv` or `.pdf`. */
export function reportFileStem(...parts: (string | undefined)[]): string {
  const name = parts.map((part) => slug(part ?? "")).filter((part) => part !== "");
  return ["fleetsettle", ...name].join("-");
}
