import { addDays, asBusinessDate, type BusinessDate } from "@fleetsettle/shared";
import type {
  CreateLeaseDayExceptionRequest,
  LeaseDayExceptionResponse,
  VehicleDailyLeaseHistoryRow,
} from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "../../design/primitives/Button.js";
import { Field } from "../../design/primitives/Field.js";
import { Input } from "../../design/primitives/Input.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { formatShortDate } from "../../lib/formatShortDate.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { DailyLeaseDateField, DailyLeaseField } from "./DailyLeaseField.js";
import {
  READY,
  useDailyLeaseEntry,
  type DateProblem,
  type Reading,
  type SavableDays,
} from "./dailyLeaseChoice.js";

export interface SkipDailyLeaseDaySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  /** Every daily lease of the vehicle; the sheet names the one it changes, or asks (GAP-323). */
  dailyLeases: VehicleDailyLeaseHistoryRow[];
  /** The days already skipped on any of them. */
  skips?: LeaseDayExceptionResponse[];
  reading?: Reading;
  today: BusinessDate;
}

interface DailyLeasesAndSkips {
  dailyLeases: VehicleDailyLeaseHistoryRow[];
  skips: LeaseDayExceptionResponse[];
}

/** The server refuses a day after the last one, but saves one before the first, and it skips nothing. */
function daysOf(row: VehicleDailyLeaseHistoryRow, { skips }: DailyLeasesAndSkips): SavableDays {
  const taken = skips
    .filter(({ dailyLeaseId }) => dailyLeaseId === row.id)
    .map(({ exceptionDate }) => exceptionDate);
  const first = asBusinessDate(row.effectiveFrom);
  let offered = first;
  while (taken.includes(offered)) offered = addDays(offered, 1);
  return {
    first,
    last: row.effectiveTo !== null ? asBusinessDate(row.effectiveTo) : null,
    taken,
    offered: row.effectiveTo !== null && offered > row.effectiveTo ? null : offered,
  };
}

function says(problem: DateProblem, row: VehicleDailyLeaseHistoryRow): string | undefined {
  if (problem === "none") return "Every day of this daily lease is already skipped.";
  if (problem === "taken") return "This day is already skipped. Choose another.";
  return problem === "early"
    ? `This daily lease starts on ${formatShortDate(row.effectiveFrom)}. Choose that day or a later one.`
    : undefined;
}

/** F-1.7/GAP-20: an individually skipped date is an exception checked before any daily card is generated. */
export function SkipDailyLeaseDaySheet({
  open,
  onOpenChange,
  vehicleId,
  dailyLeases,
  skips = [],
  reading = READY,
  today: todayNow,
}: SkipDailyLeaseDaySheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const entry = useDailyLeaseEntry(open, today, { dailyLeases, skips }, reading, daysOf);
  const { dailyLease } = entry;
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!open) return;
    setReason("");
  }, [open, today]);

  const mutation = useEntryMutation(open, {
    entry: "skip-daily-lease-day",
    mutationFn: ({ path, body }: HeldRequest) => api.post<LeaseDayExceptionResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["vehicle", vehicleId, "calendar"] });
      void queryClient.invalidateQueries({ queryKey: ["vehicle", vehicleId, "daily-lease"] });
      void queryClient.invalidateQueries({ queryKey: ["daily-lease"] });
      if (onScreen) onOpenChange(false);
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save(dailyLeaseId: string, body: CreateLeaseDayExceptionRequest) {
    mutation.mutate({ path: `/api/daily-lease/${dailyLeaseId}/exception`, body });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Skip daily lease day">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (dailyLease === undefined || !entry.ready) return;
          const trimmedReason = reason.trim();
          save(dailyLease.id, {
            exceptionDate: entry.date,
            ...(trimmedReason !== "" ? { reason: trimmedReason } : {}),
          });
        }}
      >
        <LastEntryNote mutation={mutation} />
        <DailyLeaseField entry={entry} vehicleId={vehicleId} />
        {entry.nothing ? null : (
          <>
            <DailyLeaseDateField label="Skipped date" entry={entry} says={says} />
            <Field label="Reason" htmlFor="leaseDayExceptionReason" optional>
              <Input
                id="leaseDayExceptionReason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
          </>
        )}
        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button type="submit" size="cta" disabled={!entry.ready || mutation.isPending}>
          Skip daily lease day
        </Button>
      </form>
    </Sheet>
  );
}
