import { format, type Minor } from "@fleetsettle/shared";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Money } from "../../components/Money.js";
import { NotAvailable } from "../../components/NotAvailable.js";
import { cn } from "../../lib/cn.js";
import { formatPeriodLabel } from "../../lib/formatPeriodLabel.js";
import { AmountBar } from "./AmountBar.js";
import {
  axisForMeasures,
  changeBetween,
  type Axis,
  type Figure,
  type Measure,
} from "./compareMonths.js";

/** §8.2: a negative amount carries a word as well as its sign. */
export function AmountWithWord({ value, cents }: { value: Minor; cents?: boolean }) {
  return (
    <>
      {value < 0n ? <span className="text-caption text-ink-secondary">loss </span> : null}
      <Money value={value} {...(cents !== undefined ? { cents } : {})} />
    </>
  );
}

export interface ComparedMonths {
  /** `period_start` of each month. */
  current: string;
  previous: string | undefined;
}

function ChangeText({ measure }: { measure: Measure }) {
  const { current, previous } = measure;
  if (previous === undefined) return null;
  if ("missing" in current || "missing" in previous) {
    return <NotAvailable reason="can't compare" className="text-caption" />;
  }
  const { direction, amount, percent } = changeBetween(current.value, previous.value);
  if (direction === "same") return <span className="text-caption text-ink-muted">No change</span>;
  const Arrow = direction === "up" ? ArrowUp : ArrowDown;
  return (
    <span className="flex items-center gap-1 text-caption text-ink-secondary tabular-nums">
      <Arrow className="size-3" aria-hidden />
      {percent !== null ? `${percent} · ` : ""}Rs {format(amount)}{" "}
      {direction === "up" ? "more" : "less"}
    </span>
  );
}

function FigureLine({
  figure,
  month,
  look,
  axis,
  bars,
  drawBars,
  trackRef,
}: {
  figure: Figure;
  month: string | undefined;
  look: "filled" | "outlined";
  axis: Axis;
  bars: boolean;
  drawBars: boolean;
  trackRef: React.Ref<HTMLSpanElement> | undefined;
}) {
  const label = month !== undefined ? formatPeriodLabel(month) : "Last month";
  return (
    <div className="flex items-center gap-2 text-body-sm">
      <span className="w-8 shrink-0 text-caption text-ink-muted">
        <span aria-hidden>{month !== undefined ? label.slice(0, 3) : "Last"}</span>
        <span className="sr-only">{label}</span>
      </span>
      {"missing" in figure ? (
        <NotAvailable reason={figure.missing} />
      ) : (
        <>
          {bars ? (
            <AmountBar
              value={figure.value}
              scale={axis.scale}
              look={look}
              drawn={drawBars}
              {...(trackRef !== undefined ? { trackRef } : {})}
              className="min-w-0 flex-1"
            />
          ) : null}
          {/* The reserved width may shrink, never the amount: short of room it
              wraps between words, and every line gives up the same amount of
              track, so the bars stay on one scale. */}
          <span
            className="ml-auto text-right"
            style={bars ? { width: axis.amountWidth } : undefined}
          >
            <AmountWithWord value={figure.value} cents={axis.cents} />
          </span>
        </>
      )}
    </div>
  );
}

export interface MonthComparisonProps {
  /** Whose figures these are — the group's accessible name. */
  subject: string;
  measures: Measure[];
  months: ComparedMonths;
  /** Shared by every sibling panel. Omitted, the panel prints its figures without bars. */
  axis?: Axis;
  /** From `useTrackFits`: false leaves the amounts to speak for themselves. */
  drawBars?: boolean;
  trackRef?: React.Ref<HTMLSpanElement>;
  className?: string;
}

/**
 * M-49: this month beside last month, one measure at a time. Chart and table
 * in one: every bar has its amount printed next to it, so nothing here is
 * readable only by eye, colour or hover.
 */
export function MonthComparison({
  subject,
  measures,
  months,
  axis,
  drawBars = true,
  trackRef,
  className,
}: MonthComparisonProps) {
  const shared = axis ?? axisForMeasures(measures);
  return (
    <div
      role="group"
      aria-label={`${subject}, month by month`}
      className={cn("grid gap-x-6 gap-y-3", className)}
    >
      {measures.map((measure) => (
        <div key={measure.key} className="min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2">
            <span className="text-body-sm font-medium text-ink-primary">{measure.label}</span>
            <ChangeText measure={measure} />
          </div>
          <FigureLine
            figure={measure.current}
            month={months.current}
            look="filled"
            axis={shared}
            bars={axis !== undefined}
            drawBars={drawBars}
            trackRef={trackRef}
          />
          {measure.previous !== undefined ? (
            <FigureLine
              figure={measure.previous}
              month={months.previous}
              look="outlined"
              axis={shared}
              bars={axis !== undefined}
              drawBars={drawBars}
              trackRef={trackRef}
            />
          ) : null}
        </div>
      ))}
    </div>
  );
}

function Swatch({ look }: { look: "filled" | "outlined" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block h-2.5 w-5 shrink-0 rounded-xs",
        look === "filled" ? "bg-chart-1" : "border-2 border-chart-1",
      )}
    />
  );
}

/** The key to every bar beneath it, and the two things a reader could otherwise assume wrongly: the scale, and that both months are complete. */
export function ComparisonKey({
  months,
  stillOpen,
  bars,
  className,
}: {
  months: ComparedMonths;
  stillOpen: boolean;
  /** False when none are drawn: the key then names the months and promises no scale. */
  bars: boolean;
  className?: string;
}) {
  const current = formatPeriodLabel(months.current);
  return (
    <div className={cn("flex-wrap gap-x-4 gap-y-1 text-caption text-ink-secondary", className)}>
      <span className="flex items-center gap-1.5">
        {bars ? <Swatch look="filled" /> : null} {current}
        {stillOpen ? ", still open: only what has been recorded so far" : ""}
      </span>
      {months.previous !== undefined ? (
        <span className="flex items-center gap-1.5">
          {bars ? <Swatch look="outlined" /> : null} {formatPeriodLabel(months.previous)}
        </span>
      ) : (
        <span>No earlier month to compare with</span>
      )}
      {bars ? <span>All vehicle bars share one scale</span> : null}
    </div>
  );
}
