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

export interface SettleVehicleLoanSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  loan: VehicleLoanResponse | null;
  today: BusinessDate;
}

/**
 * F-12.3/UC-108 (UI §7.12): "enter the figure the lender quoted, and the
 * date. The loan closes." Whether any of it was waived by the lender is the
 * server's to work out (W-69) — principal outstanding is never shown
 * (§3.3), so this sheet asks for nothing it could be compared against.
 */
export function SettleVehicleLoanSheet({
  open,
  onOpenChange,
  vehicleId,
  loan,
  today,
}: SettleVehicleLoanSheetProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [settlementMinor, setSettlementMinor] = useState<Minor | null>(null);
  const [settledOn, setSettledOn] = useState<BusinessDate>(today);

  useEffect(() => {
    if (!open) return;
    setSettlementMinor(null);
    setSettledOn(today);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open-time reset only
  }, [open]);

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
  });

  const code = mutation.error instanceof ApiError ? mutation.error.code : undefined;

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Settle and close">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (settlementMinor !== null) mutation.mutate(settlementMinor);
        }}
      >
        <p className="text-body-sm text-ink-secondary">
          Enter the figure on the lender's settlement letter. The loan closes once this is saved;
          months already closed stay as they are.
        </p>
        {loan !== null ? (
          <p className="text-body-sm text-ink-secondary">
            {loan.lender} · remaining to pay <Money value={parse(loan.remainingToPayMinor)} />
          </p>
        ) : null}
        <MoneyField
          label="Figure the lender quoted"
          valueMinor={settlementMinor}
          onChange={setSettlementMinor}
        />
        <DateField label="Date settled" value={settledOn} today={today} onChange={setSettledOn} />

        {code === "LOAN_PAYMENT_EXCEEDS_REMAINING" && loan !== null ? (
          <p role="alert" className="text-body-sm text-critical-ink">
            That is more than the <Money value={parse(loan.remainingToPayMinor)} /> left to pay.
            Check the figure on the lender's letter.
          </p>
        ) : code === "LOAN_CLOSED" ? (
          <p role="alert" className="text-body-sm text-critical-ink">
            This loan is already closed.
          </p>
        ) : mutation.isError ? (
          <p role="alert" className="text-body-sm text-critical-ink">
            {mutation.error.message}
          </p>
        ) : null}
        <Button type="submit" size="cta" disabled={settlementMinor === null || mutation.isPending}>
          Settle and close
        </Button>
      </form>
    </Sheet>
  );
}
