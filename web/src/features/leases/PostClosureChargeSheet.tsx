import { toWire, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { PostClosureChargeResponse } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "../../components/DateField.js";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { NoteField } from "../../design/primitives/NoteField.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { useRequestKey } from "../../lib/useRequestKey.js";

export interface PostClosureChargeSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: { type: "lease" | "trip"; id: string };
  customerId: string;
  vehicleId: string;
  today: BusinessDate;
}

/** F-8.4/UC-91: a fine, toll or ticket that arrives after the lease is already closed. */
export function PostClosureChargeSheet({
  open,
  onOpenChange,
  source,
  customerId,
  vehicleId,
  today: todayNow,
}: PostClosureChargeSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const requestKey = useRequestKey(open);
  const [amountMinor, setAmountMinor] = useState<Minor | null>(null);
  const [dueOn, setDueOn] = useState<BusinessDate>(today);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!open) return;
    setAmountMinor(null);
    setDueOn(today);
    setNote("");
  }, [open, today]);

  const mutation = useEntryMutation(open, {
    entry: "late-charge",
    sameEntry: true,
    mutationFn: ({ path, body }: HeldRequest) => api.post<PostClosureChargeResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      if (source.type === "lease") {
        void queryClient.invalidateQueries({ queryKey: ["lease", source.id, "obligation"] });
      } else {
        void queryClient.invalidateQueries({ queryKey: ["trip", source.id] });
      }
      void queryClient.invalidateQueries({ queryKey: ["customer", customerId, "obligation"] });
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
      void queryClient.invalidateQueries({ queryKey: ["home"] });
      if (onScreen) onOpenChange(false);
    },
  });

  // GAP-279: the whole request is fixed here, at the tap (see `useRequestKey`).
  function save(value: Minor) {
    mutation.mutate({
      path: "/api/post-closure-charge",
      body: {
        partyType: "customer",
        partyCustomerId: customerId,
        vehicleId,
        sourceType: source.type,
        sourceId: source.id,
        amountMinor: toWire(value),
        dueOn,
        ...(note.trim() !== "" ? { note: note.trim() } : {}),
        requestKey: requestKey(),
      },
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Record late charge">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (amountMinor !== null) save(amountMinor);
        }}
      >
        <LastEntryNote mutation={mutation} />
        <MoneyField label="Amount" valueMinor={amountMinor} onChange={setAmountMinor} />
        <DateField label="Due on" today={today} value={dueOn} onChange={setDueOn} />
        <NoteField label="Note" value={note} onChange={setNote} />

        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button type="submit" size="cta" disabled={amountMinor === null || mutation.isPending}>
          Record charge
        </Button>
      </form>
    </Sheet>
  );
}
