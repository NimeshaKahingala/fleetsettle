import type {
  DriverViewDepositMovement,
  VoidedDepositMovementResponse,
} from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "../../design/primitives/Button.js";
import { NoteField } from "../../design/primitives/NoteField.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";

export interface VoidDepositMovementSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Whose deposit — the driver's, or (GAP-231) a customer's handover deposit. Decides which reads refresh and the words. */
  party: { type: "driver" | "customer"; id: string };
  depositId: string | null;
  movement: DriverViewDepositMovement | null;
}

/** GAP-146/W-61: void a specific deposit movement once the driver view exposes its movement id. GAP-231: a customer's too, from the customer screen. */
export function VoidDepositMovementSheet({
  open,
  onOpenChange,
  party,
  depositId,
  movement,
}: VoidDepositMovementSheetProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const mutation = useEntryMutation(open, {
    entry: "void-deposit-movement",
    mutationFn: ({ path, body }: HeldRequest) =>
      api.post<VoidedDepositMovementResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      if (party.type === "driver") {
        void queryClient.invalidateQueries({ queryKey: ["driver", party.id, "view"] });
        void queryClient.invalidateQueries({ queryKey: ["driver", party.id, "balances"] });
      } else {
        void queryClient.invalidateQueries({ queryKey: ["customer", party.id, "deposit"] });
        // Voiding an `applied` movement reopens the due it settled.
        void queryClient.invalidateQueries({ queryKey: ["customer", party.id, "obligation"] });
      }
      void queryClient.invalidateQueries({ queryKey: ["home"] });
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
      if (onScreen) onOpenChange(false);
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save() {
    if (depositId === null || movement === null) return;
    mutation.mutate({
      path: `/api/deposit/${depositId}/movement/${movement.id}/void`,
      body: { reason: reason.trim() },
    });
  }

  return (
    <Sheet
      onOldFigures="typed-only"
      open={open}
      onOpenChange={onOpenChange}
      title="Void deposit movement"
    >
      <div className="flex flex-col gap-4">
        <LastEntryNote mutation={mutation} />
        <p className="text-body-sm text-ink-secondary">
          This corrects one deposit movement while keeping the original row in the{" "}
          {party.type === "driver" ? "driver's" : "customer's"} history.
        </p>
        <NoteField label="Reason" value={reason} onChange={setReason} />
        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button
          size="cta"
          variant="destructive"
          disabled={reason.trim() === "" || mutation.isPending || depositId === null}
          onClick={save}
        >
          Void movement
        </Button>
      </div>
    </Sheet>
  );
}
