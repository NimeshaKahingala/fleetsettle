import type { Minor } from "@fleetsettle/shared";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { Fragment } from "react";
import { Money } from "../../components/Money.js";
import { NotAvailable } from "../../components/NotAvailable.js";
import { Card } from "../../design/primitives/Card.js";
import { cn } from "../../lib/cn.js";
import { rowButtonFocus } from "../../lib/rowButtonFocus.js";
import {
  nextSort,
  sortRows,
  sumOrNotAvailable,
  type ReportSort,
  type SortValue,
} from "./reportSort.js";
import { useChosenSort } from "./sortMemory.js";
import { TABLE_WIDE_PX, useContainerAtLeast } from "./useContainerAtLeast.js";
import { usePrinting } from "./usePrinting.js";

interface ReportTableColumnBase {
  key: string;
  header: string;
  align?: "start" | "end";
}

export interface ReportTableRenderColumn<Row> extends ReportTableColumnBase {
  render: (row: Row) => React.ReactNode;
  /** What the column is ordered by in a `sortable` table. Left out, the column has no sort control: rendered markup has no order of its own. */
  sort?: (row: Row) => SortValue;
  money?: undefined;
}

export interface ReportTableMoneyColumn<Row> extends ReportTableColumnBase {
  /**
   * A money column, given as the value rather than rendered markup, so the
   * table can decide cents for the whole column at once.
   *
   * `format`'s own contract is "the moment one figure has cents every figure
   * shows them (M-16)", but a per-cell `<Money>` can only ever see its own
   * value, so nothing was enforcing it: a right-aligned column mixing
   * `Rs 12,500` and `Rs 3,200.50` lines the two up by their last character
   * instead of by place value, which is precisely the comparison a
   * right-aligned `tabular-nums` column exists to make possible.
   */
  money: (row: Row) => Minor | null;
  /** Shown in place of a `null` amount, and of a total that includes one (W-56). */
  unavailable?: string;
  /**
   * What a row adds to the total, for a column where a `null` cell is known to
   * add nothing (GAP-251: a vehicle with no entries yet). Without it one
   * `null` makes the total unknown. A total of nothing but `null` cells stays
   * not available either way.
   */
  addend?: (row: Row) => Minor;
  render?: undefined;
}

export type ReportTableColumn<Row> = ReportTableRenderColumn<Row> | ReportTableMoneyColumn<Row>;

/** A line belonging to a row. Its amounts sit in the table's own columns, so a late cost lands under "Spent" and can never be read as a profit. */
export interface ReportTableDetailLine {
  key: string;
  label: React.ReactNode;
  /** By money column key. A line may have none — it is then a remark. */
  amounts?: Readonly<Record<string, Minor>>;
}

export interface ReportTableProps<Row> {
  columns: ReportTableColumn<Row>[];
  rows: Row[];
  /** Stable per-row key — never the array index, since a report row's own id is what a screen reader announces on re-fetch. */
  rowKey: (row: Row) => string;
  /**
   * M-48: from `TABLE_WIDE_PX` of its own width the table gains a sort
   * control on every column that has an order. Narrower than that it is the
   * form below, unchanged, in the order the rows came in.
   */
  sortable?: boolean;
  /** The order the report already arrives in, so its column can say so from the start. Leave out when no column describes it. */
  defaultSort?: ReportSort;
  /** The phone form of one row, for a report whose rows are cards there. Without it the narrow form is a plain table. */
  card?: (row: Row) => React.ReactNode;
  /** Lines belonging to a row, always shown directly beneath it in the wide form and moving with it when sorted. */
  detail?: (row: Row) => ReportTableDetailLine[];
  /** Names a closing row that adds up every money column, in the wide form. Only for totals the phone form also shows (§14). */
  totalLabel?: string;
  /**
   * Tactile Ops Phase 2 (§5C.9): skips the table's own `Card` wrap for the
   * one place that already provides its own — `VehicleRow` (shared by
   * `VehicleMonthReportScreen`/`VehicleYearReportScreen`) renders this
   * inside its own expanded-row `Card`, and nesting one `Card` in another
   * doubles the border, shadow and padding rather than adding elevation.
   * Every other of the 9 call sites wants the default (unset).
   */
  bare?: boolean;
}

const NOT_RECORDED = "not recorded";

function totalOf<Row>(
  { addend }: ReportTableMoneyColumn<Row>,
  values: readonly (Minor | null)[],
  rows: readonly Row[],
): Minor | null {
  if (addend === undefined) return sumOrNotAvailable(values);
  return values.every((value) => value === null) ? null : sumOrNotAvailable(rows.map(addend));
}

function sortValueOf<Row>(
  column: ReportTableColumn<Row> | undefined,
): ((row: Row) => SortValue) | undefined {
  if (column?.money !== undefined) {
    const { money } = column;
    return (row) => ({ kind: "money", value: money(row) });
  }
  return column?.sort;
}

function MoneyCell({
  value,
  cents,
  unavailable = NOT_RECORDED,
}: {
  value: Minor | null;
  cents: boolean;
  unavailable?: string | undefined;
}) {
  return value === null ? (
    <NotAvailable reason={unavailable} />
  ) : (
    <Money value={value} cents={cents} className="whitespace-nowrap" />
  );
}

/** The arrow is the sign and `aria-sort` the word; the darker label is only an extra (M-15). */
function SortButton({
  label,
  end,
  direction,
  onClick,
}: {
  label: string;
  end: boolean;
  direction: ReportSort["direction"] | undefined;
  onClick: () => void;
}) {
  const Icon =
    direction === undefined ? ChevronsUpDown : direction === "ascending" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-h-tap w-full items-center gap-1 rounded-sm px-2 active:bg-brand-wash",
        rowButtonFocus,
        // Reversed, so a right-aligned heading ends where its figures end.
        end ? "flex-row-reverse text-right" : "text-left",
        direction !== undefined && "text-ink-primary",
      )}
    >
      {label}
      <Icon
        className={cn("size-4 shrink-0", direction === undefined && "text-ink-muted")}
        aria-hidden
      />
    </button>
  );
}

/** The label runs up to the first column the line has an amount in. */
function DetailRow<Row>({
  line,
  columns,
  showsCents,
  last,
}: {
  line: ReportTableDetailLine;
  columns: ReportTableColumn<Row>[];
  showsCents: ReadonlyMap<string, boolean>;
  last: boolean;
}) {
  const amounts = line.amounts ?? {};
  const first = columns.findIndex((col) => amounts[col.key] !== undefined);
  const labelSpan = first === -1 ? columns.length : Math.max(first, 1);
  return (
    <tr className="text-ink-secondary">
      <td colSpan={labelSpan} className={cn("py-1 pr-3 pl-6", last && "pb-3")}>
        {line.label}
      </td>
      {columns.slice(labelSpan).map((col) => {
        const amount = amounts[col.key];
        return (
          <td key={col.key} className="px-3 py-1 text-right align-top tabular-nums">
            {amount !== undefined ? (
              <MoneyCell value={amount} cents={showsCents.get(col.key) ?? false} />
            ) : null}
          </td>
        );
      })}
    </tr>
  );
}

/**
 * B4/§6: the shared table view every chart gets "one tap away" (UI §11.3) —
 * built once, before any chart, so a report defines its columns and reuses
 * them for both forms rather than a bespoke table per screen. This is also
 * §11.2's own accessibility relief for the three chart-palette slots that
 * sit under the 3:1 contrast threshold: a table with plain `--color-ink-*`
 * text carries no such risk. `overflow-x: auto` scrolls the table itself,
 * never the page (§11.3) — a report with more columns than 360px holds
 * scrolls sideways in its own box, the page body does not.
 *
 * Tactile Ops Phase 2 (§6): wrapped in `Card` so reports stop being the one
 * flat outlier among rows/stat tiles that already carry `shadow-card` —
 * §3.3 found 11 report screens rendered no `Card` at all. `Card`'s own
 * `p-4` is overridden to `p-0` here rather than doing a negative-margin
 * bleed on the scroller (§5C.9 offered both): each cell already carries its
 * own `px-2 py-2`, so the table sits flush with `Card`'s border with no
 * separate bleed-and-restore math, and `overflow-hidden` on the same `Card`
 * stops a horizontally-scrolled row from painting over the rounded corners.
 *
 * **Sorting is a view of the rows and nothing else (M-48).** Nothing a report
 * fetches, exports or totals can see it, and it is set aside while the page prints, so paper carries the report's own order
 * whatever the reader last pressed.
 */
export function ReportTable<Row>({
  columns,
  rows,
  rowKey,
  bare = false,
  sortable = false,
  defaultSort,
  card,
  detail,
  totalLabel,
}: ReportTableProps<Row>) {
  const [measureRef, fits] = useContainerAtLeast(TABLE_WIDE_PX);
  const [chosen, setChosen] = useChosenSort(columns);
  const printing = usePrinting();

  const wide = sortable && fits;
  const active = (printing ? null : chosen) ?? defaultSort ?? null;
  const activeValue = sortValueOf(columns.find((col) => col.key === active?.key));
  const shown =
    wide && active !== null && activeValue !== undefined
      ? sortRows(rows, activeValue, active.direction)
      : rows;

  // M-16, decided per column rather than per cell: one row carrying cents
  // puts them on every row of that column, so the figures stay comparable
  // by place value. A column of round thousands still shows no `.00` at all.
  // Each money column's values are parsed once here, not once per cell —
  // `col.money` re-parses a `Minor` string from scratch on every call.
  const details = shown.map((row) => (wide ? (detail?.(row) ?? []) : []));
  const columnValues = new Map<string, (Minor | null)[]>();
  const columnShowsCents = new Map<string, boolean>();
  for (const col of columns) {
    if (col.money !== undefined) {
      const values = shown.map(col.money);
      columnValues.set(col.key, values);
      columnShowsCents.set(
        col.key,
        [...values, ...details.flat().map((line) => line.amounts?.[col.key] ?? null)].some(
          (value) => value !== null && value % 100n !== 0n,
        ),
      );
    }
  }

  const cellPadding = wide ? "px-3 py-2.5" : "px-2 py-2";

  const table = (
    <div className="overflow-x-auto">
      <table className={cn("w-full text-body-sm", !wide && "min-w-max")}>
        <thead>
          <tr className="border-b border-line-strong">
            {columns.map((col) => {
              const kind =
                wide && rows[0] !== undefined ? sortValueOf(col)?.(rows[0]).kind : undefined;
              const direction = active?.key === col.key ? active.direction : undefined;
              return (
                <th
                  key={col.key}
                  scope="col"
                  {...(kind !== undefined ? { "aria-sort": direction ?? "none" } : {})}
                  className={cn(
                    kind !== undefined ? "px-1" : cellPadding,
                    "font-medium text-ink-secondary",
                    col.align === "end" ? "text-right" : "text-left",
                  )}
                >
                  {kind !== undefined ? (
                    <SortButton
                      label={col.header}
                      end={col.align === "end"}
                      direction={direction}
                      onClick={() => setChosen(nextSort(active, col.key, kind))}
                    />
                  ) : (
                    col.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, rowIndex) => {
            const lines = details[rowIndex] ?? [];
            return (
              <Fragment key={rowKey(row)}>
                <tr
                  className={cn(
                    detail === undefined || !wide
                      ? "border-b border-line-hairline last:border-b-0"
                      : // Above the row, so it parts one row's lines from the next row.
                        "border-t border-line-hairline first:border-t-0",
                  )}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cn(
                        cellPadding,
                        "text-ink-primary",
                        col.align === "end" ? "text-right tabular-nums" : "text-left",
                      )}
                    >
                      {col.money !== undefined ? (
                        <MoneyCell
                          value={columnValues.get(col.key)?.[rowIndex] ?? null}
                          cents={columnShowsCents.get(col.key) ?? false}
                          unavailable={col.unavailable}
                        />
                      ) : (
                        col.render(row)
                      )}
                    </td>
                  ))}
                </tr>
                {lines.map((line, lineIndex) => (
                  <DetailRow
                    key={line.key}
                    line={line}
                    columns={columns}
                    showsCents={columnShowsCents}
                    last={lineIndex === lines.length - 1}
                  />
                ))}
              </Fragment>
            );
          })}
        </tbody>
        {wide && totalLabel !== undefined ? (
          <tfoot>
            <tr className="border-t border-line-strong font-medium">
              {columns.map((col, index) =>
                index === 0 ? (
                  <th
                    key={col.key}
                    scope="row"
                    className={cn(cellPadding, "text-left font-medium")}
                  >
                    {totalLabel}
                  </th>
                ) : (
                  <td key={col.key} className={cn(cellPadding, "text-right tabular-nums")}>
                    {col.money !== undefined ? (
                      <MoneyCell
                        value={totalOf(col, columnValues.get(col.key) ?? [], shown)}
                        cents={columnShowsCents.get(col.key) ?? false}
                        unavailable={col.unavailable}
                      />
                    ) : null}
                  </td>
                ),
              )}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );

  const body =
    card !== undefined && !wide ? (
      <div className="flex flex-col gap-2">
        {rows.map((row) => (
          <Fragment key={rowKey(row)}>{card(row)}</Fragment>
        ))}
      </div>
    ) : bare ? (
      table
    ) : (
      <Card className="overflow-hidden p-0">{table}</Card>
    );

  return sortable ? <div ref={measureRef}>{body}</div> : body;
}
