import { addDays, asBusinessDate, type BusinessDate } from "@fleetsettle/shared";
import type {
  DailyLeaseResponse,
  EndDailyLeaseRequest,
  VehicleDailyLeaseHistoryRow,
} from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "../../design/primitives/Button.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { formatShortDate } from "../../lib/formatShortDate.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { DailyLeaseDateField, DailyLeaseField } from "./DailyLeaseField.js";
import {
  canBeEnded,
  READY,
  useDailyLeaseEntry,
  type DateProblem,
  type Reading,
  type SavableDays,
} from "./dailyLeaseChoice.js";

export interface EndDailyLeaseSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  /** Every daily lease of the vehicle; the sheet names the one it ends, or asks (GAP-323). */
  dailyLeases: VehicleDailyLeaseHistoryRow[];
  reading?: Reading;
  today: BusinessDate;
  onEnded?: () => void;
}

/** GAP-264: from its first day, and only ever sooner than a last day already agreed. */
const daysOf = (row: VehicleDailyLeaseHistoryRow): SavableDays => ({
  first: asBusinessDate(row.effectiveFrom),
  last: row.effectiveTo !== null ? addDays(asBusinessDate(row.effectiveTo), -1) : null,
});

function says(problem: DateProblem, row: VehicleDailyLeaseHistoryRow): string {
  const start = formatShortDate(row.effectiveFrom);
  if (problem === "none") return `This daily lease lasts one day, ${start}. It cannot end sooner.`;
  if (problem === "early") {
    return `This daily lease starts on ${start}. Choose that day or a later one.`;
  }
  return `This daily lease's last day is already ${formatShortDate(row.effectiveTo ?? "")}. Choose an earlier day.`;
}

/**
 * F-4.8/UC-101/GAP-25: "nothing replaces it" — distinct from F-4.7's
 * change-driver flow, which is its own sheet with a new driver in the same
 * request. INV-37: this never refuses on an open driver balance, so the
 * form carries no balance check of its own to mirror.
 */
export function EndDailyLeaseSheet({
  open,
  onOpenChange,
  vehicleId,
  dailyLeases,
  reading = READY,
  today: todayNow,
  onEnded,
}: EndDailyLeaseSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const entry = useDailyLeaseEntry(open, today, { dailyLeases }, reading, daysOf, {
    offers: canBeEnded,
    // ⚑ Ending is not undone, and one agreed ahead may not be the one meant.
    askForDate: true,
  });
  const { dailyLease } = entry;

  const mutation = useEntryMutation(open, {
    entry: "end-daily-lease",
    mutationFn: ({ path, body }: HeldRequest) => api.post<DailyLeaseResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["vehicle", vehicleId, "daily-lease"] });
      void queryClient.invalidateQueries({ queryKey: ["daily-lease"] });
      if (onScreen) {
        onOpenChange(false);
        onEnded?.();
      }
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save(dailyLeaseId: string, body: EndDailyLeaseRequest) {
    mutation.mutate({ path: `/api/daily-lease/${dailyLeaseId}/end`, body });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="End daily lease">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (dailyLease !== undefined && entry.ready) {
            save(dailyLease.id, { effectiveTo: entry.date });
          }
        }}
      >
        <LastEntryNote mutation={mutation} />
        <DailyLeaseField entry={entry} vehicleId={vehicleId} />
        {entry.nothing ? null : (
          <>
            <p className="text-body-sm text-ink-secondary">
              Past days and whatever the driver owes or is owed stay exactly as they are, on his own
              page.
            </p>
            <DailyLeaseDateField
              label="Last day"
              entry={entry}
              says={says}
              note={
                entry.notBegun && dailyLease !== undefined
                  ? `It has not begun. The earliest it can end is its first day, ${formatShortDate(dailyLease.effectiveFrom)}, and that day stays part of it.`
                  : undefined
              }
            />
          </>
        )}
        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button type="submit" size="cta" disabled={!entry.ready || mutation.isPending}>
          End daily lease
        </Button>
      </form>
    </Sheet>
  );
}
