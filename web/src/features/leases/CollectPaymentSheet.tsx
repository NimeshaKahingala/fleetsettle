import {
  format,
  parse,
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
import {
  AllocationPreview,
  standsAs,
  type AllocationLine,
} from "../../components/AllocationPreview.js";
import { AmountPad } from "../../components/AmountPad.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { DateField } from "../../components/DateField.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useToast, type ToastOptions } from "../../design/primitives/Toast.js";
import { useApi } from "../../lib/ApiContext.js";
import { ApiError } from "../../lib/api.js";
import { OBLIGATION_KIND_LABEL } from "../../lib/obligationStatusLabel.js";
import { useTapGuard } from "../../lib/useTapGuard.js";
import { useRequestKey } from "../../lib/useRequestKey.js";
import { PaymentSaved } from "./PaymentSaved.js";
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

// The kind too: the dues can come from more than one lease or trip.
const dueLabel = ({ kind, dueOn }: { kind: string; dueOn: string }) =>
  `${OBLIGATION_KIND_LABEL[kind] ?? kind} · ${formatShortDate(dueOn)}`;

/** The split `recordPayment` saves, from the same function (GAP-263). */
function previewLines(amountMinor: Minor, dues: LeaseObligationRow[]): AllocationLine[] {
  const { shares } = splitAcrossDues(
    amountMinor,
    dues.map((row) => ({ ...parseDueAmounts(row), row })),
  );
  return shares.map(({ due: { row }, takeMinor, status }) => ({
    key: row.id,
    dateLabel: dueLabel(row),
    amountMinor: takeMinor,
    clears: status !== "part_paid",
  }));
}

/** The same money on the same dues. */
const sameSplit = (a: AllocationLine[], b: AllocationLine[]): boolean =>
  a.length === b.length &&
  a.every((line, i) => line.key === b[i]?.key && line.amountMinor === b[i].amountMinor);

const sameLines = (a: AllocationLine[], b: AllocationLine[]): boolean =>
  sameSplit(a, b) && a.every((line, i) => line.clears === b[i]?.clears);

/** One tap on Confirm: what is sent, and what the person was shown. */
interface PaymentTry {
  body: CollectPaymentWireRequest;
  customerName: string;
  lines: AllocationLine[];
  /** One before it, from the same opening, got no answer: this may have been saved then. */
  again: boolean;
}

/** A server from before this page, as there is for a moment in a deploy, does not say what the dues are. */
type PaymentAnswer = PaymentResponse | Pick<PaymentResponse, "id">;
const saysWhere = (answer: PaymentAnswer): answer is PaymentResponse =>
  "allocations" in answer && answer.allocations.every((share) => "dueOn" in share);

/**
 * Where the payment went, by the server's answer, if that has to be told: it is
 * not where the preview said, or the person was told it may have been saved
 * (GAP-317). Otherwise null: the preview said it, and the sheet closes.
 */
function toTell({ lines: shown, again }: PaymentTry, answer: PaymentAnswer) {
  if (!saysWhere(answer)) return null;
  const lines = answer.allocations.map((share): AllocationLine => ({
    key: share.obligationId,
    dateLabel: dueLabel(share),
    amountMinor: parse(share.amountMinor),
    clears: share.status !== "part_paid",
    ...(share.status === "waived" || share.status === "written_off" ? { rest: share.status } : {}),
  }));
  // A repeat is answered with each due as it stands by now. That it was waived
  // or paid off since is not that the money went somewhere else (GAP-392).
  const differs = again ? !sameSplit(lines, shown) : !sameLines(lines, shown);
  if (!differs && !again) return null;
  return {
    lines,
    differs,
    totalMinor: parse(answer.amountMinor),
    creditMinor: parse(answer.unallocatedMinor),
  };
}

/**
 * GAP-392: the same, for a payment whose sheet was closed before the answer
 * came. It stays until it is put away, because nobody may be looking yet.
 */
function toldElsewhere(
  customerName: string,
  { lines, differs, totalMinor, creditMinor }: NonNullable<ReturnType<typeof toTell>>,
): ToastOptions {
  const parts = lines.map(
    (line) => `${line.dateLabel}, Rs ${format(line.amountMinor)}, ${standsAs(line)}`,
  );
  if (creditMinor > 0n) parts.push(`Rs ${format(creditMinor)} held as credit`);
  return {
    title: `Rs ${format(totalMinor)} from ${customerName} was saved${differs ? ", but what was owed had changed" : ""}.`,
    description: `It went to: ${parts.join("; ")}.`,
    durationMs: null,
  };
}

interface PaymentEntryProps {
  customerName: string;
  today: BusinessDate;
  /** From a read that started after this opening; `undefined` until there is one (`useCustomerDues`). */
  dues: LeaseObligationRow[] | undefined;
  open: boolean;
  /** The dues could not be read. */
  failure: ReturnType<typeof useCustomerDues>["failure"];
  /** The due this opening was for. */
  dueToFill: string | undefined;
  /** The last payment was saved and no list read since it has come back. */
  lastPaymentUnread: boolean;
  /** What became of the entries from earlier openings, once every answer came. */
  earlierAnswer: "saved" | "lost" | null;
  /** Confirm waits: for this opening's payment, or for one from an earlier opening. */
  saving: boolean;
  /** This opening's own payment is on its way. */
  sending: boolean;
  /** What this opening sent and got no answer to. */
  lost: PaymentTry[];
  /** Why the last try failed. */
  error: Error | null;
  onCollect: (amountMinor: Minor, occurredOn: BusinessDate, lines: AllocationLine[]) => void;
}

/**
 * GAP-319: where the pad takes the place of a preview nobody left, its keys are
 * under a thumb on its way to Confirm, and a tap there would change the amount.
 */
function PadFieldset({
  cameByItself,
  disabled,
  children,
}: {
  cameByItself: boolean;
  disabled: boolean;
  children: React.ReactNode;
}) {
  const isMeant = useTapGuard();
  return (
    <fieldset
      disabled={disabled}
      className="min-w-0"
      onClickCapture={(event) => {
        if (cameByItself && !isMeant(event)) event.stopPropagation();
      }}
    >
      {children}
    </fieldset>
  );
}

const isSignedOut = (error: unknown): boolean => error instanceof ApiError && error.status === 401;

/**
 * One opening of the sheet, from its amount to Confirm. Everything a person
 * enters lives here, and `CollectPaymentSheet` gives each opening its own copy,
 * so nothing an earlier one was waiting for can land in this one.
 */
function PaymentEntry({
  customerName,
  today,
  dues,
  open,
  failure,
  dueToFill,
  lastPaymentUnread,
  earlierAnswer,
  saving,
  sending,
  lost,
  error,
  onCollect,
}: PaymentEntryProps) {
  const [step, setStep] = useState<"enter" | "preview">("enter");
  const [amountMinor, setAmountMinor] = useState<Minor | null>(null);
  const [occurredOn, setOccurredOn] = useState<BusinessDate>(today);
  /**
   * How `amountMinor` was split when the person last saw it, or when a due
   * filled it in. It never follows newer dues in place (GAP-290).
   */
  const [seen, setSeen] = useState<AllocationLine[] | null>(null);
  // Not filled in while the last entry is unanswered: its answer may settle
  // this very due, and the same amount would then go to the next one.
  const [fillFrom, setFillFrom] = useState(saving ? undefined : dueToFill);
  /** A change in the dues is the last payment, not somebody else's work. */
  const [settling, setSettling] = useState(lastPaymentUnread);
  const [duesMoved, setDuesMoved] = useState(false);

  function backToAmount(cleared: boolean) {
    setStep("enter");
    setSeen(null);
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

  /**
   * GAP-317: the same payment was sent from here and got no answer. This is
   * that one again, under its key, so it is shown as it was then. The newest
   * dues may already be without what it paid, and would show the next one.
   */
  const unanswered =
    step === "preview" && amountMinor !== null
      ? lost.findLast(
          ({ body }) => body.amountMinor === toWire(amountMinor) && body.occurredOn === occurredOn,
        )
      : undefined;
  const now = dues !== undefined && amountMinor !== null ? previewLines(amountMinor, dues) : null;
  const isCurrent = now !== null && seen !== null && sameLines(now, seen);

  useEffect(() => {
    // Nor while it is being sent: the dues may be read after it is saved and
    // before it is answered.
    if (dues === undefined || sending || unanswered !== undefined) return;
    if (fillFrom !== undefined) {
      const due = dues.find((row) => row.id === fillFrom);
      const filled = due !== undefined ? stillOwedOnWire(due) : null;
      setAmountMinor(filled);
      setSeen(filled !== null ? previewLines(filled, dues) : null);
      setDuesMoved(due === undefined && !settling);
      setFillFrom(undefined);
    } else if (step === "preview" && seen === null && !settling) {
      setSeen(now);
    } else if (step === "preview" && !isCurrent) {
      backToAmount(settling);
      setDuesMoved(!settling);
    } else if (seen !== null && !isCurrent) {
      setSeen(null);
      // After a lost answer it may be this payment that changed them.
      setDuesMoved(!settling && lost.length === 0);
    }
    // From here on, a change is somebody else's.
    setSettling(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- acts on a list arriving, on Save, or on an answer
  }, [dues, step, sending]);

  const shown = unanswered?.lines ?? seen;
  const movedSince = unanswered !== undefined && now !== null && !sameLines(now, unanswered.lines);

  const problem =
    error !== null ? <p className="text-body-sm text-critical-ink">{error.message}</p> : null;

  return (
    <>
      {/* The same payment again does not wait for the dues, so only the sign-in is worth saying. */}
      {failure !== null && (unanswered === undefined || isSignedOut(failure.error)) ? (
        <QueryStateFailure
          error={failure.error}
          retry={failure.retry}
          of="what this customer owes"
        />
      ) : null}
      {open &&
      failure === null &&
      dues === undefined &&
      unanswered === undefined &&
      (step === "preview" || fillFrom !== undefined) ? (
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
          <PadFieldset disabled={fillFrom !== undefined} cameByItself={duesMoved}>
            <AmountPad
              key={fillFrom === undefined ? "ready" : "waiting"}
              title="Amount received"
              {...(amountMinor !== null ? { initialValueMinor: amountMinor } : {})}
              onSave={(value) => {
                if (value > 0n) {
                  // What was seen still stands for the same amount, unless it was sent.
                  if (value !== amountMinor || lost.length > 0) setSeen(null);
                  setAmountMinor(value);
                  setDuesMoved(false);
                  setStep("preview");
                }
              }}
            />
          </PadFieldset>
          {problem}
        </>
      ) : amountMinor !== null && shown !== null ? (
        <AllocationPreview
          totalMinor={amountMinor}
          partyLabel={customerName}
          lines={shown}
          onChangeAllocation={() => {
            setStep("enter");
          }}
          onConfirm={() => onCollect(amountMinor, occurredOn, shown)}
          confirmPending={saving}
          confirmDisabled={unanswered === undefined && !isCurrent}
          notice={
            movedSince || problem !== null ? (
              <>
                {movedSince ? (
                  <p className="text-body-sm text-ink-secondary">
                    What is owed has changed since this was sent. This payment may be why.
                  </p>
                ) : null}
                {problem}
              </>
            ) : null
          }
        />
      ) : (
        problem
      )}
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
 * the same list, every open due the customer has (GAP-263). Where the money
 * went another way, or an answer was lost, `PaymentSaved` says what the server
 * recorded before the sheet closes, or a toast does if it was already closed.
 * Party-level all the way down, which is also why this sheet takes no `leaseId`/`tripId` —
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
  const { showToast } = useToast();
  const requestKey = useRequestKey(open);
  const { dues, failure, opening, tick, readAt } = useCustomerDues(customerId, open);
  /** When a payment from this sheet was last saved, on `useCustomerDues`'s clock. */
  const [savedAt, setSavedAt] = useState(0);

  // One customer's: the dues this sheet shows are changed by any payment of
  // theirs still on its way, wherever it was entered from here.
  const mutation = useEntryMutation(open, {
    entry: ["collect-payment", customerId],
    sameEntry: true,
    mutationFn: ({ body }: PaymentTry) => api.post<PaymentAnswer>("/api/payment", body),
    onSuccess: (payment, sent, onScreen) => {
      setSavedAt(tick());
      onCollected();
      const where = toTell(sent, payment);
      if (onScreen) {
        if (where === null) onOpenChange(false);
      } else if (where !== null) {
        showToast(toldElsewhere(sent.customerName, where));
      }
    },
  });
  const { earlier, lost } = mutation;
  const told =
    mutation.isSuccess && mutation.request !== undefined
      ? toTell(mutation.request, mutation.data)
      : null;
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
  function collect(amountMinor: Minor, occurredOn: BusinessDate, lines: AllocationLine[]) {
    mutation.mutate({
      body: {
        partyType: "customer",
        partyId: customerId,
        amountMinor: toWire(amountMinor),
        occurredOn,
        requestKey: requestKey(),
      },
      customerName,
      lines,
      again: lost.length > 0,
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Collect payment">
      <div className="flex flex-col gap-4">
        <LastEntryNote mutation={mutation} settling={{ open, now: lastPaymentUnread }} />
        {told !== null ? (
          <PaymentSaved {...told} customerName={customerName} onDone={() => onOpenChange(false)} />
        ) : (
          <PaymentEntry
            key={opening}
            customerName={customerName}
            today={today}
            // A list from before the last payment is never handed on, not even for
            // the moment between its answer and the next read being asked for.
            dues={open && !lastPaymentUnread ? dues : undefined}
            open={open}
            failure={failure}
            dueToFill={initialDueId}
            lastPaymentUnread={lastPaymentUnread}
            earlierAnswer={earlierAnswer}
            saving={mutation.isPending || earlierPending}
            sending={mutation.isPending}
            lost={lost}
            error={mutation.error}
            onCollect={collect}
          />
        )}
      </div>
    </Sheet>
  );
}
