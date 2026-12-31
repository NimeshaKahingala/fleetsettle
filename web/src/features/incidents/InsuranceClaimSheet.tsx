import { toWire, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { InsuranceClaimResponse } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "../../components/DateField.js";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";

export interface InsuranceClaimSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  incidentId: string;
  today: BusinessDate;
  onSubmitted: () => void;
}

/**
 * F-3.4 step 5/W-11: "hidden unless enabled — major damage only." No
 * business setting for that toggle exists anywhere in the schema yet (a
 * real gap, found while building this screen, not guessed at here) — this
 * action is always offered, the same way it always was before this pass,
 * rather than inventing a settings field this increment doesn't own.
 */
export function InsuranceClaimSheet({
  open,
  onOpenChange,
  incidentId,
  today: todayNow,
  onSubmitted,
}: InsuranceClaimSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const [claimedAmountMinor, setClaimedAmountMinor] = useState<Minor | null>(null);
  const [excessBorneMinor, setExcessBorneMinor] = useState<Minor | null>(null);
  const [claimedOn, setClaimedOn] = useState<BusinessDate>(today);

  useEffect(() => {
    if (open) {
      setClaimedAmountMinor(null);
      setExcessBorneMinor(null);
      setClaimedOn(today);
    }
    // Sync on open, not close — the same reason `CloseTripSheet` does.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync-on-open only
  }, [open]);

  const mutation = useEntryMutation(open, {
    entry: "insurance-claim",
    mutationFn: ({ path, body }: HeldRequest) => api.post<InsuranceClaimResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["incident", incidentId] });
      if (onScreen) onSubmitted();
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save(value: Minor) {
    mutation.mutate({
      path: `/api/incident/${incidentId}/insurance-claim`,
      body: {
        claimedAmountMinor: toWire(value),
        ...(excessBorneMinor !== null ? { excessBorneMinor: toWire(excessBorneMinor) } : {}),
        claimedOn,
      },
    });
  }

  return (
    <Sheet
      onOldFigures="typed-only"
      open={open}
      onOpenChange={onOpenChange}
      title="Submit insurance claim"
    >
      <div className="flex flex-col gap-4">
        <LastEntryNote mutation={mutation} />
        <MoneyField
          label="Amount claimed"
          valueMinor={claimedAmountMinor}
          onChange={setClaimedAmountMinor}
        />
        <MoneyField
          label="Excess you bear"
          valueMinor={excessBorneMinor}
          onChange={setExcessBorneMinor}
        />
        <DateField label="Claimed on" value={claimedOn} today={today} onChange={setClaimedOn} />

        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button
          size="cta"
          disabled={claimedAmountMinor === null || mutation.isPending}
          onClick={() => {
            if (claimedAmountMinor !== null) save(claimedAmountMinor);
          }}
        >
          Submit claim
        </Button>
      </div>
    </Sheet>
  );
}
