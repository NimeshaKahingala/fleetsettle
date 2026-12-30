import type { BusinessDate, Minor } from "@fleetsettle/shared";
import { parse, toWire } from "@fleetsettle/shared";
import type { LoanPaymentResponse, VehicleLoanResponse } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "../../components/DateField.js";
import { Money } from "../../components/Money.js";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { Checkbox } from "../../design/primitives/Checkbox.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useLastNonNull } from "../../lib/useLastNonNull.js";
import {
  exceedsRemainingFigure,
  isStaleLoanRefusal,
  loanRefusalMessage,
  remainingChangedFigure,
} from "./loanErrors.js";
import { LoanClosedNotice } from "./LoanClosedNotice.js";
import { invalidateAfterLoanWrite } from "./loanQueries.js";
import { useDateAtOpening, useTodayNow } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";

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
 *
 * A loan its instalments have already paid off (remaining to pay Rs 0 — the
 * server never closes one by itself) is a different case and says so: there
 * is no figure to enter and nothing is waived, so it asks only for the date
 * (GAP-238 review 2). The forgiveness wording would be untrue there.
 */
export function SettleVehicleLoanSheet({
  open,
  onOpenChange,
  vehicleId,
  loan: loanProp,
  today: todayNow,
}: SettleVehicleLoanSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const latest = useTodayNow(todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const loan = useLastNonNull(loanProp);
  const [settlementMinor, setSettlementMinor] = useState<Minor | null>(null);
  const [settledOn, setSettledOn] = useState<BusinessDate>(today);
  const [confirmFullForgiveness, setConfirmFullForgiveness] = useState(false);

  const mutation = useEntryMutation(open, {
    entry: "settle-vehicle-loan",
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
      path: `/api/vehicle-loan/${loan.id}/settle`,
      body: {
        settlementAmountMinor: toWire(amount),
        settledOn,
        // GAP-238 review 3/B: the premise the person decided on — "0" for a
        // loan shown as paid in full. The server refuses the close if it no
        // longer holds, rather than waiving whatever is now owed.
        expectedRemainingMinor: loan.remainingToPayMinor,
      },
    });
  }
  const { reset } = mutation;

  useEffect(() => {
    if (!open) return;
    setSettlementMinor(null);
    setSettledOn(today);
    setConfirmFullForgiveness(false);
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open-time reset only
  }, [open]);

  // The server reads 0 left for a closed loan too: "fully paid" is an open
  // loan's state only (GAP-238 review 4/2).
  const alreadyClosed = loan !== null && loan.closedOn !== null;
  const fullyPaid = loan !== null && !alreadyClosed && parse(loan.remainingToPayMinor) === 0n;
  const amountToSend: Minor | null = fullyPaid ? (0n as Minor) : settlementMinor;
  const isZero = !fullyPaid && settlementMinor === 0n;
  const dateInFuture = settledOn > latest;
  const canSave = amountToSend !== null && (!isZero || confirmFullForgiveness) && !dateInFuture;
  const exceedsFigure = exceedsRemainingFigure(mutation.error);
  const changedFigure = remainingChangedFigure(mutation.error);

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={fullyPaid ? "Close the loan" : "Settle and close"}
    >
      {alreadyClosed ? (
        <LoanClosedNotice
          loan={loan}
          sentence="There is nothing left to settle or close."
          onDismiss={() => onOpenChange(false)}
        />
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave && amountToSend !== null) save(amountToSend);
          }}
        >
          <LastEntryNote mutation={mutation} />
          {fullyPaid ? (
            <p className="text-body-sm text-ink-secondary">
              {loan.lender} · this loan is fully paid — its payments have covered everything owed to
              the lender, so nothing is left to pay. Closing it records the date it ended; no money
              moves and nothing is waived.
            </p>
          ) : (
            <>
              <p className="text-body-sm text-ink-secondary">
                Enter the figure on the lender's settlement letter. The loan closes once this is
                saved; months already closed stay as they are. If the figure is less than the amount
                borrowed still owed, the lender has let the difference go — it is recorded as waived
                by the lender and shown on the closing payment.
              </p>
              {loan !== null ? (
                <p className="text-body-sm break-words text-ink-secondary">
                  {loan.lender} · remaining to pay <Money value={parse(loan.remainingToPayMinor)} />
                </p>
              ) : null}
              <MoneyField
                label="Figure the lender quoted"
                valueMinor={settlementMinor}
                onChange={(value) => {
                  setSettlementMinor(value);
                  // A tick given for Rs 0 never carries over to another figure and back.
                  setConfirmFullForgiveness(false);
                }}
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
            </>
          )}
          <div className="flex flex-col gap-1">
            <DateField
              label={fullyPaid ? "Date closed" : "Date settled"}
              value={settledOn}
              today={today}
              onChange={setSettledOn}
            />
            {dateInFuture ? (
              <p role="alert" className="text-body-sm text-critical-ink">
                The date can't be after today.
              </p>
            ) : null}
          </div>

          {changedFigure !== null ? (
            <p role="alert" className="text-body-sm text-critical-ink">
              What is left to pay on this loan has changed since this was opened — it is now{" "}
              <Money value={parse(changedFigure)} />, so nothing was closed. Check the figure and
              try again.
            </p>
          ) : exceedsFigure !== null ? (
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
            {fullyPaid ? "Close the loan" : "Settle and close"}
          </Button>
        </form>
      )}
    </Sheet>
  );
}
