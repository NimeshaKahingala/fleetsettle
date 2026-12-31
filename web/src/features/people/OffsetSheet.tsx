import { zodResolver } from "@hookform/resolvers/zod";
import { toWire, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { createOffsetRequestSchema, OffsetResponse } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "../../design/primitives/Button.js";
import { NoteField } from "../../design/primitives/NoteField.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { DateField } from "../../components/DateField.js";
import { MoneyField } from "../../components/MoneyField.js";
import { useApi } from "../../lib/ApiContext.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { useRequestKey } from "../../lib/useRequestKey.js";

export interface OffsetSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  driverId: string;
  today: BusinessDate;
}

/** Mirrors `createOffsetRequestSchema`'s shape but keeps money/date in domain types end to end (the same fix `CreateDriverForm`'s own doc comment records) — `toWire()` converts only in `mutationFn`, at the API boundary. */
const offsetFormSchema = z.object({
  amountMinor: z.custom<Minor>((v) => typeof v === "bigint" && v > 0n),
  occurredOn: z.custom<BusinessDate>((v) => typeof v === "string"),
  note: z.string().trim().max(500).optional(),
});
type OffsetFormValues = z.infer<typeof offsetFormSchema>;

type CreateOffsetWireRequest = z.input<typeof createOffsetRequestSchema>;

/**
 * F-6.4/UC-56/W-2: the *only* action that moves both of a driver's
 * balances — one recorded amount, a date, and an optional note, never an
 * implicit netting. INV-3's "cannot exceed what is outstanding on one side
 * or the other" is enforced server-side (400) and surfaced here, not
 * pre-validated against the two balances client-side, since a stale client
 * read of either balance would make a client-side check just as capable of
 * being wrong as no check at all.
 */
export function OffsetSheet({ open, onOpenChange, driverId, today: todayNow }: OffsetSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const requestKey = useRequestKey(open);
  const { control, handleSubmit, reset } = useForm<OffsetFormValues>({
    resolver: zodResolver(offsetFormSchema),
    defaultValues: { occurredOn: today, note: "" },
  });

  useEffect(() => {
    if (open) reset({ occurredOn: today, note: "" });
    // On opening, not after a save: the sheet may be opened again before the
    // save is answered, and must not offer the same entry twice (M-56, M-61).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync-on-open only
  }, [open]);

  const mutation = useEntryMutation(open, {
    entry: "offset",
    sameEntry: true,
    mutationFn: ({ path, body }: HeldRequest) => api.post<OffsetResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["driver", driverId, "balances"] });
      void queryClient.invalidateQueries({ queryKey: ["driver", driverId, "view"] });
      if (onScreen) onOpenChange(false);
    },
  });

  // GAP-279: the whole request is fixed here, at the tap (see `useRequestKey`).
  function save(values: OffsetFormValues) {
    mutation.mutate({
      path: "/api/offset",
      body: {
        driverId,
        amountMinor: toWire(values.amountMinor),
        occurredOn: values.occurredOn,
        ...(values.note !== undefined && values.note !== "" ? { note: values.note } : {}),
        requestKey: requestKey(),
      } satisfies CreateOffsetWireRequest,
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Offset">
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
        <Controller
          control={control}
          name="note"
          render={({ field }) => (
            <NoteField label="Note" value={field.value ?? ""} onChange={field.onChange} />
          )}
        />

        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button type="submit" size="cta" disabled={mutation.isPending}>
          Record offset
        </Button>
      </form>
    </Sheet>
  );
}
