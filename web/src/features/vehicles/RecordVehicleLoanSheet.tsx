import type { BusinessDate, Minor } from "@fleetsettle/shared";
import { LOAN_TERM_MONTHS_MAX } from "@fleetsettle/shared/schemas";
import { toWire } from "@fleetsettle/shared";
import type {
  BusinessMemberResponse,
  CreateVehicleLoanRequest,
  VehicleLoanResponse,
} from "@fleetsettle/shared/schemas";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "../../components/DateField.js";
import { MoneyField } from "../../components/MoneyField.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Button } from "../../design/primitives/Button.js";
import { Disclosure } from "../../design/primitives/Disclosure.js";
import { Field } from "../../design/primitives/Field.js";
import { Input } from "../../design/primitives/Input.js";
import { NativeSelect } from "../../design/primitives/NativeSelect.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { ApiError } from "../../lib/api.js";
import { useApi } from "../../lib/ApiContext.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { fieldErrorId } from "../../lib/fieldErrorId.js";
import { loanRefusalMessage } from "./loanErrors.js";
import { invalidateAfterLoanWrite } from "./loanQueries.js";
import { useDateAtOpening, useTodayNow } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { useRequestKey } from "../../lib/useRequestKey.js";

export interface RecordVehicleLoanSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  /** From the business timezone (CLAUDE.md → Time), never the device. */
  today: BusinessDate;
}

const OWNER_ROLES: ReadonlySet<BusinessMemberResponse["role"]> = new Set([
  "owner",
  "owner_manager",
]);

/** A whole number from a text input, or `null` for blank or anything else. */
function parseWholeNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  // eslint-disable-next-line no-restricted-syntax -- a count of months / a day of the month, not money
  return Number(trimmed);
}

function ownerLabel(member: BusinessMemberResponse): string {
  return member.displayName ?? "Owner with no name set";
}

/**
 * F-12.1/UC-106 (UI §7.12, M-41): "enter what the document says". **Saves on
 * lender + amount borrowed + total repayable + term alone** (U-2) — the
 * level-1 test asserts the exact body. "Started on" sits at level 1 because
 * *Behind by* counts from it, and is pre-filled with the business's today
 * so it never blocks a save. Everything else is behind `Disclosure` and is
 * never required. Owners only (`manageVehicleLoans`) — the caller gates it.
 */
export function RecordVehicleLoanSheet({
  open,
  onOpenChange,
  vehicleId,
  today: todayNow,
}: RecordVehicleLoanSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const latest = useTodayNow(todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const requestKey = useRequestKey(open);
  const [lender, setLender] = useState("");
  const [principalMinor, setPrincipalMinor] = useState<Minor | null>(null);
  const [totalRepayableMinor, setTotalRepayableMinor] = useState<Minor | null>(null);
  const [termText, setTermText] = useState("");
  const [startedOn, setStartedOn] = useState<BusinessDate>(today);
  const [monthlyPaymentMinor, setMonthlyPaymentMinor] = useState<Minor | null>(null);
  const [paymentDayText, setPaymentDayText] = useState("");
  const [downPaymentMinor, setDownPaymentMinor] = useState<Minor | null>(null);
  const [downPaymentByUserId, setDownPaymentByUserId] = useState("");
  const [purchaseCostMinor, setPurchaseCostMinor] = useState<Minor | null>(null);
  const [liabilityOwnerUserId, setLiabilityOwnerUserId] = useState("");

  const membersQuery = useQuery({
    queryKey: ["business-member"],
    queryFn: () => api.get<BusinessMemberResponse[]>("/api/business-member"),
    enabled: open,
  });
  const membersState = useQueryState(membersQuery);
  const owners = (membersQuery.data ?? []).filter((m) => OWNER_ROLES.has(m.role));

  const termMonths = parseWholeNumber(termText);
  const termInvalid =
    termText.trim() !== "" &&
    (termMonths === null || termMonths < 1 || termMonths > LOAN_TERM_MONTHS_MAX);
  const paymentDay = parseWholeNumber(paymentDayText);
  const paymentDayInvalid =
    paymentDayText.trim() !== "" && (paymentDay === null || paymentDay < 1 || paymentDay > 31);
  const totalBelowBorrowed =
    principalMinor !== null && totalRepayableMinor !== null && totalRepayableMinor < principalMinor;
  // W-52: a down payment names exactly one owner, or neither is given. Rs 0
  // is "no down payment" — the pad has no clear, so 0 is how one is taken
  // back out, the same reading the instalment and purchase price get.
  const hasDownPayment = downPaymentMinor !== null && downPaymentMinor > 0n;
  const downPaymentNeedsFunder = hasDownPayment && downPaymentByUserId === "";
  const downPaymentNeedsAmount = !hasDownPayment && downPaymentByUserId !== "";
  const startedInFuture = startedOn > latest;
  const level2Invalid = paymentDayInvalid || downPaymentNeedsFunder || downPaymentNeedsAmount;

  const canSave =
    lender.trim() !== "" &&
    principalMinor !== null &&
    principalMinor > 0n &&
    totalRepayableMinor !== null &&
    totalRepayableMinor > 0n &&
    !totalBelowBorrowed &&
    termMonths !== null &&
    !termInvalid &&
    !startedInFuture &&
    !level2Invalid;

  const mutation = useEntryMutation(open, {
    entry: "vehicle-loan",
    sameEntry: true,
    mutationFn: ({ path, body }: HeldRequest) => api.post<VehicleLoanResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      invalidateAfterLoanWrite(queryClient, vehicleId);
      if (onScreen) onOpenChange(false);
    },
    onError: (error) => {
      // No answer may still mean the loan was recorded (GAP-238 review 3/C):
      // refetch so the vehicle's overview shows it if it was.
      if (!(error instanceof ApiError)) invalidateAfterLoanWrite(queryClient, vehicleId);
    },
  });

  // GAP-279: the whole request is fixed here, at the tap (see `useRequestKey`).
  function save() {
    if (principalMinor === null || totalRepayableMinor === null || termMonths === null) return;
    // The wire shape of `CreateVehicleLoanRequest` — money as strings,
    // optional keys absent rather than undefined.
    const body: Omit<
      CreateVehicleLoanRequest,
      | "principalMinor"
      | "totalRepayableMinor"
      | "monthlyPaymentMinor"
      | "downPaymentMinor"
      | "purchaseCostMinor"
    > &
      Record<string, unknown> = {
      vehicleId,
      lender: lender.trim(),
      principalMinor: toWire(principalMinor),
      totalRepayableMinor: toWire(totalRepayableMinor),
      termMonths,
      startedOn,
      ...(monthlyPaymentMinor !== null && monthlyPaymentMinor > 0n
        ? { monthlyPaymentMinor: toWire(monthlyPaymentMinor) }
        : {}),
      ...(paymentDay !== null ? { paymentDay } : {}),
      ...(hasDownPayment && downPaymentMinor !== null && downPaymentByUserId !== ""
        ? { downPaymentMinor: toWire(downPaymentMinor), downPaymentByUserId }
        : {}),
      ...(purchaseCostMinor !== null && purchaseCostMinor > 0n
        ? { purchaseCostMinor: toWire(purchaseCostMinor) }
        : {}),
      ...(liabilityOwnerUserId !== "" ? { liabilityOwnerUserId } : {}),
      requestKey: requestKey(),
    };
    mutation.mutate({ path: "/api/vehicle-loan", body });
  }
  const { reset } = mutation;

  useEffect(() => {
    if (!open) return;
    setLender("");
    setPrincipalMinor(null);
    setTotalRepayableMinor(null);
    setTermText("");
    setStartedOn(today);
    setMonthlyPaymentMinor(null);
    setPaymentDayText("");
    setDownPaymentMinor(null);
    setDownPaymentByUserId("");
    setPurchaseCostMinor(null);
    setLiabilityOwnerUserId("");
    reset();
    // Reset when the sheet opens; while open, edits stay local.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open-time reset only
  }, [open]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Record a vehicle loan">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSave) save();
        }}
      >
        <LastEntryNote mutation={mutation} />
        <p className="text-body-sm text-ink-secondary">
          Enter what the leasing document says. The interest and charges are worked out from the
          amount borrowed and the total repayable — you never split a payment yourself.
        </p>
        <Field label="Lender" htmlFor="loan-lender">
          <Input
            id="loan-lender"
            type="text"
            autoComplete="off"
            maxLength={200}
            value={lender}
            onChange={(e) => setLender(e.target.value)}
          />
        </Field>
        <MoneyField
          label="Amount borrowed"
          valueMinor={principalMinor}
          onChange={setPrincipalMinor}
        />
        <div className="flex flex-col gap-1">
          <MoneyField
            label="Total repayable"
            valueMinor={totalRepayableMinor}
            onChange={setTotalRepayableMinor}
          />
          {totalBelowBorrowed ? (
            <p role="alert" className="text-body-sm text-critical-ink">
              The total repayable can't be less than the amount borrowed.
            </p>
          ) : null}
        </div>
        <Field
          label="Term in months"
          htmlFor="loan-term"
          error={
            termInvalid
              ? `Enter a whole number of months, from 1 to ${String(LOAN_TERM_MONTHS_MAX)}`
              : undefined
          }
        >
          <Input
            id="loan-term"
            type="text"
            inputMode="numeric"
            value={termText}
            aria-invalid={termInvalid}
            aria-describedby={fieldErrorId("loan-term")}
            onChange={(e) => setTermText(e.target.value)}
          />
        </Field>
        <div className="flex flex-col gap-1">
          <DateField label="Started on" value={startedOn} today={today} onChange={setStartedOn} />
          {startedInFuture ? (
            <p role="alert" className="text-body-sm text-critical-ink">
              The start date can't be after today.
            </p>
          ) : null}
        </div>

        <Disclosure
          sectionName="Instalment, down payment and whose name it is in"
          forceOpen={level2Invalid}
        >
          <div className="flex flex-col gap-4">
            <MoneyField
              label="Monthly instalment"
              valueMinor={monthlyPaymentMinor}
              onChange={setMonthlyPaymentMinor}
            />
            <p className="text-caption text-ink-muted">
              Without it, "Behind by" can't be worked out and shows as not available.
            </p>
            <Field
              label="Payment day of the month"
              htmlFor="loan-payment-day"
              optional
              error={paymentDayInvalid ? "Enter a day from 1 to 31" : undefined}
            >
              <Input
                id="loan-payment-day"
                type="text"
                inputMode="numeric"
                value={paymentDayText}
                aria-invalid={paymentDayInvalid}
                aria-describedby={fieldErrorId("loan-payment-day")}
                onChange={(e) => setPaymentDayText(e.target.value)}
              />
            </Field>
            {membersState.kind === "error" ? (
              <QueryStateFailure
                error={membersState.error}
                retry={membersState.retry}
                of="the owner list"
              />
            ) : null}
            <MoneyField
              label="Down payment"
              valueMinor={downPaymentMinor}
              onChange={setDownPaymentMinor}
            />
            <p className="text-caption text-ink-muted">
              Leave it at Rs 0 if there was no down payment.
            </p>
            {downPaymentNeedsAmount ? (
              <p role="alert" className="text-body-sm text-critical-ink">
                Enter the down payment, or clear who paid it.
              </p>
            ) : null}
            <Field
              label="Down payment paid by"
              htmlFor="loan-down-payment-by"
              optional
              error={downPaymentNeedsFunder ? "Choose the one owner who paid it" : undefined}
            >
              <NativeSelect
                id="loan-down-payment-by"
                value={downPaymentByUserId}
                aria-invalid={downPaymentNeedsFunder}
                aria-describedby={fieldErrorId("loan-down-payment-by")}
                onChange={(e) => setDownPaymentByUserId(e.target.value)}
              >
                <option value="">No down payment</option>
                {owners.map((owner) => (
                  <option key={owner.userId} value={owner.userId}>
                    {ownerLabel(owner)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <MoneyField
              label="Purchase price"
              valueMinor={purchaseCostMinor}
              onChange={setPurchaseCostMinor}
            />
            <Field label="Loan is in the name of" htmlFor="loan-liability-owner" optional>
              <NativeSelect
                id="loan-liability-owner"
                value={liabilityOwnerUserId}
                onChange={(e) => setLiabilityOwnerUserId(e.target.value)}
              >
                <option value="">The business</option>
                {owners.map((owner) => (
                  <option key={owner.userId} value={owner.userId}>
                    {ownerLabel(owner)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {liabilityOwnerUserId !== "" ? (
              <p className="text-caption text-ink-muted">
                Payments on this loan will count as money that owner has taken out, not as a
                business cost.
              </p>
            ) : null}
          </div>
        </Disclosure>

        {mutation.isError ? (
          <p role="alert" className="text-body-sm text-critical-ink">
            {loanRefusalMessage(mutation.error, "record-loan")}
          </p>
        ) : null}
        <Button type="submit" size="cta" disabled={!canSave || mutation.isPending}>
          Record the loan
        </Button>
      </form>
    </Sheet>
  );
}
