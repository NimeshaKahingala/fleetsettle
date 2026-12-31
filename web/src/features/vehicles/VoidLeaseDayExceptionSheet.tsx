import type { LeaseDayExceptionResponse, VoidedResponse } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "../../design/primitives/Button.js";
import { NoteField } from "../../design/primitives/NoteField.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";

export interface VoidLeaseDayExceptionSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  dailyLeaseId: string | null;
  exception: LeaseDayExceptionResponse | null;
}

/** GAP-147/GAP-20: un-skip one daily-lease exception through the existing void endpoint. */
export function VoidLeaseDayExceptionSheet({
  open,
  onOpenChange,
  vehicleId,
  dailyLeaseId,
  exception,
}: VoidLeaseDayExceptionSheetProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const mutation = useEntryMutation(open, {
    entry: "undo-skipped-day",
    mutationFn: ({ path, body }: HeldRequest) => api.post<VoidedResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["vehicle", vehicleId, "calendar"] });
      void queryClient.invalidateQueries({ queryKey: ["vehicle", vehicleId, "daily-lease"] });
      void queryClient.invalidateQueries({ queryKey: ["daily-lease", dailyLeaseId, "exception"] });
      void queryClient.invalidateQueries({ queryKey: ["daily-lease"] });
      if (onScreen) onOpenChange(false);
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save() {
    if (dailyLeaseId === null || exception === null) return;
    mutation.mutate({
      path: `/api/daily-lease/${dailyLeaseId}/exception/${exception.id}/void`,
      body: { reason: reason.trim() },
    });
  }

  return (
    <Sheet
      onOldFigures="typed-only"
      open={open}
      onOpenChange={onOpenChange}
      title="Undo skipped day"
    >
      <div className="flex flex-col gap-4">
        <LastEntryNote mutation={mutation} />
        <p className="text-body-sm text-ink-secondary">
          This reopens the date for the daily lease while keeping the original skip in history.
        </p>
        <NoteField label="Reason" value={reason} onChange={setReason} />
        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button
          size="cta"
          variant="destructive"
          disabled={reason.trim() === "" || mutation.isPending || dailyLeaseId === null}
          onClick={save}
        >
          Undo skip
        </Button>
      </div>
    </Sheet>
  );
}
