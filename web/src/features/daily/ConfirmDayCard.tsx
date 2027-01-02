import type {
  confirmDayRequestSchema,
  DailyLeaseResponse,
  DayRecordResponse,
  LostReason,
} from "@fleetsettle/shared/schemas";
import type { BusinessDate, Minor } from "@fleetsettle/shared";
import { parse, toWire } from "@fleetsettle/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { z } from "zod";
import { DayCard } from "../../components/DayCard.js";
import { Money } from "../../components/Money.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { SyncChip } from "../../components/SyncChip.js";
import { Card } from "../../design/primitives/Card.js";
import { ReasonPicker, type ReasonOption } from "../../components/ReasonPicker.js";
import { ApiError } from "../../lib/api.js";
import { useApi } from "../../lib/ApiContext.js";
import { dayStateLabel } from "../../lib/dayStateLabel.js";
import { LOST_REASON_OPTIONS } from "../../lib/lostReasonLabel.js";
import { useKeptMutation } from "../../lib/useKeptMutation.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { writeErrorMessage } from "../../lib/writeErrorMessage.js";
import { SomethingElseSheet } from "./SomethingElseSheet.js";

export interface ConfirmDayCardProps {
  dailyLeaseId: string;
  /** e.g. "Bus" — resolved by the caller, the same way `DayCard` itself takes it (§6.2). */
  vehicleLabel: string;
  driverLabel: string;
  dateLabel: string;
  today: BusinessDate;
  /** Threaded straight to `DayCard`/the settled summary's own `Card` — see `DayCard`'s doc comment (§3.2's 2–3-vehicle case). */
  elevated?: boolean;
  /**
   * M-50: Home keeps an earlier day's card in place once it is tapped, since
   * the server's list drops the day as soon as it is recorded, and one of
   * today's if it is unanswered at midnight. What `onSending` returns stays
   * with the write, for a Home that is opened again before the answer.
   */
  onSending?: (height: number) => unknown;
  onFailed?: (error: Error) => void;
  onRecorded?: (record: DayRecordResponse) => Promise<void>;
  /**
   * GAP-398: the day as the caller last had it, for a card opened later than
   * the list it is on, perhaps with no connection since. It is read again all
   * the same. `at` is when the caller's was read.
   */
  known?: { record: DayRecordResponse; at: number };
  /** Why an earlier tap was not saved, when the card it was made on has gone. */
  problem?: string | null;
  /** Draw a blank card while this day is being read. The caller gives it the height of the one before it. */
  keepsPlace?: boolean;
}

/** The wire shape `confirmDayRequestSchema` actually validates on arrival — money and dates as strings, the schema's `z.input` side rather than its `z.output` (domain types) side. */
type ConfirmDayWireRequest = z.input<typeof confirmDayRequestSchema>;

/**
 * F-4.2/F-4.4, assembled: `DayCard` wired to `POST /api/day-record/confirm`,
 * `SomethingElseSheet` for the earned/received split, `ReasonPicker` for
 * "Didn't run". Every action already carries the values the backend would
 * derive the same state from, so the settled summary renders immediately on
 * tap — optimistic — with `SyncChip` covering the gap until the response
 * actually lands and replaces it (CLAUDE.md → Writes: one tap, one
 * transaction; a second tap has nothing left to do).
 */
export function ConfirmDayCard({
  dailyLeaseId,
  vehicleLabel,
  driverLabel,
  dateLabel,
  today,
  elevated = true,
  onSending,
  onFailed,
  onRecorded,
  known,
  problem = null,
  keepsPlace = false,
}: ConfirmDayCardProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [somethingElseOpen, setSomethingElseOpen] = useState(false);
  const [reasonOpen, setReasonOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const dayQueryKey = ["day-record", dailyLeaseId, today];

  const dayQuery = useQuery({
    queryKey: dayQueryKey,
    queryFn: async () => {
      try {
        return await api.get<DayRecordResponse>(`/api/day-record/${dailyLeaseId}/${today}`);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
    ...(known !== undefined ? { initialData: known.record, initialDataUpdatedAt: known.at } : {}),
  });

  // The lease's amount is for a day with no card of its own. One already known has its own.
  const needsLease = known === undefined;
  const leaseQuery = useQuery({
    queryKey: ["daily-lease", dailyLeaseId],
    queryFn: () => api.get<DailyLeaseResponse>(`/api/daily-lease/${dailyLeaseId}`),
    enabled: needsLease,
  });

  const confirmMutation = useKeptMutation({
    mutationKey: ["confirm-day", dailyLeaseId, today],
    mutationFn: (body: ConfirmDayWireRequest) =>
      api.post<DayRecordResponse>("/api/day-record/confirm", body),
    onMutate: () => {
      const height = cardRef.current?.getBoundingClientRect().height ?? 0;
      return { height, held: onSending?.(height) };
    },
    onError: (error) => {
      onFailed?.(error);
    },
    onSuccess: async (data) => {
      // A read already on its way may predate this write; it must not land on top of it.
      await queryClient.cancelQueries({ queryKey: dayQueryKey });
      queryClient.setQueryData(dayQueryKey, data);
      await onRecorded?.(data);
    },
  });

  // M-50: how tall the card was when it was tapped. Its settled form is
  // shorter by itself, and closing up would bring the next card's "Paid in
  // full" under the finger. Undefined when the day was recorded before this visit.
  const tappedHeight = confirmMutation.context?.height;

  // GAP-101: this is the flow UI §7.1 optimises for — a failed read must
  // not silently `return null` the same way pending does, or a day that
  // needs confirming vanishes from Home indistinguishably from "nothing
  // scheduled here."
  const dayState = useQueryState(dayQuery);
  const leaseState = useQueryState(leaseQuery);
  // A day recorded from this card stays as the server answered it even if a
  // later re-read fails: that answer is still the last thing known.
  const recordedHere =
    confirmMutation.isSuccess && dayQuery.data != null && dayQuery.data.state !== "open";
  const failedState = [dayState, ...(needsLease ? [leaseState] : [])].find(
    (state) => state.kind === "error",
  );
  if (failedState !== undefined && !recordedHere) {
    return (
      <Card elevated={elevated}>
        <QueryStateFailure
          error={failedState.error}
          retry={failedState.retry}
          of={`${vehicleLabel}'s day`}
        />
      </Card>
    );
  }

  const leaseAmount = needsLease
    ? leaseQuery.data?.dailyLeaseAmountMinor
    : (dayQuery.data ?? known.record).expectedMinor;
  if (dayQuery.data === undefined || leaseAmount === undefined) {
    return keepsPlace ? <Card elevated={elevated} aria-busy /> : null;
  }

  // P13's generate-day-cards pre-inserts a day_record in `open` state for
  // every scheduled day up to 90 days out — a placeholder, not a confirmed
  // fact (GAP-3). Its own expectedMinor is the authoritative figure for
  // this specific date once it exists, so prefer it over the lease's
  // current rate the same way domain/confirmDay.ts prefers the row it's
  // about to UPDATE over generating a fresh one.
  const openRecord =
    dayQuery.data !== null && dayQuery.data.state === "open" ? dayQuery.data : null;
  const expectedMinor = openRecord ? parse(openRecord.expectedMinor) : parse(leaseAmount);

  // Optimistic: while the mutation is in flight, the values it was called
  // with already determine the outcome (the same derivation domain/confirmDay.ts
  // makes server-side) — shown immediately rather than waiting on the round trip.
  const optimistic: DayRecordResponse | null =
    confirmMutation.isPending && confirmMutation.variables
      ? toOptimisticRecord(confirmMutation.variables, expectedMinor)
      : null;

  // A fetched row in `open` state is that same placeholder, not a settled
  // fact — it must not short-circuit into the settled summary below, or the
  // card renders "Confirmed / Rs 0" with no buttons for a day nobody has
  // touched (GAP-3, found live: the tap this card should offer was silently
  // discarded because this exact check used to accept any non-null row).
  const settled: DayRecordResponse | null =
    dayQuery.data !== null && dayQuery.data.state !== "open" ? dayQuery.data : optimistic;

  if (settled) {
    return (
      <Card
        elevated={elevated}
        className="flex flex-col gap-2"
        {...(tappedHeight !== undefined ? { style: { minHeight: tappedHeight } } : {})}
      >
        <div className="flex items-center justify-between">
          <p className="text-body-sm text-ink-muted">
            {vehicleLabel} · {dateLabel}
          </p>
          <SyncChip synced={!confirmMutation.isPending} />
        </div>
        <p className="text-body text-ink-secondary">{driverLabel}</p>
        <p className="text-body text-ink-secondary">{dayStateLabel(settled.state)}</p>
        {/* A day excused for a trip earned nothing here to state: "Rs 0" would read as a day's takings. */}
        {settled.state !== "paused_for_trip" ? (
          <>
            <div>
              <p className="text-label font-medium text-ink-muted">Earned</p>
              <Money value={parse(settled.earnedMinor)} className="text-hero font-semibold" />
            </div>
            <p className="text-body-sm text-ink-secondary">
              Received <Money value={parse(settled.receivedMinor)} />
            </p>
          </>
        ) : null}
      </Card>
    );
  }

  return (
    <>
      <DayCard
        vehicleLabel={vehicleLabel}
        dateLabel={dateLabel}
        expectedFromLabel={`Expected from ${driverLabel}`}
        amountMinor={expectedMinor}
        elevated={elevated}
        errorMessage={
          confirmMutation.error !== null
            ? writeErrorMessage(confirmMutation.error)
            : (problem ?? undefined)
        }
        cardRef={cardRef}
        onPaidInFull={() => {
          confirmMutation.mutate({ dailyLeaseId, businessDate: today, action: "paid_in_full" });
        }}
        onSomethingElse={() => setSomethingElseOpen(true)}
        onDidntRun={() => setReasonOpen(true)}
      />
      <SomethingElseSheet
        open={somethingElseOpen}
        onOpenChange={setSomethingElseOpen}
        expectedMinor={expectedMinor}
        expectedFrom={[dayQueryKey, ["daily-lease", dailyLeaseId]]}
        onSave={(earnedMinor, receivedMinor) => {
          setSomethingElseOpen(false);
          confirmMutation.mutate({
            dailyLeaseId,
            businessDate: today,
            action: "something_else",
            earnedMinor: toWire(earnedMinor),
            receivedMinor: toWire(receivedMinor),
          });
        }}
      />
      <ReasonPicker
        open={reasonOpen}
        onOpenChange={setReasonOpen}
        title="Didn't run"
        reasons={LOST_REASON_OPTIONS}
        onSelect={(reason: ReasonOption) => {
          confirmMutation.mutate({
            dailyLeaseId,
            businessDate: today,
            action: "did_not_run",
            lostReason: reason.key as LostReason,
          });
        }}
      />
    </>
  );
}

/** Mirrors domain/confirmDay.ts's state derivation for the optimistic render only — overwritten by the real response the moment it lands. */
function toOptimisticRecord(
  variables: ConfirmDayWireRequest,
  expectedMinor: Minor,
): DayRecordResponse {
  const expected = toWire(expectedMinor);
  if (variables.action === "did_not_run") {
    return {
      id: "",
      dailyLeaseId: variables.dailyLeaseId,
      vehicleId: "",
      driverId: "",
      businessDate: variables.businessDate,
      state: "did_not_run",
      earnedMinor: "0",
      expectedMinor: expected,
      receivedMinor: "0",
      lostReason: variables.lostReason,
      note: null,
    };
  }

  const earnedMinor = variables.action === "paid_in_full" ? expected : variables.earnedMinor;
  const receivedMinor = variables.action === "paid_in_full" ? expected : variables.receivedMinor;
  const state =
    receivedMinor === "0"
      ? "ran_unpaid"
      : BigInt(receivedMinor) < BigInt(earnedMinor)
        ? "ran_paid_short"
        : "ran_paid_full";

  return {
    id: "",
    dailyLeaseId: variables.dailyLeaseId,
    vehicleId: "",
    driverId: "",
    businessDate: variables.businessDate,
    state,
    earnedMinor,
    expectedMinor: expected,
    receivedMinor,
    lostReason: null,
    note: null,
  };
}
