import { toWire, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { LeaseObligationRow, WriteOffResponse } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "../../components/DateField.js";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { Field } from "../../design/primitives/Field.js";
import { Input } from "../../design/primitives/Input.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { usePrefill } from "../../lib/usePrefill.js";
import { ChangedSince } from "../../components/ChangedSince.js";
import { WRITE_OFF_DUE } from "./useDueBeingWrittenOff.js";
import { useRequestKey } from "../../lib/useRequestKey.js";

export interface WriteOffObligationSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leaseId: string;
  customerId: string;
  vehicleId: string;
  due: LeaseObligationRow;
  outstandingMinor: Minor;
  today: BusinessDate;
}

/** F-8.3/UC-90: write off a concrete outstanding obligation as a loss, never as a waiver. */
export function WriteOffObligationSheet({
  open,
  onOpenChange,
  leaseId,
  customerId,
  vehicleId,
  due,
  outstandingMinor,
  today: todayNow,
}: WriteOffObligationSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const [amountMinor, setAmountMinor, was] = usePrefill<Minor | null>(open, outstandingMinor);
  const requestKey = useRequestKey(open);
  const [reason, setReason] = useState("");
  const [writtenOffOn, setWrittenOffOn] = useState<BusinessDate>(today);

  useEffect(() => {
    if (!open) return;
    setReason("");
    setWrittenOffOn(today);
  }, [open, today]);

  const mutation = useEntryMutation(open, {
    entry: WRITE_OFF_DUE,
    sameEntry: true,
    mutationFn: ({ path, body }: HeldRequest) => api.post<WriteOffResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["lease", leaseId, "obligation"] });
      void queryClient.invalidateQueries({ queryKey: ["customer", customerId, "obligation"] });
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
      void queryClient.invalidateQueries({ queryKey: ["home"] });
      if (onScreen) onOpenChange(false);
    },
  });

  // GAP-279: the whole request is fixed here, at the tap (see `useRequestKey`).
  function save(value: Minor) {
    mutation.mutate({
      path: "/api/write-off",
      body: {
        obligationId: due.id,
        partyType: "customer",
        partyCustomerId: customerId,
        vehicleId,
        amountMinor: toWire(value),
        reason: reason.trim(),
        writtenOffOn,
        requestKey: requestKey(),
      },
    });
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Write off"
      heldBy={[["lease", leaseId, "obligation"]]}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (amountMinor !== null && reason.trim() !== "") save(amountMinor);
        }}
      >
        <LastEntryNote mutation={mutation} />
        <MoneyField label="Amount" valueMinor={amountMinor} onChange={setAmountMinor} />
        <ChangedSince was={was} />
        <Field label="Reason" htmlFor="writeOffReason">
          <Input
            id="writeOffReason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        <DateField
          label="Written off on"
          today={today}
          value={writtenOffOn}
          onChange={setWrittenOffOn}
        />

        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button
          type="submit"
          size="cta"
          disabled={amountMinor === null || reason.trim() === "" || mutation.isPending}
        >
          Write off
        </Button>
      </form>
    </Sheet>
  );
}
