import { toWire, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { WriteOffRecoveryResponse } from "@fleetsettle/shared/schemas";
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
import { useRequestKey } from "../../lib/useRequestKey.js";

export interface WriteOffRecoverySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  writeOffId: string;
  party: { type: "customer" | "driver"; id: string };
  today: BusinessDate;
}

/** UC-90/INV-15: later money against a written-off loss is recovery, not fresh income. */
export function WriteOffRecoverySheet({
  open,
  onOpenChange,
  writeOffId,
  party,
  today: todayNow,
}: WriteOffRecoverySheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const requestKey = useRequestKey(open);
  const [amountMinor, setAmountMinor] = useState<Minor | null>(null);
  const [occurredOn, setOccurredOn] = useState<BusinessDate>(today);

  useEffect(() => {
    if (!open) return;
    setAmountMinor(null);
    setOccurredOn(today);
  }, [open, today]);

  const mutation = useEntryMutation(open, {
    entry: "write-off-recovery",
    sameEntry: true,
    mutationFn: ({ path, body }: HeldRequest) => api.post<WriteOffRecoveryResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["write-off"] });
      if (party.type === "customer") {
        void queryClient.invalidateQueries({ queryKey: ["customer", party.id, "payment"] });
      } else {
        void queryClient.invalidateQueries({ queryKey: ["driver", party.id, "balances"] });
        void queryClient.invalidateQueries({ queryKey: ["driver", party.id, "view"] });
      }
      void queryClient.invalidateQueries({ queryKey: ["payment"] });
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
      void queryClient.invalidateQueries({ queryKey: ["home"] });
      if (onScreen) onOpenChange(false);
    },
  });

  // GAP-279: the whole request is fixed here, at the tap (see `useRequestKey`).
  function save(value: Minor) {
    mutation.mutate({
      path: `/api/write-off/${writeOffId}/recovery`,
      body: {
        amountMinor: toWire(value),
        occurredOn,
        requestKey: requestKey(),
      },
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Record recovery">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (amountMinor !== null) save(amountMinor);
        }}
      >
        <LastEntryNote mutation={mutation} />
        <MoneyField label="Amount" valueMinor={amountMinor} onChange={setAmountMinor} />
        <DateField label="Received on" today={today} value={occurredOn} onChange={setOccurredOn} />

        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button type="submit" size="cta" disabled={amountMinor === null || mutation.isPending}>
          Record recovery
        </Button>
      </form>
    </Sheet>
  );
}
