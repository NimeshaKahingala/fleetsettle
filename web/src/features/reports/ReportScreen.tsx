import { useState } from "react";
import { Screen } from "../../design/primitives/Screen.js";
import { cn } from "../../lib/cn.js";
import { rowButtonFocus } from "../../lib/rowButtonFocus.js";
import { useNotRefreshed } from "../../lib/useNotRefreshed.js";
import type { ReportOutput } from "./reportOutput.js";
import { ReportActions, ReportPaper } from "./ReportPaper.js";
import { SortMemoryContext, useSortMemory } from "./sortMemory.js";
import { REPORT_WIDE_PX, useContainerAtLeast } from "./useContainerAtLeast.js";

/**
 * A view, or a function of whether both views are on screen together — for a
 * report whose phone form repeats something in each, which side by side would
 * read as two different figures.
 */
export type ReportView = React.ReactNode | ((wide: boolean) => React.ReactNode);

export interface ReportScreenProps {
  title: string;
  /** "1 Jun – 30 Jun 2026" — the parameters actually used, shown as UI §5.3's own small subtitle. */
  subtitle?: string;
  onBack: () => void;
  /** The report's own date and vehicle fields. Given here, not inside each view, so they are the same fields — focus and all — whichever view or width is showing. */
  controls?: React.ReactNode;
  /** Headline figures: the top of the chart view on a phone, across both views on a wide screen. */
  summary?: React.ReactNode;
  /** Absent for a report that is a work list rather than a visual (UC-74's own "table, not a chart") — no toggle renders, only `table`. */
  chart?: ReportView;
  table: ReportView;
  /**
   * How the two views share a wide screen. `beside`, always; `roomy`, beside
   * only from 960px of content (a 1280px window) and stacked below it, for a
   * chart that needs room at both ends for its names and figures; `stacked`,
   * for a table or a time axis that wants the whole width.
   */
  arrangement?: "beside" | "roomy" | "stacked";
  /** What Download CSV and Print hand over (M-51). Left out while there is nothing to hand over. */
  output?: ReportOutput | undefined;
}

function show(view: ReportView, wide: boolean): React.ReactNode {
  return typeof view === "function" ? view(wide) : view;
}

const BESIDE = {
  beside: "grid-cols-[minmax(0,2fr)_minmax(0,3fr)]",
  roomy: "@min-[960px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]",
  stacked: "",
} as const;

/**
 * UI §5.3: "All share one shell: title, the parameters used…, the primary
 * visual…, and a table-view toggle." One tap between the two (§11.3's
 * accessibility relief for the three low-contrast palette slots) rather
 * than showing both at once, which a 360px screen has no room for.
 *
 * M-48: from `REPORT_WIDE_PX` of content width there is room, so both show
 * and the toggle goes. The report, not the table, holds the reader's sort, so
 * it outlasts the table being put away when a window narrows.
 *
 * M-51: Download CSV and Print show from that same width, by the owner's
 * decision, so the phone form has no trace of them.
 */
export function ReportScreen({
  title,
  subtitle,
  onBack,
  controls,
  summary,
  chart,
  table,
  arrangement = "beside",
  output: read,
}: ReportScreenProps) {
  const [showTable, setShowTable] = useState(false);
  const [measureRef, wide] = useContainerAtLeast(REPORT_WIDE_PX);
  const sortMemory = useSortMemory();
  // M-51: nothing is handed over from a read that failed. A file would not say
  // that it may have changed.
  const note = useNotRefreshed();
  const output = note === null || note.why === "offline" ? read : undefined;
  const chartShown = chart !== undefined && (wide || !showTable);
  const tableShown = chart === undefined || wide || showTable;

  return (
    <Screen title={title} onBack={onBack} contentWidth="wide">
      <div ref={measureRef} className={cn("flex flex-col gap-3", wide && "@container")}>
        {wide && output !== undefined ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-body-sm text-ink-muted">{subtitle}</p>
            <ReportActions title={title} output={output} />
          </div>
        ) : subtitle !== undefined ? (
          <p className="text-body-sm text-ink-muted">{subtitle}</p>
        ) : null}
        {controls !== undefined ? (
          // A date field is no easier to read at 1152px: the form measure (M-45).
          <div className={cn(wide && "max-w-2xl")}>{controls}</div>
        ) : null}
        {summary !== undefined && chartShown ? <div>{summary}</div> : null}
        <div
          className={cn(
            wide && "grid items-start gap-6",
            wide && chart !== undefined && BESIDE[arrangement],
          )}
        >
          {chartShown ? (
            <div key="chart" className="min-w-0">
              <SortMemoryContext value={sortMemory}>{show(chart, wide)}</SortMemoryContext>
            </div>
          ) : null}
          {tableShown ? (
            <div key="table" className="min-w-0">
              <SortMemoryContext value={sortMemory}>{show(table, wide)}</SortMemoryContext>
            </div>
          ) : null}
        </div>
        {chart !== undefined && !wide ? (
          <div
            role="group"
            aria-label="View"
            className="flex rounded-sm border border-line-hairline p-0.5"
          >
            {(["Chart", "Table"] as const).map((label) => (
              <button
                key={label}
                type="button"
                aria-pressed={(label === "Table") === showTable}
                onClick={() => setShowTable(label === "Table")}
                className={cn(
                  "min-h-tap flex-1 rounded-sm px-3 text-body-sm",
                  rowButtonFocus,
                  (label === "Table") === showTable
                    ? "bg-brand-wash font-medium text-brand-ink"
                    : "text-ink-secondary",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {output !== undefined ? <ReportPaper title={title} output={output} /> : null}
    </Screen>
  );
}
