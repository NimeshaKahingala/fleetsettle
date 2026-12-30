import { add, parse, ZERO } from "@fleetsettle/shared";
import type { ConfirmDaysBulkResponse, UnconfirmedDayRecordRow } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { Money } from "../../components/Money.js";
import { SyncChip } from "../../components/SyncChip.js";
import { Button } from "../../design/primitives/Button.js";
import { Card } from "../../design/primitives/Card.js";
import { useApi } from "../../lib/ApiContext.js";
import { useKeptMutation } from "../../lib/useKeptMutation.js";
import { writeErrorMessage } from "../../lib/writeErrorMessage.js";

export interface ConfirmWeekGroupCardProps {
  dailyLeaseId: string;
  vehicleLabel: string;
  driverLabel: string;
  /** Oldest first — the same order `listUnconfirmedDayRecordsForBusiness` already returns. */
  days: UnconfirmedDayRecordRow[];
  /**
   * A day of this lease whose own card is not yet saved. Until it is, there is
   * no button here (M-50).
   */
  waitsFor?: string | null;
  /**
   * M-50: Home keeps this card's place, at this height in CSS px, from the tap
   * on. What this returns stays with the write, for a Home that is opened
   * again before the answer.
   */
  onSending?: (height: number) => unknown;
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
  waitsFor = null,
  onSending,
  onFailed,
  onRecorded,
}: ConfirmWeekGroupCardProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const cardRef = useRef<HTMLDivElement | null>(null);

  const mutation = useKeptMutation({
    mutationKey: ["confirm-days", dailyLeaseId],
    // GAP-262: the days are what was tapped, so they travel with the write and
    // are never read from `days` here. A write queued while offline runs this
    // function as last rendered, by when the list can hold a day nobody saw.
    mutationFn: (dates: string[]) =>
      api.post<ConfirmDaysBulkResponse>(`/api/day-record/${dailyLeaseId}/confirm-week`, { dates }),
    onMutate: () => {
      const height = cardRef.current?.getBoundingClientRect().height ?? 0;
      return { height, held: onSending?.(height) };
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
  const label = `Confirm all ${days.length.toString()} at expected amount`;

  return (
    <Card
      ref={cardRef}
      className="flex flex-col gap-3"
      {...(mutation.isPending ? { style: { minHeight: mutation.context?.height } } : {})}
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
      {mutation.isPending || mutation.isSuccess ? (
        // M-12: sent, or queued while offline, and not recorded until the server answers.
        <div className="flex min-h-tap items-center">
          <SyncChip synced={mutation.isSuccess} />
        </div>
      ) : waitsFor !== null ? (
        // Over an unseen copy of the button's words, which can take two lines:
        // the card must be no shorter without the button.
        <div className="grid min-h-tap items-center">
          <span
            className="invisible col-start-1 row-start-1 px-4 text-body font-medium"
            aria-hidden
          >
            {label}
          </span>
          <p className="col-start-1 row-start-1 text-body-sm text-ink-secondary">
            {formatShortDate(waitsFor)} has to be saved first
          </p>
        </div>
      ) : (
        <Button size="default" onClick={() => mutation.mutate(days.map((day) => day.businessDate))}>
          {label}
        </Button>
      )}
      {mutation.error !== null ? (
        <p role="alert" className="text-body-sm text-critical-ink">
          {writeErrorMessage(mutation.error)}
        </p>
      ) : null}
    </Card>
  );
}
