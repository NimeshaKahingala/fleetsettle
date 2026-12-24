import type { BusinessDate, Minor } from "@fleetsettle/shared";
import { parse, toWire } from "@fleetsettle/shared";
import type { LoanPaymentResponse, VehicleLoanResponse } from "@fleetsettle/shared/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "../../components/DateField.js";
import { Money } from "../../components/Money.js";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { Checkbox } from "../../design/primitives/Checkbox.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useLastNonNull } from "../../lib/useLastNonNull.js";
import { exceedsRemainingFigure, isStaleLoanRefusal, loanRefusalMessage } from "./loanErrors.js";
import { invalidateAfterLoanWrite } from "./loanQueries.js";

export interface SettleVehicleLoanSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  loan: VehicleLoanResponse | null;
  today: BusinessDate;
}

/**
 * F-12.3/UC-108 (UI §7.12): "enter the figure the lender quoted, and the
 * date. The loan closes." How much of it, if any, is waived by the lender is
 * the server's to work out (W-69) from principal outstanding, which is never
 * shown (§3.3) — so the sheet states the rule before saving and the closing
 * payment shows the figure after. A quoted figure of Rs 0 is the lender
 * letting the whole loan go; it is real (FL F-12.3) but never the result of
 * an untouched pad, so it needs its own explicit confirmation.
 */
export function SettleVehicleLoanSheet({
  open,
  onOpenChange,
  vehicleId,
  loan: loanProp,
  today,
}: SettleVehicleLoanSheetProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const loan = useLastNonNull(loanProp);
  const [settlementMinor, setSettlementMinor] = useState<Minor | null>(null);
  const [settledOn, setSettledOn] = useState<BusinessDate>(today);
  const [confirmFullForgiveness, setConfirmFullForgiveness] = useState(false);

  const mutation = useMutation({
    mutationFn: (amount: Minor) => {
      if (loan === null) throw new Error("Choose a loan");
      return api.post<LoanPaymentResponse>(`/api/vehicle-loan/${loan.id}/settle`, {
        settlementAmountMinor: toWire(amount),
        settledOn,
      });
    },
    onSuccess: () => {
      invalidateAfterLoanWrite(queryClient, vehicleId);
      onOpenChange(false);
    },
    onError: (error) => {
      if (isStaleLoanRefusal(error)) invalidateAfterLoanWrite(queryClient, vehicleId);
    },
  });
  const { reset } = mutation;

  useEffect(() => {
    if (!open) return;
    setSettlementMinor(null);
    setSettledOn(today);
    setConfirmFullForgiveness(false);
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open-time reset only
  }, [open]);

  const isZero = settlementMinor === 0n;
  const dateInFuture = settledOn > today;
  const canSave = settlementMinor !== null && (!isZero || confirmFullForgiveness) && !dateInFuture;
  const exceedsFigure = exceedsRemainingFigure(mutation.error);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Settle and close">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave && settlementMinor !== null) mutation.mutate(settlementMinor);
        }}
      >
        <p className="text-body-sm text-ink-secondary">
          Enter the figure on the lender's settlement letter. The loan closes once this is saved;
          months already closed stay as they are. If the figure is less than the amount borrowed
          still owed, the lender has let the difference go — it is recorded as waived by the lender
          and shown on the closing payment.
        </p>
        {loan !== null ? (
          <p className="text-body-sm break-words text-ink-secondary">
            {loan.lender} · remaining to pay <Money value={parse(loan.remainingToPayMinor)} />
          </p>
        ) : null}
        <MoneyField
          label="Figure the lender quoted"
          valueMinor={settlementMinor}
          onChange={setSettlementMinor}
        />
        {isZero ? (
          <label className="flex min-h-tap items-center gap-3">
            <Checkbox
              checked={confirmFullForgiveness}
              onCheckedChange={(checked) => setConfirmFullForgiveness(checked === true)}
            />
            <span className="text-body text-ink-primary">
              The lender is letting the whole loan go — nothing is paid to close it
            </span>
          </label>
        ) : null}
        <div className="flex flex-col gap-1">
          <DateField label="Date settled" value={settledOn} today={today} onChange={setSettledOn} />
          {dateInFuture ? (
            <p role="alert" className="text-body-sm text-critical-ink">
              The date can't be after today.
            </p>
          ) : null}
        </div>

        {exceedsFigure !== null ? (
          <p role="alert" className="text-body-sm text-critical-ink">
            That is more than the <Money value={parse(exceedsFigure)} /> left to pay. Check the
            figure on the lender's letter.
          </p>
        ) : mutation.isError ? (
          <p role="alert" className="text-body-sm text-critical-ink">
            {loanRefusalMessage(mutation.error, "settle")}
          </p>
        ) : null}
        <Button type="submit" size="cta" disabled={!canSave || mutation.isPending}>
          Settle and close
        </Button>
      </form>
    </Sheet>
  );
}
