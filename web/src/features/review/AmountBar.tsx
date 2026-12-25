import { cn } from "../../lib/cn.js";
import { barGeometry, type Scale } from "./compareMonths.js";

export interface AmountBarProps {
  value: bigint;
  scale: Scale;
  /** Filled for the month in hand, outlined for the one before: told apart by shape, not hue. */
  look?: "filled" | "outlined";
  /** False keeps the empty track and draws nothing in it — see `useTrackFits`. */
  drawn?: boolean;
  trackRef?: React.Ref<HTMLSpanElement>;
  className?: string;
}

/**
 * One horizontal bar on a scale its caller shares across every sibling.
 * `reports/charts` has nothing that takes a shared scale, a second series or
 * a loss, and loads a chart library to draw a rectangle; this is a candidate
 * to move there. Decorative by construction: whoever renders it prints the
 * amount beside it. A zero draws the baseline and no bar; a figure that is
 * not available must not render this component at all (§11.4).
 *
 * The 4px minimum is the same for both looks: it is the least an outline's
 * two borders can take, and a smaller one for the filled look would draw the
 * same amount at two lengths. A loss is placed by its right edge, so that
 * minimum never pushes it across the zero line.
 */
export function AmountBar({
  value,
  scale,
  look = "filled",
  drawn = true,
  trackRef,
  className,
}: AmountBarProps) {
  const { zero, length } = barGeometry(value, scale);
  return (
    <span ref={trackRef} aria-hidden data-testid="bar-track" className={cn("block h-3", className)}>
      {drawn ? (
        <span data-testid="amount-bar" className="relative block h-full">
          {value !== 0n ? (
            <span
              className={cn(
                "absolute inset-y-0.5 min-w-1 rounded-xs",
                look === "filled" ? "bg-chart-1" : "border-2 border-chart-1",
              )}
              style={{
                width: length,
                ...(value < 0n ? { right: `calc(100% - ${zero})` } : { left: zero }),
              }}
            />
          ) : null}
          <span className="absolute inset-y-0 w-px bg-ink-faint" style={{ left: zero }} />
        </span>
      ) : null}
    </span>
  );
}
