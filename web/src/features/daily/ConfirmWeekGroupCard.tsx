import { add, parse, ZERO } from "@fleetsettle/shared";
import type { ConfirmDaysBulkResponse, UnconfirmedDayRecordRow } from "@fleetsettle/shared/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Money } from "../../components/Money.js";
import { SyncChip } from "../../components/SyncChip.js";
import { Button } from "../../design/primitives/Button.js";
import { Card } from "../../design/primitives/Card.js";
import { useApi } from "../../lib/ApiContext.js";

export interface ConfirmWeekGroupCardProps {
  dailyLeaseId: string;
  vehicleLabel: string;
  driverLabel: string;
  /** Oldest first — the same order `listUnconfirmedDayRecordsForBusiness` already returns. */
  days: UnconfirmedDayRecordRow[];
  /** M-50: Home keeps this card's place, at this height in CSS px, from the tap on. */
  onSending?: (height: number) => void;
  onFailed?: () => void;
  onRecorded?: (recorded: ConfirmDaysBulkResponse) => Promise<void>;
}

function formatShortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * F-4.6/UC-38/GAP-2: "the stack shows every open day, oldest first …
 * Confirm all — one action." Offered instead of `ConfirmDayCard` whenever
 * one lease has two or more days waiting — a single day is already a
 * one-tap `paid_in_full` away via its own card, so a bulk action would only
 * duplicate it. The list of cards a single day would have shown *is* the
 * preview §6.5's discipline asks for (the same days are visible above/below
 * this card in "Earlier days"), so this card only adds the total and the
 * one action, not a second list.
 */
export function ConfirmWeekGroupCard({
  dailyLeaseId,
  vehicleLabel,
  driverLabel,
  days,
  onSending,
  onFailed,
  onRecorded,
}: ConfirmWeekGroupCardProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [tappedHeight, setTappedHeight] = useState(0);

  const mutation = useMutation({
    mutationFn: () =>
      api.post<ConfirmDaysBulkResponse>(`/api/day-record/${dailyLeaseId}/confirm-week`, {}),
    onMutate: () => {
      const height = cardRef.current?.getBoundingClientRect().height ?? 0;
      setTappedHeight(height);
      onSending?.(height);
    },
    onError: () => {
      onFailed?.();
    },
    onSuccess: async (recorded) => {
      await onRecorded?.(recorded);
      void queryClient.invalidateQueries({ queryKey: ["day-record", "unconfirmed"] });
    },
  });

  const totalExpected = days.reduce((sum, d) => add(sum, parse(d.expectedMinor)), ZERO);
  const oldest = days[0];

  return (
    <Card
      ref={cardRef}
      className="flex flex-col gap-3"
      {...(mutation.isPending ? { style: { minHeight: tappedHeight } } : {})}
    >
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-body text-ink-primary">
            {vehicleLabel} · {driverLabel}
          </p>
          {oldest !== undefined ? (
            <p className="text-body-sm text-ink-muted">
              {days.length} days waiting, oldest {formatShortDate(oldest.businessDate)}
            </p>
          ) : null}
        </div>
        <Money value={totalExpected} className="text-title" />
      </div>
      {mutation.isPending ? (
        // M-12: sent, or queued while offline, and not recorded until the server answers.
        <div className="flex min-h-tap items-center">
          <SyncChip synced={false} />
        </div>
      ) : (
        <Button size="default" onClick={() => mutation.mutate()}>
          Confirm all {days.length} at expected amount
        </Button>
      )}
      {mutation.isError ? (
        <p role="alert" className="text-body-sm text-critical-ink">
          {mutation.error.message}
        </p>
      ) : null}
    </Card>
  );
}
