import type { VehicleLoanResponse } from "@fleetsettle/shared/schemas";
import { CircleCheck } from "lucide-react";
import { Button } from "../../design/primitives/Button.js";
import { formatShortDate } from "../../lib/formatShortDate.js";

/**
 * GAP-238 review 4/2: an open loan sheet whose loan the latest read shows as
 * closed — settled from another device, or by this very sheet's own write
 * whose answer was lost. The sheet's form would then say something untrue
 * ("this loan is fully paid … nothing is waived", or offer a payment the
 * server will refuse), so it says what is true instead and offers only to
 * dismiss.
 */
export function LoanClosedNotice({
  loan,
  sentence,
  onDismiss,
}: {
  loan: VehicleLoanResponse;
  /** What being closed means for what this sheet was about to do. */
  sentence: string;
  onDismiss: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-start gap-1 text-body-sm break-words text-ink-primary">
        <CircleCheck className="mt-0.5 size-4 shrink-0 text-good-ink" aria-hidden />
        <span>
          {loan.lender} · settled and closed on {formatShortDate(loan.closedOn ?? "")}. {sentence}
        </span>
      </p>
      <Button type="button" size="cta" saves={false} variant="outline" onClick={onDismiss}>
        Done
      </Button>
    </div>
  );
}
