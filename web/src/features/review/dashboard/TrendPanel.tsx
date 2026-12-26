import { NotAvailable } from "../../../components/NotAvailable.js";
import { Provisional } from "../../../components/Provisional.js";
import { QueryStateFailure } from "../../../components/QueryState.js";
import { cn } from "../../../lib/cn.js";
import { formatPeriodLabel } from "../../../lib/formatPeriodLabel.js";
import { rowButtonFocus } from "../../../lib/rowButtonFocus.js";
import { NO_ENTRIES_YET } from "../../reports/VehicleMonthReportScreen.js";
import { AmountWithWord } from "../MonthComparison.js";
import { axisOver, type Figure } from "../compareMonths.js";
import { MonthColumns } from "./MonthColumns.js";
import { Panel } from "./Panel.js";
import type { Trend, TrendMonth } from "./trend.js";

const MONTH_REPORT = "How was this month";

const isOpen = (month: TrendMonth) => month.period.status === "open";

function hasFigure(months: TrendMonth[], vehicleId: string): boolean {
  return months.some(({ figures }) => {
    const figure = figures?.vehicles.get(vehicleId);
    return figure !== undefined && "value" in figure;
  });
}

/**
 * M-52: earned, spent and what is left, month by month, for the fleet and for
 * each vehicle. Drawn once and printed once: the columns show the shape and
 * the table beneath is every figure in them. Each month's name opens that
 * month's own report, which prints the same row.
 */
export function TrendPanel({
  trend,
  onOpenMonth,
}: {
  trend: Trend;
  onOpenMonth: (periodId: string) => void;
}) {
  const { months } = trend;
  const last = months.at(-1);
  if (last === undefined) return null;

  const failed = months.flatMap(({ period, read }) =>
    read.kind === "error" ? [{ period, error: read.error, retry: read.retry }] : [],
  );
  const firstFailure = failed[0];
  const report = { name: MONTH_REPORT, open: () => onOpenMonth(last.period.id) };
  const failure =
    firstFailure !== undefined ? (
      <QueryStateFailure
        error={firstFailure.error}
        retry={() => {
          for (const f of failed) f.retry();
        }}
        of={
          failed.length === 1
            ? formatPeriodLabel(firstFailure.period.periodStart)
            : `${failed.length.toString()} of these months`
        }
      />
    ) : null;

  if (months.every((m) => m.figures === undefined)) {
    return (
      <Panel title="Profit by month" report={report}>
        {failure ?? <p className="text-body text-ink-muted">Loading…</p>}
      </Panel>
    );
  }

  // A vehicle with no figure in any month has nothing to draw: it is named once, with its reason.
  const vehicles = trend.vehicles.filter(({ vehicleId }) => hasFigure(months, vehicleId));
  const without = trend.vehicles.filter(({ vehicleId }) => !hasFigure(months, vehicleId));

  const profitOf = (month: TrendMonth, vehicleId: string | undefined): Figure | undefined =>
    vehicleId === undefined ? month.figures?.profit : month.figures?.vehicles.get(vehicleId);
  const charts = [
    { id: undefined, name: "All vehicles" },
    ...vehicles.map((v) => ({ id: v.vehicleId, name: v.registration })),
  ].map((chart) => ({ ...chart, figures: months.map((m) => profitOf(m, chart.id)) }));

  const amounts = (figures: (Figure | undefined)[]) =>
    figures.flatMap((f) => (f !== undefined && "value" in f ? [f.value] : []));
  const { scale } = axisOver(amounts(charts.flatMap((c) => c.figures)));
  const { cents } = axisOver(
    amounts([
      ...charts.flatMap((c) => c.figures),
      ...months.flatMap((m) => [m.figures?.earned, m.figures?.spent]),
    ]),
  );
  const late = months.some((m) => m.figures?.late === true);

  return (
    <Panel title="Profit by month" report={report}>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-x-6 gap-y-4">
        {charts.map((chart) => (
          <div key={chart.id ?? "all"} className="min-w-0">
            <p className="pb-1 text-label font-medium text-ink-secondary">{chart.name}</p>
            <MonthColumns
              scale={scale}
              months={months.map((m, i) => {
                const figure = chart.figures[i];
                return {
                  key: m.period.id,
                  label: formatPeriodLabel(m.period.periodStart).slice(0, 3),
                  value: figure !== undefined && "value" in figure ? figure.value : undefined,
                  open: isOpen(m),
                };
              })}
            />
          </div>
        ))}
      </div>
      {without.map((v) => (
        <p key={v.vehicleId} className="flex gap-3 text-body-sm text-ink-secondary">
          {v.registration} <NotAvailable reason={NO_ENTRIES_YET} />
        </p>
      ))}
      <p className="text-caption text-ink-secondary">
        All columns share one scale. A loss hangs below the line, and a dash is a month with no
        figure.
        {isOpen(last)
          ? ` ${formatPeriodLabel(last.period.periodStart)} is still open: only what has been recorded so far.`
          : ""}
      </p>

      {/* §11.3: a chart or table wider than its card scrolls inside it, never the page. */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-body-sm">
          <caption className="sr-only">Earned, spent and profit by month</caption>
          <thead>
            <tr className="text-label text-ink-secondary">
              <td />
              <th scope="colgroup" colSpan={3} className="px-2 pb-1 text-right font-medium">
                All vehicles
              </th>
              {vehicles.length > 0 ? (
                <th
                  scope="colgroup"
                  colSpan={vehicles.length}
                  className="border-l border-line-hairline px-2 pb-1 text-right font-medium"
                >
                  Profit by vehicle
                </th>
              ) : null}
            </tr>
            <tr className="border-b border-line-strong text-label text-ink-secondary">
              <th scope="col" className="py-2 pr-3 text-left font-medium">
                Month
              </th>
              {["Earned", "Spent", "Profit"].map((name) => (
                <th key={name} scope="col" className="px-2 py-2 text-right font-medium">
                  {name}
                </th>
              ))}
              {vehicles.map((v, i) => (
                <th
                  key={v.vehicleId}
                  scope="col"
                  className={cn(
                    "px-2 py-2 text-right font-medium whitespace-nowrap",
                    i === 0 && "border-l border-line-hairline",
                  )}
                >
                  {v.registration}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...months].reverse().map((month) => (
              <MonthRow
                key={month.period.id}
                month={month}
                vehicleIds={vehicles.map((v) => v.vehicleId)}
                cents={cents}
                onOpen={() => onOpenMonth(month.period.id)}
              />
            ))}
          </tbody>
        </table>
      </div>
      {late ? (
        <p className="text-caption text-ink-muted">
          The figures above already allow for the late entries. Open a month to see them.
        </p>
      ) : null}
      {failure}
    </Panel>
  );
}

function MonthRow({
  month,
  vehicleIds,
  cents,
  onOpen,
}: {
  month: TrendMonth;
  vehicleIds: string[];
  cents: boolean;
  onOpen: () => void;
}) {
  const { figures, read } = month;
  const open = isOpen(month);
  // Short of room an amount wraps between its words, never inside a figure (§8.2).
  const cell = (key: string, figure: Figure | undefined, className?: string) => (
    <td key={key} className={cn("px-2 text-right", className)}>
      {figure === undefined ? null : "missing" in figure ? (
        // Two words a line at most: the reason must not set the column's width.
        <NotAvailable reason={figure.missing} className="max-w-28 whitespace-normal" />
      ) : open ? (
        <Provisional>
          <span>
            <AmountWithWord value={figure.value} cents={cents} />
          </span>
        </Provisional>
      ) : (
        <AmountWithWord value={figure.value} cents={cents} />
      )}
    </td>
  );
  return (
    <tr className="border-b border-line-hairline last:border-b-0">
      {/* The padding is the 8px between one month's button and the next. */}
      <th scope="row" className="py-1 pr-3 text-left font-normal whitespace-nowrap">
        <button
          type="button"
          onClick={onOpen}
          className={cn(
            "flex min-h-tap min-w-tap flex-col items-start justify-center rounded-sm text-brand-ink underline decoration-line-strong underline-offset-4 active:bg-brand-wash",
            rowButtonFocus,
          )}
        >
          {formatPeriodLabel(month.period.periodStart)}
        </button>
        {open || figures?.late === true ? (
          <span className="block pb-1 text-caption text-ink-muted">
            {[open ? "still open" : "", figures?.late === true ? "has late entries" : ""]
              .filter((note) => note !== "")
              .join(" · ")}
          </span>
        ) : null}
      </th>
      {figures === undefined ? (
        <td colSpan={3 + vehicleIds.length} className="px-2 text-right text-ink-muted">
          {read.kind === "error" ? "Couldn’t be loaded" : "Loading…"}
        </td>
      ) : (
        <>
          {cell("earned", figures.earned)}
          {cell("spent", figures.spent)}
          {cell("profit", figures.profit, "font-medium")}
          {vehicleIds.map((id, i) =>
            cell(id, figures.vehicles.get(id), i === 0 ? "border-l border-line-hairline" : ""),
          )}
        </>
      )}
    </tr>
  );
}
