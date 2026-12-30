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
import { useMutation } from "@tanstack/react-query";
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
  const [step, setStep] = useState<"enter" | "preview">("enter");
  const [amountMinor, setAmountMinor] = useState<Minor | null>(null);
  const [occurredOn, setOccurredOn] = useState<BusinessDate>(today);
  const {
    state: duesState,
    reading: duesReading,
    outOfDate: duesOutOfDate,
    dues,
    current: duesCurrent,
    readAgain,
  } = useCustomerDues(customerId, open);
  /** The dues the preview was made from: it never follows a newer list in place (GAP-290). */
  const [previewedDues, setPreviewedDues] = useState<LeaseObligationRow[] | null>(null);
  /** The due whose amount goes in once the dues have been read. */
  const [dueToFill, setDueToFill] = useState<string | null>(null);
  const [duesMoved, setDuesMoved] = useState(false);
  /** Opened before the last payment showed in the dues: a change to them is that payment. */
  const [settling, setSettling] = useState(false);

  // GAP-274: the answer to an earlier entry never leaves the next one on its
  // preview. It can settle the due that preview names, and Confirm, which was
  // waiting for it, would go live under the thumb pointing at another due.
  const mutation = useMutation({
    mutationFn: (request: CollectPaymentWireRequest) =>
      api.post<PaymentResponse>("/api/payment", request),
    onSuccess: (_payment, { requestKey: savedKey }) => {
      readAgain();
      onCollected();
      if (savedKey === requestKey()) {
        onOpenChange(false);
      } else {
        setSettling(true);
        if (step === "preview") {
          setAmountMinor(null);
          setPreviewedDues(null);
          setStep("enter");
        }
      }
    },
    onError: (_err, { requestKey: failedKey }) => {
      if (failedKey !== requestKey()) {
        setPreviewedDues(null);
        setStep("enter");
      }
    },
  });

  /** The last payment is saved, but the dues here are still from before it. */
  const lastPaymentUnread = mutation.isSuccess && duesOutOfDate;

  useEffect(() => {
    if (open) {
      setStep("enter");
      setAmountMinor(null);
      // Not refilled while the last entry is unanswered: its answer may settle
      // this very due, and the same amount would then go to the next one.
      // Otherwise filled in below, once the dues have been read again.
      setDueToFill(mutation.isPending ? null : (initialDueId ?? null));
      setPreviewedDues(null);
      setDuesMoved(false);
      setSettling(lastPaymentUnread);
      setOccurredOn(today);
    }
    // Sync on open, not close — this sheet stays mounted continuously
    // (`LeaseHubScreen` never conditionally unmounts it, unlike
    // `AdjustObligationSheet`), and `initialDueId` differs per due
    // that opens it. A close-only reset would seed `useState`'s initial
    // value once at first mount and never again, leaving every later
    // due's own pre-fill invisible — the bug this fixes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync-on-open only, see above
  }, [open]);

  useEffect(() => {
    if (!open || !duesCurrent || dues === undefined || dueToFill === null) return;
    const due = dues.find((row) => row.id === dueToFill);
    setAmountMinor(due !== undefined ? stillOwedOnWire(due) : null);
    setDuesMoved(due === undefined && !settling);
    setDueToFill(null);
  }, [open, duesCurrent, dues, dueToFill, settling]);

  // GAP-290: the list keeps its identity while its content is the same, so a
  // different one means what is owed changed under the preview.
  const previewOutdated = previewedDues !== null && dues !== previewedDues;
  useEffect(() => {
    if (!open || step !== "preview" || dues === undefined) return;
    if (previewedDues === null) {
      setPreviewedDues(dues);
    } else if (previewOutdated) {
      setStep("enter");
      setPreviewedDues(null);
      if (settling) setAmountMinor(null);
      else setDuesMoved(true);
    }
  }, [open, step, dues, previewedDues, previewOutdated, settling]);

  // GAP-274: the whole request is fixed here, at the tap (see `useRequestKey`).
  function collect(value: Minor) {
    mutation.mutate({
      partyType: "customer",
      partyId: customerId,
      amountMinor: toWire(value),
      occurredOn,
      requestKey: requestKey(),
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Collect payment">
      <div className="flex flex-col gap-4">
        <LastEntryNote open={open} mutation={mutation} settling={lastPaymentUnread} />
        {duesState.kind === "error" && !duesReading ? (
          <QueryStateFailure
            error={duesState.error}
            retry={duesState.retry}
            of="what this customer owes"
          />
        ) : !duesCurrent && (step === "preview" || dueToFill !== null) ? (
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
            <fieldset disabled={dueToFill !== null} className="min-w-0">
              <AmountPad
                key={dueToFill === null ? "ready" : "waiting"}
                title="Amount received"
                {...(amountMinor !== null ? { initialValueMinor: amountMinor } : {})}
                onSave={(value) => {
                  if (value > 0n) {
                    setAmountMinor(value);
                    setPreviewedDues(dues ?? null);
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
            onChangeAllocation={() => setStep("enter")}
            onConfirm={() => collect(amountMinor)}
            confirmPending={mutation.isPending}
            confirmDisabled={!duesCurrent || previewOutdated}
          />
        ) : null}
        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
      </div>
    </Sheet>
  );
}
