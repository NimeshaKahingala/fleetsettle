import type { BusinessDate } from "@fleetsettle/shared";
import type {
  CreateLeaseDayExceptionRequest,
  LeaseDayExceptionResponse,
} from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "../../components/DateField.js";
import { Button } from "../../design/primitives/Button.js";
import { Field } from "../../design/primitives/Field.js";
import { Input } from "../../design/primitives/Input.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";

export interface SkipDailyLeaseDaySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  dailyLeaseId: string;
  today: BusinessDate;
}

/** F-1.7/GAP-20: an individually skipped date is an exception checked before any daily card is generated. */
export function SkipDailyLeaseDaySheet({
  open,
  onOpenChange,
  vehicleId,
  dailyLeaseId,
  today: todayNow,
}: SkipDailyLeaseDaySheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const [exceptionDate, setExceptionDate] = useState<BusinessDate>(today);
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (!open) return;
    setExceptionDate(today);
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
  function save(body: CreateLeaseDayExceptionRequest) {
    mutation.mutate({ path: `/api/daily-lease/${dailyLeaseId}/exception`, body });
  }

  return (
    <Sheet
      onOldFigures="typed-only"
      open={open}
      onOpenChange={onOpenChange}
      title="Skip daily lease day"
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmedReason = reason.trim();
          save({
            exceptionDate,
            ...(trimmedReason !== "" ? { reason: trimmedReason } : {}),
          });
        }}
      >
        <LastEntryNote mutation={mutation} />
        <DateField
          label="Skipped date"
          today={today}
          value={exceptionDate}
          onChange={setExceptionDate}
        />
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
        <Button type="submit" size="cta" disabled={mutation.isPending}>
          Skip daily lease day
        </Button>
      </form>
    </Sheet>
  );
}
