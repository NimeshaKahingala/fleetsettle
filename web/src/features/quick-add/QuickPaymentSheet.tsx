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

export interface QuickPaymentParty {
  partyType: "customer" | "driver";
  partyId: string;
  label: string;
}

export interface QuickPaymentSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  direction: "received" | "paid";
  party: QuickPaymentParty | null;
  today: BusinessDate;
  onRecorded: () => void;
}

const quickPaymentFormSchema = z.object({
  amountMinor: z.custom<Minor>((v) => typeof v === "bigint" && v > 0n),
  occurredOn: z.custom<BusinessDate>((v) => typeof v === "string"),
});
type QuickPaymentFormValues = z.infer<typeof quickPaymentFormSchema>;
type QuickPaymentWireRequest = z.input<typeof recordPaymentRequestSchema>;

function titleFor(direction: "received" | "paid"): string {
  return direction === "received" ? "Record payment received" : "Record payment made";
}

function submitLabelFor(direction: "received" | "paid"): string {
  return direction === "received" ? "Record payment" : "Record payment made";
}

/**
 * B15/GAP-82: Quick Add's payment form once a party has been picked.
 * Partner payouts intentionally stay with the partner/cash screens (F-7.2);
 * the quick form handles the two phase-1 daily cases M-4 names directly:
 * money received from a customer/driver, and money paid to a driver.
 */
export function QuickPaymentSheet({
  open,
  onOpenChange,
  direction,
  party,
  today: todayNow,
  onRecorded,
}: QuickPaymentSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const requestKey = useRequestKey(open);
  const { control, handleSubmit, reset } = useForm<QuickPaymentFormValues>({
    resolver: zodResolver(quickPaymentFormSchema),
    defaultValues: { occurredOn: today },
  });

  useEffect(() => {
    if (open) reset({ occurredOn: today });
    // On opening, not after a save: the sheet may be opened again before the
    // save is answered, and must not offer the same entry twice (GAP-274).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync-on-open only
  }, [open]);

  const mutation = useEntryMutation(open, {
    entry: "quick-payment",
    sameEntry: true,
    mutationFn: (request: QuickPaymentWireRequest) =>
      api.post<PaymentResponse>("/api/payment", request),
    onSuccess: (_payment, { partyType, partyId }, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["payment"] });
      void queryClient.invalidateQueries({ queryKey: ["home"] });
      // GAP-144 (19 Aug 2026 live QA pass, F-7): Home's own "Rent due" list
      // reads `["reports", "receivables"]` — a key `["home"]` above never
      // reaches by prefix. Without this, a real payment posted and
      // allocated correctly server-side while Home kept showing the
      // pre-payment amount until a hard reload.
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
      if (partyType === "customer") {
        void queryClient.invalidateQueries({ queryKey: ["customer", partyId] });
      }
      if (partyType === "driver") {
        void queryClient.invalidateQueries({ queryKey: ["driver", partyId] });
        void queryClient.invalidateQueries({ queryKey: ["driver", partyId, "balances"] });
        void queryClient.invalidateQueries({ queryKey: ["driver", partyId, "view"] });
        void queryClient.invalidateQueries({ queryKey: ["driver-view"] });
      }
      if (!onScreen) return;
      onRecorded();
      onOpenChange(false);
    },
  });

  // GAP-274: the whole request is fixed here, at the tap (see `useRequestKey`).
  function save(values: QuickPaymentFormValues) {
    if (party === null) return;
    mutation.mutate({
      direction,
      partyType: party.partyType,
      partyId: party.partyId,
      amountMinor: toWire(values.amountMinor),
      occurredOn: values.occurredOn,
      requestKey: requestKey(),
    });
  }

  return (
    <Sheet
      onOldFigures="typed-only"
      open={open}
      onOpenChange={onOpenChange}
      title={titleFor(direction)}
    >
      <form className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(save)(e)}>
        {party !== null ? (
          <p className="text-body-sm text-ink-secondary">{party.label}</p>
        ) : (
          <p className="text-body-sm text-critical-ink">Choose who this payment is for.</p>
        )}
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
        <Button type="submit" size="cta" disabled={mutation.isPending || party === null}>
          {submitLabelFor(direction)}
        </Button>
      </form>
    </Sheet>
  );
}
