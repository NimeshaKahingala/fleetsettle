import { zodResolver } from "@hookform/resolvers/zod";
import { toWire, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { PaymentResponse, recordPaymentRequestSchema } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { DateField } from "../../components/DateField.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useRequestKey } from "../../lib/useRequestKey.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { useEntryMutation } from "../../lib/useEntryMutation.js";

export interface PayDriverSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  driverId: string;
  today: BusinessDate;
}

const payDriverFormSchema = z.object({
  amountMinor: z.custom<Minor>((v) => typeof v === "bigint" && v > 0n),
  occurredOn: z.custom<BusinessDate>((v) => typeof v === "string"),
});
type PayDriverFormValues = z.infer<typeof payDriverFormSchema>;

/** `z.input`, not the inferred output type — `recordPaymentRequestSchema`'s `amountMinor`/`occurredOn` transform on parse, and the wire request is the pre-transform shape (the same fix `StartDailyLeaseScreen`/`OffsetSheet` both carry in their own comments). */
type PayDriverWireRequest = z.input<typeof recordPaymentRequestSchema>;

/**
 * F-6.1/UC-50/W-34 (GAP-63) — "One tap on the trip's driver fee → paid.
 * Not everything is a trip: a retainer during a long repair, a bonus, or
 * goodwill is entered the same way with no trip attached." `POST
 * /api/payment` with `direction: "paid"` settles the driver's own
 * `owed_by_us` obligations oldest-first, exactly the way `direction:
 * "received"` already settles a customer's `owed_to_us` ones — the
 * allocation itself was already built (F-2.2); only the direction that
 * paying a driver needs was never wired to a request field. **No
 * allocation preview** — F-6.2's multi-trip breakdown-and-choose flow is a
 * distinct, larger item; this is F-6.1's own single-tap shape, and the
 * server performs the real allocation regardless of what any preview here
 * would have shown.
 */
export function PayDriverSheet({
  open,
  onOpenChange,
  driverId,
  today: todayNow,
}: PayDriverSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const requestKey = useRequestKey(open);
  const { control, handleSubmit, reset } = useForm<PayDriverFormValues>({
    resolver: zodResolver(payDriverFormSchema),
    defaultValues: { occurredOn: today },
  });

  useEffect(() => {
    if (open) reset({ occurredOn: today });
    // On opening, not after a save: the sheet may be opened again before the
    // save is answered, and must not offer the same entry twice (GAP-274).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync-on-open only
  }, [open]);

  const mutation = useEntryMutation(open, {
    entry: "pay-driver",
    sameEntry: true,
    mutationFn: (request: PayDriverWireRequest) =>
      api.post<PaymentResponse>("/api/payment", request),
    onSuccess: (_payment, { partyId }, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["driver", partyId, "balances"] });
      void queryClient.invalidateQueries({ queryKey: ["driver", partyId, "view"] });
      if (onScreen) onOpenChange(false);
    },
  });

  // GAP-274: the whole request is fixed here, at the tap (see `useRequestKey`).
  function save(values: PayDriverFormValues) {
    mutation.mutate({
      direction: "paid",
      partyType: "driver",
      partyId: driverId,
      amountMinor: toWire(values.amountMinor),
      occurredOn: values.occurredOn,
      requestKey: requestKey(),
    });
  }

  return (
    <Sheet onOldFigures="typed-only" open={open} onOpenChange={onOpenChange} title="Pay the driver">
      <form className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(save)(e)}>
        <LastEntryNote mutation={mutation} />
        <Controller
          control={control}
          name="amountMinor"
          render={({ field }) => (
            <MoneyField label="Amount" valueMinor={field.value ?? null} onChange={field.onChange} />
          )}
        />
        <Controller
          control={control}
          name="occurredOn"
          render={({ field }) => (
            <DateField label="Date" value={field.value} onChange={field.onChange} today={today} />
          )}
        />

        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button type="submit" size="cta" disabled={mutation.isPending}>
          Pay driver
        </Button>
      </form>
    </Sheet>
  );
}
