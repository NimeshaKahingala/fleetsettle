import type { LoanPaymentResponse, VoidedResponse } from "@fleetsettle/shared/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "../../design/primitives/Button.js";
import { NoteField } from "../../design/primitives/NoteField.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { ApiError } from "../../lib/api.js";
import { useApi } from "../../lib/ApiContext.js";
import { invalidateAfterLoanWrite } from "./loanQueries.js";

export interface VoidLoanPaymentSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  loanId: string;
  payment: LoanPaymentResponse | null;
}

/**
 * F-8.5/F-12.3 (UI §7.12): void-and-keep, never delete — the row stays in
 * the payments list, struck through, with this reason (INV-21). Voiding the
 * closing payment reopens the loan and voids its interest with it (FL
 * F-12.3), which the sheet says before it is done rather than after.
 */
export function VoidLoanPaymentSheet({
  open,
  onOpenChange,
  vehicleId,
  loanId,
  payment,
}: VoidLoanPaymentSheetProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const mutation = useMutation({
    mutationFn: () => {
      if (payment === null) throw new Error("Choose a payment");
      return api.post<VoidedResponse>(`/api/vehicle-loan/${loanId}/payment/${payment.id}/void`, {
        reason: reason.trim(),
      });
    },
    onSuccess: () => {
      invalidateAfterLoanWrite(queryClient, vehicleId);
      onOpenChange(false);
    },
  });

  const alreadyVoided =
    mutation.error instanceof ApiError && mutation.error.code === "LOAN_PAYMENT_ALREADY_VOIDED";

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Void loan payment">
      <div className="flex flex-col gap-4">
        <p className="text-body-sm text-ink-secondary">
          {payment?.isSettlement === true
            ? "This was the payment that settled and closed the loan. Voiding it reopens the loan. The record stays visible, struck through, with your reason attached."
            : "This corrects a mistake. The payment stays visible, struck through, with your reason attached, and remaining to pay goes back up by its amount."}
        </p>
        <NoteField label="Reason" value={reason} onChange={setReason} />
        {alreadyVoided ? (
          <p role="alert" className="text-body-sm text-critical-ink">
            This payment has already been voided.
          </p>
        ) : mutation.isError ? (
          <p role="alert" className="text-body-sm text-critical-ink">
            {mutation.error.message}
          </p>
        ) : null}
        <Button
          size="cta"
          variant="destructive"
          disabled={reason.trim() === "" || payment === null || mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          Void payment
        </Button>
      </div>
    </Sheet>
  );
}
