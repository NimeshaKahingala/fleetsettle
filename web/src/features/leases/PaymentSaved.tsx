import { isZero, type Minor } from "@fleetsettle/shared";
import { useEffect, useRef } from "react";
import { AllocationCard, type AllocationLine } from "../../components/AllocationPreview.js";
import { Money } from "../../components/Money.js";
import { Button } from "../../design/primitives/Button.js";
import { useTapGuard } from "../../lib/useTapGuard.js";

interface PaymentSavedProps {
  totalMinor: Minor;
  customerName: string;
  /** This and the next from the server's answer. */
  lines: AllocationLine[];
  creditMinor: Minor;
  /** The person was shown another split before it was saved. */
  differs: boolean;
  onDone: () => void;
}

/**
 * GAP-317, GAP-319: where a payment went, when the person could not know it from
 * the preview: it may have been saved by an earlier try, or the dues had changed.
 * It takes the place of the preview, so a tap still meant for Confirm must not
 * put it away unread.
 */
export function PaymentSaved({
  totalMinor,
  customerName,
  lines,
  creditMinor,
  differs,
  onDone,
}: PaymentSavedProps) {
  const isMeant = useTapGuard();
  const words = useRef<HTMLParagraphElement>(null);
  // The button that had the focus has gone.
  useEffect(() => words.current?.focus(), []);

  return (
    <div className="flex flex-col gap-4">
      <p ref={words} tabIndex={-1} className="text-body text-ink-primary outline-none">
        {differs
          ? "Saved, but what was owed had changed. This is where the money went:"
          : "Saved. This is where the money went:"}
      </p>
      <AllocationCard totalMinor={totalMinor} partyLabel={customerName} lines={lines}>
        {isZero(creditMinor) ? null : (
          <p className="text-body-sm text-ink-muted">
            held as credit: <Money value={creditMinor} />
          </p>
        )}
        <Button
          size="cta"
          saves={false}
          onClick={(event) => {
            if (isMeant(event)) onDone();
          }}
        >
          Done
        </Button>
      </AllocationCard>
    </div>
  );
}
