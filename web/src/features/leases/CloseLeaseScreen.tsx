import {
  format,
  parse,
  stillOwedOnWire,
  toWire,
  type BusinessDate,
  type Minor,
} from "@fleetsettle/shared";
import type {
  CloseLeaseResponse,
  closeLeaseRequestSchema,
  CustomerResponse,
  LeaseClosureSummaryResponse,
  LeaseDepositResponse,
  LeaseResponse,
  OdometerSource,
  settleLeaseDepositRequestSchema,
  SettleLeaseDepositResponse,
} from "@fleetsettle/shared/schemas";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { DateField } from "../../components/DateField.js";
import { Money } from "../../components/Money.js";
import { MoneyField } from "../../components/MoneyField.js";
import { PhotoCapture } from "../../components/PhotoCapture.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { usePhotoUpload } from "../../lib/attachmentUploader.js";
import { ConditionPhotos } from "./ConditionPhotos.js";
import { CONDITION_PHOTO_SLOTS } from "./conditionPhotoSlots.js";
import { Badge } from "../../design/primitives/Badge.js";
import { Card } from "../../design/primitives/Card.js";
import { Field } from "../../design/primitives/Field.js";
import { Input } from "../../design/primitives/Input.js";
import { Label } from "../../design/primitives/Label.js";
import { NoteField } from "../../design/primitives/NoteField.js";
import { Screen } from "../../design/primitives/Screen.js";
import { Section } from "../../design/primitives/Section.js";
import { StatTile } from "../../design/primitives/StatTile.js";
import { useApi } from "../../lib/ApiContext.js";
import { cn } from "../../lib/cn.js";
import {
  INCIDENT_STATUS_BADGE_VARIANT,
  INCIDENT_STATUS_LABEL,
} from "../../lib/incidentStatusLabel.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { useLeaseQuery } from "./useLeaseQuery.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";

export interface CloseLeaseScreenProps {
  leaseId: string;
  today: BusinessDate;
  onBack: () => void;
  onClosed: (vehicleId: string) => void;
}

type CloseLeaseWireRequest = z.input<typeof closeLeaseRequestSchema>;
type SettleDepositWireRequest = z.input<typeof settleLeaseDepositRequestSchema>;

const STEP_LABELS = ["Stop & final period", "Closure summary", "Condition", "Deposit", "Close out"];

const ODOMETER_SOURCE_LABEL: Record<OdometerSource, string> = {
  photo: "Photo",
  in_person: "In person",
  reported: "Reported",
  at_return: "At return",
};

// GAP-140 (19 Aug 2026 live QA pass, F-3b): `trip_fare` was missing — INV-18
// pulls every `owed_to_us` obligation kind against the customer, not only
// this lease's own, so any kind belongs here. `management_fee` is
// deliberately absent: it is always `owed_by_us`/`partyType: "partner"`
// (management-fee.ts), so it can never reach a customer's outstanding list.
const DUE_KIND_LABEL: Record<string, string> = {
  rent: "Rent",
  trip_fare: "Trip fare",
  mileage_excess: "Mileage excess",
  post_closure_charge: "Late charge",
};

function chipClass(selected: boolean): string {
  return cn(
    "min-h-tap rounded-sm border px-3 text-body",
    selected
      ? "border-brand bg-brand-wash text-brand-ink"
      : "border-transparent bg-surface-sunken text-ink-primary",
  );
}

function formatShortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/** M-62: what the close did beyond this final period, one line each. Nothing for an ordinary one. */
function closedCopy(closed: CloseLeaseResponse): string[] {
  const rs = (minor: string) => `Rs ${format(parse(minor))}`;
  const lines: string[] = [];
  const rent = closed.laterRentNotOwed;
  if (rent !== undefined) {
    const months =
      rent.periodCount === 1 ? "the month" : `the ${rent.periodCount.toString()} months`;
    lines.push(
      `${rs(rent.amountMinor)} of rent for ${months} after the closing date is no longer owed.`,
    );
  }
  if (closed.creditUsedMinor !== undefined) {
    lines.push(`${rs(closed.creditUsedMinor)} already paid now covers what else they owed.`);
  }
  if (closed.keptAsCreditMinor !== undefined) {
    lines.push(
      `${rs(closed.keptAsCreditMinor)} already paid is not needed for this rent now. It is kept as the customer's credit, and goes towards whatever they are charged next.`,
    );
  }
  if (closed.depositPutBackMinor !== undefined) {
    lines.push(
      `${rs(closed.depositPutBackMinor)} of a deposit had been used for rent no longer owed, and is held again.`,
    );
  }
  if (closed.laterRentWrittenOffMinor !== undefined) {
    lines.push(
      `${rs(closed.laterRentWrittenOffMinor)} of rent for after the closing date was written off earlier. That was left as it is.`,
    );
  }
  if (closed.laterRentLostMinor !== undefined) {
    lines.push(
      `${rs(closed.laterRentLostMinor)} of rent for after the closing date was a payment you took the loss on. That was left as it is.`,
    );
  }
  return lines;
}

/**
 * Why a step was refused. It is at the foot of the form, under the button on a
 * 360×640 phone, so it is brought into view and read out (GAP-354).
 */
function StepError({ message }: { message: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    // `?.()`: jsdom has no `scrollIntoView`.
    ref.current?.scrollIntoView?.({ block: "center" });
  }, [message]);
  return (
    <p ref={ref} role="alert" className="text-body-sm text-critical-ink">
      {message}
    </p>
  );
}

const FINISHED_STATUS_WORD: Record<string, string> = {
  released: "paid back",
  applied: "applied to unpaid dues",
  retained: "retained",
};

/**
 * Second-round review (4d): what the deposit step says when there is nothing
 * for it to settle — keyed on the live balance, never on the status alone.
 * A deposit whose status says finished but which still has money recorded in
 * it is not "nothing left": that money is excluded from every held-deposit
 * figure (INV-4 reads `held`/`hold_window` only), so it is named plainly
 * rather than hidden behind a tidy sentence.
 */
function depositStandingCopy(deposit: LeaseDepositResponse): string {
  const held = parse(deposit.heldMinor);
  if (held <= 0n) return "Nothing is left to settle on this deposit.";
  if (deposit.status === "hold_window") {
    return deposit.holdReleaseDate !== null
      ? `This deposit is on hold until ${formatShortDate(deposit.holdReleaseDate)}. Release it from Deposits to release — early, if you need to.`
      : "This deposit is on hold. Release it from Deposits to release.";
  }
  const word = FINISHED_STATUS_WORD[deposit.status] ?? deposit.status;
  return `This deposit is marked ${word}, but Rs ${format(held)} is still recorded in it and is not counted as money held. It needs correcting.`;
}

/**
 * F-2.6/UC-16, W-26/W-29/W-30 — "the order is the feature." One route
 * (`/leases/:id/close`), an in-screen stepper rather than seven routes
 * (§3.3 gives the lease exactly one route for all of F-2.1→F-2.8, and this
 * mirrors the calendar's own single-named-sub-route precedent). Steps 1–3
 * of UC-16's own numbering are ONE API call (`closeLeaseRequestSchema`
 * bundles "stop the clock," the final period's treatment and the closing
 * odometer together) — so this wizard's own step 0 is that one form.
 *
 * **There is no stepping back over a posted step.** Once the close call
 * lands, the lease is really `closing` — a fact posted to the ledger, not a
 * screen the manager is still drafting. A "step back" from step 2 to step
 * 0 would either resubmit a close that already happened or silently do
 * nothing, both worse than removing the affordance. **The header's Back
 * always leaves the flow** (back to the lease), on every step: leaving is
 * safe because a `closing` lease resumes at the closure summary when the
 * screen is opened again (GAP-233), so it never strands the manager inside
 * a half-finished closure. Recorded here rather than guessed at silently.
 */
export function CloseLeaseScreen({ leaseId, today, onBack, onClosed }: CloseLeaseScreenProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [closed, setClosed] = useState<CloseLeaseResponse | null>(null);
  // W-30: the return condition set. The lease already exists here, so these
  // are flushed against its id on leaving the Condition step (F-2.6 step 5).
  const returnPhotos = usePhotoUpload("condition_return", "lease");

  // The lease read decides where the flow starts (a `closing` lease resumes
  // at the summary — GAP-233), so no step renders until it settles: a
  // pending read shows a loading line and a failed one the standard failure
  // notice with a retry (`leaseState` below). Never a live "Stop the clock"
  // on a lease this screen has not yet read.
  const leaseQuery = useLeaseQuery(leaseId);
  // allow: title fallback only ("Close the lease"); the flow's real content
  // (unpaid dues, deposit) is summaryQuery/depositQuery, both wrapped below.
  const customerQuery = useQuery({
    queryKey: ["customer", leaseQuery.data?.customerId],
    queryFn: () => {
      const customerId = leaseQuery.data?.customerId;
      if (customerId === undefined) throw new Error("lease not loaded yet");
      return api.get<CustomerResponse>(`/api/customer/${customerId}`);
    },
    enabled: leaseQuery.data !== undefined,
  });
  const summaryQuery = useQuery({
    queryKey: ["lease", leaseId, "closure-summary"],
    queryFn: () => api.get<LeaseClosureSummaryResponse>(`/api/lease/${leaseId}/closure-summary`),
    enabled: step >= 1,
  });
  const depositQuery = useQuery({
    queryKey: ["lease", leaseId, "deposit"],
    queryFn: () => api.get<LeaseDepositResponse | null>(`/api/lease/${leaseId}/deposit`),
    enabled: step >= 1,
  });

  // Step 0 — stop the clock / final period / mileage.
  const [closingDate, setClosingDate] = useState<BusinessDate>(today);
  const [finalPeriodMode, setFinalPeriodMode] = useState<"full" | "days_used" | "agreed">(
    "days_used",
  );
  const [agreedAmountMinor, setAgreedAmountMinor] = useState<Minor | null>(null);
  const [note, setNote] = useState("");
  const [hasClosingReading, setHasClosingReading] = useState(false);
  const [closingOdometerKm, setClosingOdometerKm] = useState("");
  const [odometerSource, setOdometerSource] = useState<OdometerSource | null>(null);

  // Step 3 — settle the deposit.
  // GAP-232 review: `null` on arrival and again after a partial retain — no
  // action is pre-chosen, so Next → Next → a third tap on the same spot (or
  // a second tap after a partial retain) cannot pay anything out until the
  // manager picks one deliberately.
  const [depositAction, setDepositAction] = useState<"refund" | "retain" | "hold" | null>(null);
  const [retainAmountMinor, setRetainAmountMinor] = useState<Minor | null>(null);
  const [depositReason, setDepositReason] = useState("");
  const [depositOccurredOn, setDepositOccurredOn] = useState<BusinessDate>(today);
  // GAP-232: set once a retain kept only part — the step stays open for the rest.
  const [partRetained, setPartRetained] = useState(false);

  // GAP-233: a lease already `closing` (stopped earlier, then left mid-way)
  // resumes at the closure summary — step 0's "Stop the clock" has already
  // happened on the server and `closeLease` refuses it a second time. The
  // summary comes first again, not the deposit, because INV-18 refuses to
  // let the deposit be settled blind. Read once, from the lease itself.
  const leaseStatus = leaseQuery.data?.status;
  useEffect(() => {
    if (leaseStatus === "closing") setStep((current) => (current === 0 ? 1 : current));
  }, [leaseStatus]);

  // M-61: each step's whole request is fixed at the tap, in the three functions
  // after these. One name for all three: they are one closure, sent in order.
  const closeMutation = useEntryMutation(true, {
    entry: "close-lease",
    mutationFn: ({ path, body }: HeldRequest) => api.post<CloseLeaseResponse>(path, body),
    onSuccess: (result, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["lease", leaseId] });
      // GAP-310: Home's "Rent due" counts the months just taken off (GAP-144).
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
      // And the customer's own dues, payments and deposit, when money moved off those months.
      void queryClient.invalidateQueries({ queryKey: ["customer"] });
      if (!onScreen) return;
      setClosed(result);
      setStep(1);
    },
  });

  const settleDepositMutation = useEntryMutation(true, {
    entry: "close-lease",
    mutationFn: ({ path, body }: HeldRequest) => api.post<SettleLeaseDepositResponse>(path, body),
    onSuccess: (result, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["lease", leaseId, "deposit"] });
      if (!onScreen) return;
      // GAP-232: retaining part is not the end of the deposit — the rest is
      // still the customer's money, still `held`. Moving on to close out here
      // would leave it with no screen that could ever pay it back, so the
      // step stays open (showing the new "Currently held") until the rest is
      // refunded, retained or put on hold.
      if (result.status === "held" && parse(result.heldMinor) > 0n) {
        setPartRetained(true);
        setDepositAction(null);
        setRetainAmountMinor(null);
        setDepositReason("");
        return;
      }
      setStep(4);
    },
  });

  const closeOutMutation = useEntryMutation(true, {
    entry: "close-lease",
    mutationFn: ({ path, body }: HeldRequest) => api.post<LeaseResponse>(path, body),
    onSuccess: (lease, _request, onScreen) => {
      if (onScreen) onClosed(lease.vehicleId);
    },
  });

  function stopTheClock() {
    const km = Number.parseInt(closingOdometerKm, 10);
    closeMutation.mutate({
      path: `/api/lease/${leaseId}/close`,
      body: {
        closingDate,
        finalPeriodMode,
        ...(finalPeriodMode === "agreed" && agreedAmountMinor !== null
          ? { agreedAmountMinor: toWire(agreedAmountMinor) }
          : {}),
        ...(note.trim() !== "" ? { note: note.trim() } : {}),
        ...(hasClosingReading && !Number.isNaN(km) && odometerSource !== null
          ? { closingOdometerKm: km, odometerSource }
          : {}),
      } satisfies CloseLeaseWireRequest,
    });
  }

  function settleDeposit() {
    if (depositAction === null) return;
    settleDepositMutation.mutate({
      path: `/api/lease/${leaseId}/settle-deposit`,
      body: {
        action: depositAction,
        ...(depositAction === "retain" && retainAmountMinor !== null
          ? { amountMinor: toWire(retainAmountMinor) }
          : {}),
        ...(depositReason.trim() !== "" ? { reason: depositReason.trim() } : {}),
        occurredOn: depositOccurredOn,
      } satisfies SettleDepositWireRequest,
    });
  }

  function closeOut() {
    closeOutMutation.mutate({ path: `/api/lease/${leaseId}/close-out`, body: {} });
  }

  const leaseState = useQueryState(leaseQuery);
  const summaryState = useQueryState(summaryQuery);
  const depositState = useQueryState(depositQuery);

  const deposit = depositQuery.data ?? null;
  const hasDeposit = deposit !== null;
  // GAP-233: on a resumed closure the deposit may already be on hold or
  // settled — only a `held` deposit with money in it has anything to settle
  // here; anything else is shown as it stands and the step moves on.
  const depositToSettle =
    deposit !== null && deposit.status === "held" && parse(deposit.heldMinor) > 0n;

  const primaryAction =
    step === 0
      ? {
          label: "Stop the clock",
          onClick: stopTheClock,
          disabled:
            closeMutation.isPending ||
            (finalPeriodMode === "agreed" && agreedAmountMinor === null) ||
            (hasClosingReading && (closingOdometerKm.trim() === "" || odometerSource === null)),
        }
      : step === 1
        ? { label: "Next", onClick: () => setStep(2) }
        : step === 2
          ? {
              label: "Next",
              onClick: () => {
                // Hand every captured return photo to the background
                // uploader keyed to this lease (W-30), then move on — the
                // gallery refetches so a photo that confirms shows here.
                returnPhotos.flush(leaseId);
                void queryClient.invalidateQueries({
                  queryKey: ["attachments", "lease", leaseId],
                });
                setStep(3);
              },
            }
          : step === 3
            ? // GAP-101: a failed deposit read must not silently fall through
              // to "no deposit, Next" — that would skip settling a real
              // deposit this screen simply couldn't confirm.
              depositState.kind === "error"
              ? { label: "Try again", onClick: depositState.retry }
              : depositToSettle
                ? {
                    label: "Settle deposit",
                    onClick: settleDeposit,
                    disabled:
                      settleDepositMutation.isPending ||
                      depositAction === null ||
                      (depositAction === "retain" && retainAmountMinor === null),
                  }
                : {
                    label: "Next",
                    onClick: () => setStep(4),
                    // Still loading: never a "Next" that skips a deposit not yet read.
                    disabled: depositQuery.data === undefined,
                  }
            : {
                label: "Close out",
                onClick: closeOut,
                disabled: closeOutMutation.isPending,
              };

  // The lease read must settle before any step shows (see `leaseQuery`), and
  // a `closing` lease must have been moved on to the summary first — so the
  // live "Stop the clock" either. Keyed on the data, not the state: a
  // background refetch that fails after the lease has loaded (the
  // invalidation after "Stop the clock") must not throw the manager out of
  // a closure already under way.
  if (leaseQuery.data === undefined || (leaseStatus === "closing" && step === 0)) {
    return (
      <Screen title={customerQuery.data?.name ?? "Close the lease"} onBack={onBack}>
        {leaseState.kind === "error" ? (
          <QueryStateFailure error={leaseState.error} retry={leaseState.retry} of="this lease" />
        ) : (
          // The form is on its way: `UpdatePrompt` would otherwise come and go with it.
          <p className="text-body-sm text-ink-muted" data-entry-field>
            Loading…
          </p>
        )}
      </Screen>
    );
  }

  return (
    <Screen
      title={customerQuery.data?.name ?? "Close the lease"}
      onBack={onBack}
      primaryAction={primaryAction}
    >
      {/* An entry on every step: a lease already being closed opens on one with no field. */}
      <div className="flex flex-col gap-4" data-entry-field>
        <LastEntryNote
          mutation={
            step === 0 ? closeMutation : step === 3 ? settleDepositMutation : closeOutMutation
          }
        />
        <div className="flex flex-col gap-1">
          <p className="text-caption text-ink-muted">
            Step {step + 1} of {STEP_LABELS.length} · {STEP_LABELS[step]}
          </p>
          <div className="h-1 w-full rounded-full bg-line-hairline">
            <div
              className="h-1 rounded-full bg-brand"
              style={{ width: `${(((step + 1) / STEP_LABELS.length) * 100).toString()}%` }}
            />
          </div>
        </div>

        {step === 0 ? (
          <div className="flex flex-col gap-4">
            <DateField
              label="Closing date"
              value={closingDate}
              today={today}
              onChange={setClosingDate}
            />
            <div className="flex flex-col gap-2">
              <Label>This final period</Label>
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  aria-pressed={finalPeriodMode === "full"}
                  onClick={() => setFinalPeriodMode("full")}
                  className={chipClass(finalPeriodMode === "full")}
                >
                  Charge the full period
                </button>
                <button
                  type="button"
                  aria-pressed={finalPeriodMode === "days_used"}
                  onClick={() => setFinalPeriodMode("days_used")}
                  className={chipClass(finalPeriodMode === "days_used")}
                >
                  Charge the days used
                </button>
                <button
                  type="button"
                  aria-pressed={finalPeriodMode === "agreed"}
                  onClick={() => setFinalPeriodMode("agreed")}
                  className={chipClass(finalPeriodMode === "agreed")}
                >
                  An agreed figure
                </button>
              </div>
            </div>
            {finalPeriodMode === "agreed" ? (
              <MoneyField
                label="Agreed amount"
                valueMinor={agreedAmountMinor}
                onChange={setAgreedAmountMinor}
              />
            ) : null}
            <NoteField label="Note (optional)" value={note} onChange={setNote} />

            {/* A reading on a rental with no mileage limit is refused, and the close with it (GAP-310). */}
            {leaseQuery.data?.mileageDailyLimitKm != null ? (
              <div className="flex flex-col gap-2">
                <label className="flex min-h-tap items-center gap-2">
                  <input
                    type="checkbox"
                    checked={hasClosingReading}
                    onChange={(e) => setHasClosingReading(e.target.checked)}
                  />
                  <span className="text-body text-ink-primary">Read the closing odometer now</span>
                </label>
                {hasClosingReading ? (
                  <>
                    <Field label="Closing odometer (km)" htmlFor="closing-odometer">
                      <Input
                        id="closing-odometer"
                        type="number"
                        inputMode="numeric"
                        min={0}
                        value={closingOdometerKm}
                        onChange={(e) => setClosingOdometerKm(e.target.value)}
                      />
                    </Field>
                    <div className="flex flex-wrap gap-2">
                      {(Object.keys(ODOMETER_SOURCE_LABEL) as OdometerSource[]).map((source) => (
                        <button
                          key={source}
                          type="button"
                          aria-pressed={odometerSource === source}
                          onClick={() => setOdometerSource(source)}
                          className={chipClass(odometerSource === source)}
                        >
                          {ODOMETER_SOURCE_LABEL[source]}
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}
            {closeMutation.isError ? <StepError message={closeMutation.error.message} /> : null}
          </div>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-4">
            {closed !== null ? (
              <Card className="flex items-center justify-between gap-4">
                <p className="text-body text-ink-primary">This final period</p>
                <Money value={parse(closed.finalPeriod.amountMinor)} />
              </Card>
            ) : null}
            {closed !== null && closedCopy(closed).length > 0 ? (
              <div role="status" className="flex flex-col gap-2 text-body text-ink-secondary">
                {closedCopy(closed).map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
            ) : null}
            {summaryQuery.data !== undefined ? (
              <>
                <StatTile
                  label="Total unpaid"
                  value={<Money value={parse(summaryQuery.data.totalUnpaidMinor)} />}
                />
                {summaryQuery.data.unpaidObligations.length > 0 ? (
                  <Section
                    title="Unpaid dues"
                    count={summaryQuery.data.unpaidObligations.length}
                    items={summaryQuery.data.unpaidObligations.map((row) => (
                      <Card key={row.id} className="flex items-center justify-between gap-4">
                        <div>
                          <p className="text-body text-ink-primary">
                            {DUE_KIND_LABEL[row.kind] ?? row.kind}
                          </p>
                          <p className="text-caption text-ink-muted">
                            {formatShortDate(row.dueOn)}
                          </p>
                        </div>
                        {/* GAP-140 (19 Aug 2026 live QA pass, F-3): this must net
                            settled, waived and written off like `totalUnpaidMinor` above already
                            does — the raw `amountMinor` overstates any
                            partially-paid due on the one screen that gates a
                            deposit release (INV-18). */}
                        <Money value={stillOwedOnWire(row)} />
                      </Card>
                    ))}
                  />
                ) : null}
                {summaryQuery.data.openIncidents.length > 0 ? (
                  <Section
                    title="Open incidents"
                    count={summaryQuery.data.openIncidents.length}
                    items={summaryQuery.data.openIncidents.map((incident) => (
                      <Card key={incident.id} className="flex items-center justify-between gap-4">
                        <p className="text-body text-ink-primary">
                          {formatShortDate(incident.occurredOn)}
                        </p>
                        <Badge variant={INCIDENT_STATUS_BADGE_VARIANT[incident.status]}>
                          {INCIDENT_STATUS_LABEL[incident.status] ?? incident.status}
                        </Badge>
                      </Card>
                    ))}
                  />
                ) : null}
              </>
            ) : summaryState.kind === "error" ? (
              <QueryStateFailure
                error={summaryState.error}
                retry={summaryState.retry}
                of="the closure summary"
              />
            ) : (
              <p className="text-body-sm text-ink-muted">Loading…</p>
            )}
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-2">
              <Label>At handover</Label>
              {/* F-2.6 Accept: a missing handover set means there is nothing
                  to compare against — the return set is still taken and
                  recorded. The empty text says exactly that, never "couldn't
                  load" (W-56). */}
              <ConditionPhotos
                leaseId={leaseId}
                kind="condition_handover"
                emptyText="No handover photos were taken, so there is nothing to compare against. You can still take the return set below."
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>At return</Label>
              <p className="text-body-sm text-ink-secondary">
                Take the same views you took at handover — exterior faces, interior, existing marks.
                Optional, and the lease still closes without them.
              </p>
              <PhotoCapture
                slots={CONDITION_PHOTO_SLOTS}
                onCapture={returnPhotos.onCapture}
                uploadStatus={returnPhotos.uploadStatus}
                onRetryUpload={returnPhotos.onRetryUpload}
              />
            </div>
          </div>
        ) : null}

        {step === 3 ? (
          <div className="flex flex-col gap-4">
            {depositState.kind === "error" ? (
              <QueryStateFailure
                error={depositState.error}
                retry={depositState.retry}
                of="this lease's deposit"
              />
            ) : depositQuery.data === undefined ? (
              <p className="text-body-sm text-ink-muted">Loading…</p>
            ) : !hasDeposit ? (
              <p className="text-body text-ink-secondary">No deposit was taken on this lease.</p>
            ) : !depositToSettle ? (
              <p className="text-body text-ink-secondary">{depositStandingCopy(deposit)}</p>
            ) : (
              <>
                <Card className="flex items-center justify-between gap-4">
                  <p className="text-body text-ink-primary">Currently held</p>
                  <Money value={parse(deposit.heldMinor)} />
                </Card>
                {/* W-30/GAP-241: the condition sets as evidence at the exact
                    moment the keep-or-return decision is made. The handover
                    set is what "that scratch was already there" is answered
                    with; the return set is what it is answered against. */}
                <div className="flex flex-col gap-2">
                  <Label>Condition at handover</Label>
                  <ConditionPhotos
                    leaseId={leaseId}
                    kind="condition_handover"
                    emptyText="No handover photos were taken."
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Condition at return</Label>
                  <ConditionPhotos
                    leaseId={leaseId}
                    kind="condition_return"
                    emptyText="No return photos were taken."
                  />
                </div>
                {partRetained ? (
                  <p role="status" className="text-body text-ink-secondary">
                    Part retained. Choose what happens to the rest: refund it, retain more, or put
                    it on hold.
                  </p>
                ) : null}
                <div className="flex flex-col gap-2">
                  <Label>Action</Label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      aria-pressed={depositAction === "refund"}
                      onClick={() => setDepositAction("refund")}
                      className={cn(chipClass(depositAction === "refund"), "flex-1")}
                    >
                      Refund
                    </button>
                    <button
                      type="button"
                      aria-pressed={depositAction === "retain"}
                      onClick={() => setDepositAction("retain")}
                      className={cn(chipClass(depositAction === "retain"), "flex-1")}
                    >
                      Retain
                    </button>
                    <button
                      type="button"
                      aria-pressed={depositAction === "hold"}
                      onClick={() => setDepositAction("hold")}
                      className={cn(chipClass(depositAction === "hold"), "flex-1")}
                    >
                      Hold
                    </button>
                  </div>
                </div>
                {depositAction === "retain" ? (
                  <div className="flex flex-col gap-1">
                    <MoneyField
                      label="Amount to retain"
                      valueMinor={retainAmountMinor}
                      onChange={setRetainAmountMinor}
                    />
                    <p className="text-body-sm text-ink-muted">
                      Whatever you don&apos;t retain is still the customer&apos;s — refund it or put
                      it on hold next.
                    </p>
                  </div>
                ) : null}
                <DateField
                  label="Date"
                  value={depositOccurredOn}
                  today={today}
                  onChange={setDepositOccurredOn}
                />
                <NoteField
                  label="Reason (optional)"
                  value={depositReason}
                  onChange={setDepositReason}
                />
                {settleDepositMutation.isError ? (
                  <StepError message={settleDepositMutation.error.message} />
                ) : null}
              </>
            )}
          </div>
        ) : null}

        {step === 4 ? (
          <div className="flex flex-col gap-4">
            <p className="text-body text-ink-secondary">
              This marks the vehicle available again and closes the lease for good.
            </p>
            {closeOutMutation.isError ? (
              <StepError message={closeOutMutation.error.message} />
            ) : null}
          </div>
        ) : null}
      </div>
    </Screen>
  );
}
