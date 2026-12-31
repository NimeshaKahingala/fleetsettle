import { asBusinessDate, type BusinessDate } from "@fleetsettle/shared";
import type {
  CreateLeaseDayExceptionRequest,
  LeaseDayExceptionResponse,
  VehicleDailyLeaseHistoryRow,
} from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "../../components/DateField.js";
import { Button } from "../../design/primitives/Button.js";
import { Field } from "../../design/primitives/Field.js";
import { Input } from "../../design/primitives/Input.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { formatShortDate } from "../../lib/formatShortDate.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { DailyLeaseField } from "./DailyLeaseField.js";
import { useDailyLeaseChoice } from "./dailyLeaseChoice.js";

export interface SkipDailyLeaseDaySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  /** Every daily lease of the vehicle; the sheet names the one it changes, or asks (GAP-323). */
  dailyLeases: VehicleDailyLeaseHistoryRow[];
  today: BusinessDate;
}

/** F-1.7/GAP-20: an individually skipped date is an exception checked before any daily card is generated. */
export function SkipDailyLeaseDaySheet({
  open,
  onOpenChange,
  vehicleId,
  dailyLeases,
  today: todayNow,
}: SkipDailyLeaseDaySheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const choice = useDailyLeaseChoice(open, dailyLeases, today);
  const { dailyLease } = choice;
  // Null until the person sets it, so it follows the daily lease chosen.
  const [pickedDate, setExceptionDate] = useState<BusinessDate | null>(null);
  const exceptionDate =
    pickedDate ??
    (dailyLease !== undefined && dailyLease.effectiveFrom > today
      ? asBusinessDate(dailyLease.effectiveFrom)
      : today);
  // The server refuses a day after the last one, but saves this, and it skips nothing.
  const beforeFirstDay = dailyLease !== undefined && exceptionDate < dailyLease.effectiveFrom;
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!open) return;
    setExceptionDate(null);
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
          if (dailyLease === undefined || beforeFirstDay) return;
          const trimmedReason = reason.trim();
          save(dailyLease.id, {
            exceptionDate,
            ...(trimmedReason !== "" ? { reason: trimmedReason } : {}),
          });
        }}
      >
        <LastEntryNote mutation={mutation} />
        <DailyLeaseField choice={choice} />
        <DateField
          label="Skipped date"
          today={today}
          value={exceptionDate}
          onChange={setExceptionDate}
        />
        {beforeFirstDay ? (
          <p className="text-body-sm text-critical-ink">
            This daily lease starts on {formatShortDate(dailyLease.effectiveFrom)}. Choose that day
            or a later one.
          </p>
        ) : null}
        <Field label="Reason" htmlFor="leaseDayExceptionReason" optional>
          <Input
            id="leaseDayExceptionReason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>

        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button
          type="submit"
          size="cta"
          disabled={dailyLease === undefined || beforeFirstDay || mutation.isPending}
        >
          Skip daily lease day
        </Button>
      </form>
    </Sheet>
  );
}
