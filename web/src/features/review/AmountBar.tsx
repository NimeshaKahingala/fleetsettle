import { cn } from "../../lib/cn.js";
import { barGeometry, type Scale } from "./compareMonths.js";

export interface AmountBarProps {
  value: bigint;
  scale: Scale;
  /** Filled for the month in hand, outlined for the one before: told apart by shape, not hue. */
  look?: "filled" | "outlined";
  className?: string;
}

/**
 * One horizontal bar on a scale its caller shares across every sibling.
 * `reports/charts` has nothing that takes a shared scale, a second series or
 * a loss, and loads a chart library to draw a rectangle; this is a candidate
 * to move there. Decorative by construction: whoever renders it prints the
 * amount beside it. A zero draws the baseline and no bar; a figure that is
 * not available must not render this component at all (§11.4).
 */
export function AmountBar({ value, scale, look = "filled", className }: AmountBarProps) {
  const { zero, start, length } = barGeometry(value, scale);
  return (
    <span aria-hidden data-testid="amount-bar" className={cn("relative block h-3", className)}>
      {value !== 0n ? (
        <span
          className={cn(
            "absolute inset-y-0.5 min-w-0.5 rounded-xs",
            look === "filled" ? "bg-chart-1" : "border-2 border-chart-1",
          )}
          style={{ left: start, width: length }}
        />
      ) : null}
      <span className="absolute inset-y-0 w-px bg-ink-faint" style={{ left: zero }} />
    </span>
  );
}
