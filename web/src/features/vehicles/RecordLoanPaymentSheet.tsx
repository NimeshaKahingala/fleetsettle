import type { BusinessDate, Minor } from "@fleetsettle/shared";
import { parse, toWire } from "@fleetsettle/shared";
import type { LoanPaymentResponse, VehicleLoanResponse } from "@fleetsettle/shared/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "../../components/DateField.js";
import { Money } from "../../components/Money.js";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { ApiError } from "../../lib/api.js";
import { useApi } from "../../lib/ApiContext.js";
import { invalidateAfterLoanWrite } from "./loanQueries.js";

export interface RecordLoanPaymentSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  loan: VehicleLoanResponse | null;
  /** The display name of the owner the loan is in the name of, when it is — UC-107's drawing case. */
  liabilityOwnerName?: string | undefined;
  today: BusinessDate;
  /** F-12.2's refusal "points at F-12.3 instead" — the sheet offers it in place. */
  onSettleInstead: () => void;
}

/**
 * F-12.2/UC-107 (UI §7.12): "one amount and one date. Nothing else is
 * asked." The monthly instalment is the pad's *expected* hint, never a
 * pre-fill (M-40) — a part payment is ordinary. "More than is left to pay"
 * is the server's refusal (`LOAN_PAYMENT_EXCEEDS_REMAINING`), never
 * pre-checked here; this sheet only puts it into words and offers Settle
 * and close, the flow F-12.2 points at.
 */
export function RecordLoanPaymentSheet({
  open,
  onOpenChange,
  vehicleId,
  loan,
  liabilityOwnerName,
  today,
  onSettleInstead,
}: RecordLoanPaymentSheetProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [amountMinor, setAmountMinor] = useState<Minor | null>(null);
  const [paidOn, setPaidOn] = useState<BusinessDate>(today);

  useEffect(() => {
    if (!open) return;
    setAmountMinor(null);
    setPaidOn(today);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open-time reset only
  }, [open]);

  const mutation = useMutation({
    mutationFn: (amount: Minor) => {
      if (loan === null) throw new Error("Choose a loan");
      return api.post<LoanPaymentResponse>(`/api/vehicle-loan/${loan.id}/payment`, {
        amountMinor: toWire(amount),
        paidOn,
      });
    },
    onSuccess: () => {
      invalidateAfterLoanWrite(queryClient, vehicleId);
      onOpenChange(false);
    },
  });

  const exceedsRemaining =
    mutation.error instanceof ApiError && mutation.error.code === "LOAN_PAYMENT_EXCEEDS_REMAINING";
  const alreadyClosed = mutation.error instanceof ApiError && mutation.error.code === "LOAN_CLOSED";

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Record a loan payment">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (amountMinor !== null && amountMinor > 0n) mutation.mutate(amountMinor);
        }}
      >
        {loan !== null ? (
          <p className="text-body-sm text-ink-secondary">
            {loan.lender} · remaining to pay <Money value={parse(loan.remainingToPayMinor)} />
          </p>
        ) : null}
        <MoneyField
          label="Amount paid"
          valueMinor={amountMinor}
          onChange={setAmountMinor}
          {...(loan !== null && loan.monthlyPaymentMinor !== null
            ? { expectedMinor: parse(loan.monthlyPaymentMinor) }
            : {})}
        />
        <DateField label="Date paid" value={paidOn} today={today} onChange={setPaidOn} />
        {loan !== null && loan.liabilityOwnerUserId !== null ? (
          <p className="text-caption text-ink-muted">
            This loan is in {liabilityOwnerName ?? "an owner"}'s name, so this payment counts as
            money they have taken out, not as a business cost.
          </p>
        ) : null}

        {exceedsRemaining && loan !== null ? (
          <div role="alert" className="flex flex-col gap-2">
            <p className="text-body-sm text-critical-ink">
              That is more than the <Money value={parse(loan.remainingToPayMinor)} /> left to pay.
              If this payment ends the loan, settle and close it instead.
            </p>
            <Button variant="outline" onClick={onSettleInstead}>
              Settle and close instead
            </Button>
          </div>
        ) : alreadyClosed ? (
          <p role="alert" className="text-body-sm text-critical-ink">
            This loan is already closed, so no more payments can be recorded against it.
          </p>
        ) : mutation.isError ? (
          <p role="alert" className="text-body-sm text-critical-ink">
            {mutation.error.message}
          </p>
        ) : null}
        <Button
          type="submit"
          size="cta"
          disabled={amountMinor === null || amountMinor <= 0n || mutation.isPending}
        >
          Record the payment
        </Button>
      </form>
    </Sheet>
  );
}
