import type {
  LoanPaymentResponse,
  VehicleLoanResponse,
  VoidedResponse,
} from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "../../design/primitives/Button.js";
import { NoteField } from "../../design/primitives/NoteField.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useLastNonNull } from "../../lib/useLastNonNull.js";
import { isStaleLoanRefusal, loanRefusalMessage } from "./loanErrors.js";
import { LoanClosedNotice } from "./LoanClosedNotice.js";
import { invalidateAfterLoanWrite } from "./loanQueries.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";

/** `voidRequestSchema`'s own `reason` ceiling — checked here so the person sees why, not "Request failed validation". */
const REASON_MAX = 500;

export interface VoidLoanPaymentSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  loan: VehicleLoanResponse | null;
  payment: LoanPaymentResponse | null;
  /** The owner the loan is in the name of, when it is — whose taken-out record this void also reverses. */
  liabilityOwnerName?: string | undefined;
}

/** What voiding this payment will actually do, said before it is done (FL F-12.3, UC-107). */
function consequences(
  loan: VehicleLoanResponse | null,
  payment: LoanPaymentResponse | null,
  liabilityOwnerName: string | undefined,
): string[] {
  const lines: string[] = [];
  if (payment?.isSettlement === true) {
    lines.push(
      "This was the payment that settled and closed the loan. Voiding it reopens the loan, and remaining to pay goes back to what it was before it.",
    );
  } else {
    lines.push("Remaining to pay goes back up by this payment's amount.");
  }
  if (loan !== null && loan.liabilityOwnerUserId !== null) {
    lines.push(
      `It was recorded as money ${liabilityOwnerName ?? "the owner"} took out; that record is reversed too.`,
    );
  } else {
    lines.push("Any interest and charges it recorded are removed from this vehicle's costs too.");
  }
  lines.push("The payment stays visible, struck through, with your reason attached.");
  return lines;
}

/**
 * F-8.5/F-12.3 (UI §7.12): void-and-keep, never delete — the row stays in
 * the payments list, struck through, with this reason (INV-21). The server
 * voids the payment together with whatever it wrote: its interest-and-charges
 * expense when the business carries the loan, or the owner's taken-out
 * payout when it is in an owner's name (`voidLoanPayment`). Voiding the
 * closing payment also reopens the loan. On a closed loan only the closing
 * payment can be voided (INV-36: undo in the order it was done) — the
 * caller offers no other, and the server refuses one with `VOID_BLOCKED`.
 */
export function VoidLoanPaymentSheet({
  open,
  onOpenChange,
  vehicleId,
  loan: loanProp,
  payment: paymentProp,
  liabilityOwnerName,
}: VoidLoanPaymentSheetProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  // Held through the close animation, so the text never flips as it slides away.
  const loan = useLastNonNull(loanProp);
  const payment = useLastNonNull(paymentProp);
  const [reason, setReason] = useState("");

  const mutation = useEntryMutation(open, {
    entry: "void-loan-payment",
    mutationFn: ({ path, body }: HeldRequest) => api.post<VoidedResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      invalidateAfterLoanWrite(queryClient, vehicleId);
      if (onScreen) onOpenChange(false);
    },
    onError: (error) => {
      if (isStaleLoanRefusal(error)) invalidateAfterLoanWrite(queryClient, vehicleId);
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save() {
    if (loan === null || payment === null) return;
    mutation.mutate({
      path: `/api/vehicle-loan/${loan.id}/payment/${payment.id}/void`,
      body: {
        reason: reason.trim(),
      },
    });
  }
  const { reset } = mutation;

  useEffect(() => {
    if (!open) return;
    setReason("");
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open-time reset only
  }, [open]);

  const reasonTooLong = reason.trim().length > REASON_MAX;
  const canSave = reason.trim() !== "" && !reasonTooLong && payment !== null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Void loan payment">
      {loan !== null && loan.closedOn !== null && payment !== null && !payment.isSettlement ? (
        // GAP-238 review 4/2: the loan was settled after this sheet opened.
        // INV-36 now refuses this void, and "remaining to pay goes back up"
        // would no longer be true.
        <LoanClosedNotice
          loan={loan}
          sentence="Void its closing payment first, then this one."
          onDismiss={() => onOpenChange(false)}
        />
      ) : (
        <div className="flex flex-col gap-4">
          <LastEntryNote mutation={mutation} />
          {consequences(loan, payment, liabilityOwnerName).map((line) => (
            <p key={line} className="text-body-sm text-ink-secondary">
              {line}
            </p>
          ))}
          <NoteField label="Reason" value={reason} onChange={setReason} />
          {reasonTooLong ? (
            <p role="alert" className="text-body-sm text-critical-ink">
              Keep the reason to {REASON_MAX} characters or fewer.
            </p>
          ) : null}
          {mutation.isError ? (
            <p role="alert" className="text-body-sm text-critical-ink">
              {loanRefusalMessage(mutation.error, "void")}
            </p>
          ) : null}
          <Button
            size="cta"
            variant="destructive"
            disabled={!canSave || mutation.isPending}
            onClick={save}
          >
            Void payment
          </Button>
        </div>
      )}
    </Sheet>
  );
}
