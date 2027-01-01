import { add, isZero, subtract, ZERO, type Minor } from "@fleetsettle/shared";
import { Check, CircleDashed, CircleSlash } from "lucide-react";
import { Button } from "../design/primitives/Button.js";
import { Card } from "../design/primitives/Card.js";
import { cn } from "../lib/cn.js";
import { useTapGuard } from "../lib/useTapGuard.js";
import { Money } from "./Money.js";

export interface AllocationLine {
  key: string;
  dateLabel: string;
  amountMinor: Minor;
  /** False when something is still owed on this due afterwards: it reads "part paid", not "settled" (GAP-263). */
  clears: boolean;
  /** With `clears`: what became of the part of this due that nobody paid (GAP-392). */
  rest?: "waived" | "written_off";
}

/**
 * How the due stands once the line is on it. One word for the whole due, from
 * the one status the server sends: a due partly waived and partly written off
 * reads "rest written off" (`computeObligationStatus`).
 */
export const standsAs = ({ clears, rest }: AllocationLine): string => {
  if (!clears) return "part paid";
  if (rest === undefined) return "settled";
  return rest === "waived" ? "rest waived" : "rest written off";
};

export interface AllocationPreviewProps {
  totalMinor: Minor;
  /** e.g. "Sunil" — the header reads "Received {total} from {partyLabel}". */
  partyLabel: string;
  lines: AllocationLine[];
  onChangeAllocation: () => void;
  onConfirm: () => void;
  /**
   * GAP-274: true while the confirm write is in flight — disables Confirm so
   * an ordinary second tap on a slow connection can't send a second payment.
   * Defence in depth behind the server's idempotency key; defaults to false
   * for the previews that only display an allocation and never write.
   */
  confirmPending?: boolean;
  /** GAP-290: Confirm waits, but going back does not — the dues shown are being read again. */
  confirmDisabled?: boolean;
  /** What the person should know before they tap Confirm again. Said right above it, and read out. */
  notice?: React.ReactNode;
}

/** What is over once the lines are paid. */
const leftOver = (totalMinor: Minor, lines: readonly AllocationLine[]): Minor =>
  subtract(
    totalMinor,
    lines.reduce((sum, line) => add(sum, line.amountMinor), ZERO),
  );

function Stands({ line }: { line: AllocationLine }) {
  const isSettled = line.clears && line.rest === undefined;
  const Icon = isSettled ? Check : line.clears ? CircleSlash : CircleDashed;
  return (
    <span
      className={cn(
        "flex items-center gap-1 text-body-sm",
        isSettled ? "text-good-ink" : "text-ink-secondary",
      )}
    >
      <Icon className="size-4" aria-hidden />
      {standsAs(line)}
    </span>
  );
}

/**
 * The lines themselves, the same before a payment is saved and after. A long
 * list scrolls by itself, so that the button under it stays where it is and in
 * view at 360 × 640, with both sentences that can stand above it (GAP-392). The
 * 27.5rem is everything in the sheet but the list. Some lines may then be out of
 * sight, so the heading says how many there are.
 */
export function AllocationCard({
  totalMinor,
  partyLabel,
  lines,
  children,
}: Pick<AllocationPreviewProps, "totalMinor" | "partyLabel" | "lines"> & {
  children: React.ReactNode;
}) {
  return (
    <Card className="flex flex-col gap-0 p-0">
      <div className="border-b border-line-hairline p-4">
        <p className="text-body text-ink-primary">
          Received <Money value={totalMinor} /> from {partyLabel}
          {lines.length > 1 ? `, for ${lines.length.toString()} dues` : null}
        </p>
      </div>

      <ul className="flex max-h-[max(6rem,calc(90svh-27.5rem))] flex-col divide-y divide-line-hairline overflow-y-auto">
        {lines.map((line) => (
          <li
            key={line.key}
            // A long name puts the amount on a line of its own, never past the edge.
            className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3"
          >
            <span className="text-body text-ink-secondary">{line.dateLabel}</span>
            <span className="ml-auto flex flex-wrap items-center justify-end gap-x-2 whitespace-nowrap">
              <Money value={line.amountMinor} />
              <Stands line={line} />
            </span>
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-3 border-t border-line-hairline p-4">{children}</div>
    </Card>
  );
}

/**
 * §6.2 `AllocationPreview`: the oldest-first preview (M-8, UC §6.5).
 * Identical across F-4.5, F-4.6, F-6.2 and a rent payment across two
 * dues — this component only renders a `lines` array the caller has
 * already ordered oldest-first; it does no allocation logic itself.
 * Any amount left over is shown as "held as credit", never as an
 * unexplained overpayment.
 *
 * It takes the place of the pad, and its buttons stand where the pad's Save
 * was. A second tap there must not send a payment nobody has read (GAP-392).
 */
export function AllocationPreview({
  totalMinor,
  partyLabel,
  lines,
  onChangeAllocation,
  onConfirm,
  confirmPending = false,
  confirmDisabled = false,
  notice = null,
}: AllocationPreviewProps) {
  const isMeant = useTapGuard();
  const remainingMinor = leftOver(totalMinor, lines);

  return (
    <AllocationCard totalMinor={totalMinor} partyLabel={partyLabel} lines={lines}>
      <div>
        <p className="text-body-sm text-ink-muted">
          Allocated <Money value={subtract(totalMinor, remainingMinor)} />
          {" · "}
          {isZero(remainingMinor) ? (
            "nothing left"
          ) : (
            <>
              held as credit: <Money value={remainingMinor} />
            </>
          )}
        </p>
        {/* Always here: a region that arrives with its words in it is not read out. */}
        <div role="status">
          {notice !== null ? <div className="flex flex-col gap-2 pt-2">{notice}</div> : null}
        </div>
      </div>
      <div className="flex gap-2">
        <Button
          variant="outline"
          className="flex-1"
          onClick={(event) => {
            if (isMeant(event)) onChangeAllocation();
          }}
          disabled={confirmPending}
        >
          Change allocation
        </Button>
        <Button
          className="flex-1"
          onClick={(event) => {
            if (isMeant(event)) onConfirm();
          }}
          disabled={confirmPending || confirmDisabled}
        >
          Confirm
        </Button>
      </div>
    </AllocationCard>
  );
}
