import { add, isZero, subtract, ZERO, type Minor } from "@fleetsettle/shared";
import { Check, CircleDashed } from "lucide-react";
import { Button } from "../design/primitives/Button.js";
import { Card } from "../design/primitives/Card.js";
import { Money } from "./Money.js";

export interface AllocationLine {
  key: string;
  dateLabel: string;
  amountMinor: Minor;
  /** False when something is still owed on this due afterwards: it reads "part paid", not "settled" (GAP-263). */
  clears: boolean;
}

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
}

/** What is over once the lines are paid. */
const leftOver = (totalMinor: Minor, lines: readonly AllocationLine[]): Minor =>
  subtract(
    totalMinor,
    lines.reduce((sum, line) => add(sum, line.amountMinor), ZERO),
  );

/** The lines themselves, the same before a payment is saved and after. */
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
        </p>
      </div>

      <ul className="flex flex-col divide-y divide-line-hairline">
        {lines.map((line) => (
          <li
            key={line.key}
            // A long name puts the amount on a line of its own, never past the edge.
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3"
          >
            <span className="text-body text-ink-secondary">{line.dateLabel}</span>
            <span className="ml-auto flex flex-wrap items-center justify-end gap-x-2 whitespace-nowrap">
              <Money value={line.amountMinor} />
              {line.clears ? (
                <span className="flex items-center gap-1 text-body-sm text-good-ink">
                  <Check className="size-4" aria-hidden />
                  settled
                </span>
              ) : (
                <span className="flex items-center gap-1 text-body-sm text-ink-secondary">
                  <CircleDashed className="size-4" aria-hidden />
                  part paid
                </span>
              )}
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
 */
export function AllocationPreview({
  totalMinor,
  partyLabel,
  lines,
  onChangeAllocation,
  onConfirm,
  confirmPending = false,
  confirmDisabled = false,
}: AllocationPreviewProps) {
  const remainingMinor = leftOver(totalMinor, lines);

  return (
    <AllocationCard totalMinor={totalMinor} partyLabel={partyLabel} lines={lines}>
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
      <div className="flex gap-2">
        <Button
          variant="outline"
          className="flex-1"
          onClick={onChangeAllocation}
          disabled={confirmPending}
        >
          Change allocation
        </Button>
        <Button className="flex-1" onClick={onConfirm} disabled={confirmPending || confirmDisabled}>
          Confirm
        </Button>
      </div>
    </AllocationCard>
  );
}
