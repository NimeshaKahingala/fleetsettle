import {
  parseDueAmounts,
  splitAcrossDues,
  stillOwedOnWire,
  toWire,
  type BusinessDate,
  type Minor,
} from "@fleetsettle/shared";
import type {
  LeaseObligationRow,
  PaymentResponse,
  recordPaymentRequestSchema,
} from "@fleetsettle/shared/schemas";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { AllocationPreview, type AllocationLine } from "../../components/AllocationPreview.js";
import { AmountPad } from "../../components/AmountPad.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { DateField } from "../../components/DateField.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { OBLIGATION_KIND_LABEL } from "../../lib/obligationStatusLabel.js";
import { useRequestKey } from "../../lib/useRequestKey.js";
import { useCustomerDues } from "./useCustomerDues.js";
import { useEntryMutation } from "../../lib/useEntryMutation.js";

type CollectPaymentWireRequest = z.input<typeof recordPaymentRequestSchema>;

export interface CollectPaymentSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  customerName: string;
  today: BusinessDate;
  /** F-2.2's "tap the due" fills in what is still owed on that one due, as the sheet's own read has it. The write is still party-level (§6.5): it pays the customer's oldest due first, whichever was tapped. */
  initialDueId?: string;
  /** Fires after a successful collection, before the sheet closes — the caller owns its own query invalidation (a lease's dues, a trip's own receivable), since this sheet has no idea which screen opened it. The customer's open dues are this sheet's own. */
  onCollected: () => void;
}

function formatShortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/** The split `recordPayment` saves, from the same function (GAP-263). */
function previewLines(amountMinor: Minor, dues: LeaseObligationRow[]): AllocationLine[] {
  const { shares } = splitAcrossDues(
    amountMinor,
    dues.map((row) => ({ ...parseDueAmounts(row), row })),
  );
  return shares.map(({ due: { row }, takeMinor, status }) => ({
    key: row.id,
    // The kind too: the dues can come from more than one lease or trip.
    dateLabel: `${OBLIGATION_KIND_LABEL[row.kind] ?? row.kind} · ${formatShortDate(row.dueOn)}`,
    amountMinor: takeMinor,
    clears: status !== "part_paid",
  }));
}

interface PaymentEntryProps {
  customerName: string;
  today: BusinessDate;
  /** From a read that started after this opening; `undefined` until there is one (`useCustomerDues`). */
  dues: LeaseObligationRow[] | undefined;
  /** False while the sheet is closing, or while the failed read is explained above. */
  sayChecking: boolean;
  /** The due this opening was for. */
  dueToFill: string | undefined;
  /** The last payment was saved and no list read since it has come back. */
  lastPaymentUnread: boolean;
  /** What became of the entries from earlier openings, once every answer came. */
  earlierAnswer: "saved" | "lost" | null;
  saving: boolean;
  onCollect: (amountMinor: Minor, occurredOn: BusinessDate) => void;
}

/** The dues are read afresh each time, so two lists are the same when their content is. */
const sameDues = (a: LeaseObligationRow[], b: LeaseObligationRow[]) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * One opening of the sheet, from its amount to Confirm. Everything a person
 * enters lives here, and `CollectPaymentSheet` gives each opening its own copy,
 * so nothing an earlier one was waiting for can land in this one.
 */
function PaymentEntry({
  customerName,
  today,
  dues,
  sayChecking,
  dueToFill,
  lastPaymentUnread,
  earlierAnswer,
  saving,
  onCollect,
}: PaymentEntryProps) {
  const [step, setStep] = useState<"enter" | "preview">("enter");
  const [amountMinor, setAmountMinor] = useState<Minor | null>(null);
  const [occurredOn, setOccurredOn] = useState<BusinessDate>(today);
  /** The dues the preview was made from: it never follows a newer list in place (GAP-290). */
  const [previewedDues, setPreviewedDues] = useState<LeaseObligationRow[] | null>(null);
  // Not filled in while the last entry is unanswered: its answer may settle
  // this very due, and the same amount would then go to the next one.
  const [fillFrom, setFillFrom] = useState(saving ? undefined : dueToFill);
  /** A change in the dues is the last payment, not somebody else's work. */
  const [settling, setSettling] = useState(lastPaymentUnread);
  const [duesMoved, setDuesMoved] = useState(false);

  function backToAmount(cleared: boolean) {
    setStep("enter");
    setPreviewedDues(null);
    if (cleared) setAmountMinor(null);
  }

  // GAP-274: the answer to an earlier entry never leaves the next one on its
  // preview. It can settle the due that preview names, and Confirm, which was
  // waiting for it, would go live under the thumb pointing at another due.
  useEffect(() => {
    if (earlierAnswer === null) return;
    const saved = earlierAnswer === "saved";
    if (saved) setSettling(true);
    if (step === "preview") backToAmount(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- acts once, on the answer
  }, [earlierAnswer]);

  useEffect(() => {
    if (dues === undefined) return;
    if (fillFrom !== undefined) {
      const due = dues.find((row) => row.id === fillFrom);
      setAmountMinor(due !== undefined ? stillOwedOnWire(due) : null);
      setDuesMoved(due === undefined && !settling);
      setFillFrom(undefined);
    } else if (step === "preview") {
      if (previewedDues === null && !settling) {
        setPreviewedDues(dues);
      } else if (previewedDues === null || !sameDues(dues, previewedDues)) {
        backToAmount(settling);
        setDuesMoved(!settling);
      }
    }
    // From here on, a change is somebody else's.
    setSettling(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- acts on a list arriving, or on Save
  }, [dues, step]);

  const current = dues !== undefined && previewedDues !== null && sameDues(dues, previewedDues);

  return (
    <>
      {sayChecking && dues === undefined && (step === "preview" || fillFrom !== undefined) ? (
        <p role="status" className="text-body-sm text-ink-secondary">
          Checking what is owed…
        </p>
      ) : null}
      {duesMoved ? (
        <p role="status" className="text-body-sm text-ink-secondary">
          What is owed has changed. Check the amount.
        </p>
      ) : null}
      {step === "enter" ? (
        <>
          <DateField label="Date" value={occurredOn} onChange={setOccurredOn} today={today} />
          {/* Waits for the due's amount, so it never lands over typed digits. */}
          <fieldset disabled={fillFrom !== undefined} className="min-w-0">
            <AmountPad
              key={fillFrom === undefined ? "ready" : "waiting"}
              title="Amount received"
              {...(amountMinor !== null ? { initialValueMinor: amountMinor } : {})}
              onSave={(value) => {
                if (value > 0n) {
                  setAmountMinor(value);
                  setDuesMoved(false);
                  setStep("preview");
                }
              }}
            />
          </fieldset>
        </>
      ) : amountMinor !== null && previewedDues !== null ? (
        <AllocationPreview
          totalMinor={amountMinor}
          partyLabel={customerName}
          lines={previewLines(amountMinor, previewedDues)}
          onChangeAllocation={() => backToAmount(false)}
          onConfirm={() => onCollect(amountMinor, occurredOn)}
          confirmPending={saving}
          confirmDisabled={!current}
        />
      ) : null}
    </>
  );
}

/**
 * F-2.2/UC-11: amount + date, then the oldest-first `AllocationPreview`
 * before anything writes (the add-screen skill's own rule: "any write that
 * allocates across items shows `AllocationPreview` **before** it writes").
 * The write itself is `POST /api/payment` — party-level, no obligation ids
 * — and the server decides what is settled when it saves. The preview shows
 * the same thing because it runs the same function (`splitAcrossDues`) over
 * the same list, every open due the customer has (GAP-263). Party-level all
 * the way down, which is also why this sheet takes no `leaseId`/`tripId` —
 * `LeaseHubScreen` and `TripDetailScreen` (GAP-57) both open it against a
 * customer, never against a specific record.
 */
export function CollectPaymentSheet({
  open,
  onOpenChange,
  customerId,
  customerName,
  today,
  initialDueId,
  onCollected,
}: CollectPaymentSheetProps) {
  const api = useApi();
  const requestKey = useRequestKey(open);
  const { dues, failure, opening, tick, readAt } = useCustomerDues(customerId, open);
  /** When a payment from this sheet was last saved, on `useCustomerDues`'s clock. */
  const [savedAt, setSavedAt] = useState(0);

  // One customer's: the dues this sheet shows are changed by any payment of
  // theirs still on its way, wherever it was entered from here.
  const mutation = useEntryMutation(open, {
    entry: ["collect-payment", customerId],
    sameEntry: true,
    mutationFn: (request: CollectPaymentWireRequest) =>
      api.post<PaymentResponse>("/api/payment", request),
    onSuccess: (_payment, _request, onScreen) => {
      setSavedAt(tick());
      onCollected();
      if (onScreen) onOpenChange(false);
    },
  });
  const { earlier } = mutation;
  /** M-57: this payment's preview would name dues an earlier one is about to settle, so Confirm waits for it. */
  const earlierPending = earlier.some(({ status }) => status === "pending");
  const earlierAnswer =
    earlier.length === 0 || earlierPending
      ? null
      : earlier.some(({ status }) => status === "success")
        ? "saved"
        : "lost";
  // Only this sheet's own payment counts, and only until a list read after it
  // is back: a write-off since then is not "your last entry".
  const lastPaymentUnread = readAt < savedAt;

  // GAP-274: the whole request is fixed here, at the tap (see `useRequestKey`).
  function collect(amountMinor: Minor, occurredOn: BusinessDate) {
    mutation.mutate({
      partyType: "customer",
      partyId: customerId,
      amountMinor: toWire(amountMinor),
      occurredOn,
      requestKey: requestKey(),
    });
  }

  return (
    <Sheet onOldFigures="own-rule" open={open} onOpenChange={onOpenChange} title="Collect payment">
      <div className="flex flex-col gap-4">
        <LastEntryNote mutation={mutation} settling={{ open, now: lastPaymentUnread }} />
        {failure !== null ? (
          <QueryStateFailure
            error={failure.error}
            retry={failure.retry}
            of="what this customer owes"
          />
        ) : null}
        <PaymentEntry
          key={opening}
          customerName={customerName}
          today={today}
          // A list from before the last payment is never handed on, not even for
          // the moment between its answer and the next read being asked for.
          dues={open && !lastPaymentUnread ? dues : undefined}
          sayChecking={open && failure === null}
          dueToFill={initialDueId}
          lastPaymentUnread={lastPaymentUnread}
          earlierAnswer={earlierAnswer}
          saving={mutation.isPending || earlierPending}
          onCollect={collect}
        />
        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
      </div>
    </Sheet>
  );
}
