import type { BusinessDate, Minor } from "@fleetsettle/shared";
import { parse, toWire } from "@fleetsettle/shared";
import type { LoanPaymentResponse, VehicleLoanResponse } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "../../components/DateField.js";
import { Money } from "../../components/Money.js";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useLastNonNull } from "../../lib/useLastNonNull.js";
import { exceedsRemainingFigure, isStaleLoanRefusal, loanRefusalMessage } from "./loanErrors.js";
import { LoanClosedNotice } from "./LoanClosedNotice.js";
import { invalidateAfterLoanWrite } from "./loanQueries.js";
import { useDateAtOpening, useTodayNow } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";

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
 * pre-fill (M-41) — a part payment is ordinary. "More than is left to pay"
 * is the server's refusal (`LOAN_PAYMENT_EXCEEDS_REMAINING`), never
 * pre-checked here; this sheet puts it into words with the server's own
 * figure and offers Settle and close, the flow F-12.2 points at. A refusal
 * that means the card behind is stale refetches it.
 */
export function RecordLoanPaymentSheet({
  open,
  onOpenChange,
  vehicleId,
  loan: loanProp,
  liabilityOwnerName,
  today: todayNow,
  onSettleInstead,
}: RecordLoanPaymentSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const latest = useTodayNow(todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const loan = useLastNonNull(loanProp);
  const [amountMinor, setAmountMinor] = useState<Minor | null>(null);
  const [paidOn, setPaidOn] = useState<BusinessDate>(today);

  const mutation = useEntryMutation(open, {
    entry: "loan-payment",
    mutationFn: ({ path, body }: HeldRequest) => api.post<LoanPaymentResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      invalidateAfterLoanWrite(queryClient, vehicleId);
      if (onScreen) onOpenChange(false);
    },
    onError: (error) => {
      if (isStaleLoanRefusal(error)) invalidateAfterLoanWrite(queryClient, vehicleId);
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save(amount: Minor) {
    if (loan === null) return;
    mutation.mutate({
      path: `/api/vehicle-loan/${loan.id}/payment`,
      body: {
        amountMinor: toWire(amount),
        paidOn,
      },
    });
  }
  const { reset } = mutation;

  useEffect(() => {
    if (!open) return;
    setAmountMinor(null);
    setPaidOn(today);
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open-time reset only
  }, [open]);

  const dateInFuture = paidOn > latest;
  const exceedsFigure = exceedsRemainingFigure(mutation.error);
  const canSave = amountMinor !== null && amountMinor > 0n && !dateInFuture;

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Record a loan payment">
      {loan !== null && loan.closedOn !== null ? (
        // GAP-238 review 4/2: settled meanwhile — the server would refuse any payment.
        <LoanClosedNotice
          loan={loan}
          sentence="Nothing more can be recorded against it."
          onDismiss={() => onOpenChange(false)}
        />
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave && amountMinor !== null) save(amountMinor);
          }}
        >
          <LastEntryNote mutation={mutation} />
          {loan !== null ? (
            <p className="text-body-sm break-words text-ink-secondary">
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
          <div className="flex flex-col gap-1">
            <DateField label="Date paid" value={paidOn} today={today} onChange={setPaidOn} />
            {dateInFuture ? (
              <p role="alert" className="text-body-sm text-critical-ink">
                The date can't be after today.
              </p>
            ) : null}
          </div>
          {loan !== null && loan.liabilityOwnerUserId !== null ? (
            <p className="text-caption text-ink-muted">
              This loan is in {liabilityOwnerName ?? "an owner"}'s name, so this payment counts as
              money they have taken out, not as a business cost.
            </p>
          ) : null}

          {exceedsFigure !== null ? (
            <div role="alert" className="flex flex-col gap-2">
              <p className="text-body-sm text-critical-ink">
                That is more than the <Money value={parse(exceedsFigure)} /> left to pay. If this
                payment ends the loan, settle and close it instead.
              </p>
              <Button type="button" variant="outline" onClick={onSettleInstead}>
                Settle and close instead
              </Button>
            </div>
          ) : mutation.isError ? (
            <p role="alert" className="text-body-sm text-critical-ink">
              {loanRefusalMessage(mutation.error, "record-payment")}
            </p>
          ) : null}
          <Button type="submit" size="cta" disabled={!canSave || mutation.isPending}>
            Record the payment
          </Button>
        </form>
      )}
    </Sheet>
  );
}
