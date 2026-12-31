import type { IncidentRecoveryResponse, VoidedResponse } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "../../design/primitives/Button.js";
import { NoteField } from "../../design/primitives/NoteField.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";

export interface VoidIncidentRecoverySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  incidentId: string;
  vehicleId: string;
  recovery: IncidentRecoveryResponse | null;
}

/** GAP-147/W-50: void an unreceived customer contribution while keeping the row visible in incident history. */
export function VoidIncidentRecoverySheet({
  open,
  onOpenChange,
  incidentId,
  vehicleId,
  recovery,
}: VoidIncidentRecoverySheetProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const mutation = useEntryMutation(open, {
    entry: "void-incident-recovery",
    mutationFn: ({ path, body }: HeldRequest) => api.post<VoidedResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["incident", incidentId] });
      void queryClient.invalidateQueries({ queryKey: ["vehicle", vehicleId, "incident"] });
      void queryClient.invalidateQueries({ queryKey: ["home"] });
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
      if (onScreen) onOpenChange(false);
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save() {
    if (recovery === null) return;
    mutation.mutate({
      path: `/api/incident/${incidentId}/recovery/${recovery.id}/void`,
      body: {
        reason: reason.trim(),
      },
    });
  }

  return (
    <Sheet
      onOldFigures="typed-only"
      open={open}
      onOpenChange={onOpenChange}
      title="Void contribution"
    >
      <div className="flex flex-col gap-4">
        <LastEntryNote mutation={mutation} />
        <p className="text-body-sm text-ink-secondary">
          This removes an unreceived contribution from the incident bottom line and keeps the
          correction visible in history.
        </p>
        <NoteField label="Reason" value={reason} onChange={setReason} />
        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button
          size="cta"
          variant="destructive"
          disabled={reason.trim() === "" || mutation.isPending || recovery === null}
          onClick={save}
        >
          Void contribution
        </Button>
      </div>
    </Sheet>
  );
}
