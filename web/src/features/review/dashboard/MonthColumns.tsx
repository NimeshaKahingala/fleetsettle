import { Provisional } from "../../../components/Provisional.js";
import { barGeometry, type Scale } from "../compareMonths.js";

export interface MonthColumn {
  key: string;
  /** Three letters: the column is too narrow for more, and the page names each month in full. */
  label: string;
  /** Undefined: no figure for this month, or not read. */
  value: bigint | undefined;
  /** Printed over the column, for a count short enough to fit. */
  mark?: string;
  open: boolean;
}

/**
 * M-52: one column per month, `AmountBar`'s geometry stood upright, so the
 * height is a `bigint` ratio worked out in CSS and no amount becomes a
 * `number`. A month with no figure has a dash and **no baseline**; a real zero
 * has its baseline, no column and a printed 0. A loss hangs below the line. Decorative:
 * whoever draws it prints the same figures beside it.
 */
export function MonthColumns({ months, scale }: { months: MonthColumn[]; scale: Scale }) {
  // Counted back from the newest month, which always keeps its name.
  const everyOther = months.length > 6;
  return (
    <div aria-hidden data-testid="month-columns" className="flex h-36 gap-1">
      {months.map((month, index) => {
        const column = <Column month={month} scale={scale} />;
        const named = !everyOther || (months.length - 1 - index) % 2 === 0;
        return (
          <div key={month.key} className="flex min-w-0 flex-1 flex-col">
            {month.open ? (
              <Provisional className="flex min-h-0 flex-1">{column}</Provisional>
            ) : (
              <span className="flex min-h-0 flex-1 py-0.5 pl-2">{column}</span>
            )}
            <span className="flex h-5 items-end justify-center pl-2 text-caption whitespace-nowrap text-ink-secondary">
              {named ? <span className="w-0 text-center">{centred(month.label)}</span> : null}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Centred on a slot narrower than the word, without widening it. */
function centred(label: string) {
  return <span className="inline-block -translate-x-1/2">{label}</span>;
}

function Column({ month, scale }: { month: MonthColumn; scale: Scale }) {
  const { value, mark } = month;
  if (value === undefined) {
    return (
      <span
        data-testid="month-gap"
        className="flex flex-1 items-end justify-center text-caption text-ink-muted"
      >
        —
      </span>
    );
  }
  const { zero, length } = barGeometry(value, scale);
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      {mark !== undefined ? (
        <span className="text-center text-caption text-ink-primary tabular-nums">{mark}</span>
      ) : null}
      <span data-testid="month-column" className="relative block min-h-0 flex-1">
        {value !== 0n ? (
          <span
            className="absolute inset-x-0.5 min-h-1 rounded-xs bg-chart-1"
            style={{
              height: length,
              ...(value < 0n ? { top: `calc(100% - ${zero})` } : { bottom: zero }),
            }}
          />
        ) : mark === undefined ? (
          <span
            className="absolute inset-x-0 text-center text-caption text-ink-secondary"
            style={{ bottom: zero }}
          >
            0
          </span>
        ) : null}
        <span className="absolute inset-x-0 h-px bg-ink-faint" style={{ bottom: zero }} />
      </span>
    </span>
  );
}
