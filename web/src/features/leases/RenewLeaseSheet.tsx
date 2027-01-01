import { toWire, type Minor } from "@fleetsettle/shared";
import type { renewLeaseRequestSchema, LeaseResponse } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { Disclosure } from "../../design/primitives/Disclosure.js";
import { Field } from "../../design/primitives/Field.js";
import { Input } from "../../design/primitives/Input.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { usePrefill } from "../../lib/usePrefill.js";
import { ChangedSince } from "../../components/ChangedSince.js";

/** `RenewLeaseRequest` (the schema's `z.infer`/output type) is post-transform — `Minor`, not the wire string this call actually sends. `z.input` is the pre-transform shape, the same fix `OffsetSheet`'s own doc comment already records for the identical mismatch. */
type RenewLeaseWireRequest = z.input<typeof renewLeaseRequestSchema>;

export interface RenewLeaseSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leaseId: string;
  currentRentMinor: Minor;
}

/**
 * F-2.5/UC-17: same customer, new agreed amount from a date — no date
 * field on this form at all, because `renewLease` has none to take:
 * already-generated billing periods are frozen at their own figure, and
 * this only changes what the *next* one picks up. Mileage terms are level
 * 2, same as F-2.1's own form — leaving them blank keeps the lease's
 * existing terms untouched (`renewLeaseRequestSchema`'s fields are all
 * optional past rent).
 */
export function RenewLeaseSheet({
  open,
  onOpenChange,
  leaseId,
  currentRentMinor,
}: RenewLeaseSheetProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [rentAmountMinor, setRentAmountMinor, was] = usePrefill<Minor | null>(
    open,
    currentRentMinor,
  );
  const [mileageDailyLimitKm, setMileageDailyLimitKm] = useState("");
  const [mileageExcessRateMinor, setMileageExcessRateMinor] = useState<Minor | null>(null);

  useEffect(() => {
    if (!open) {
      setMileageDailyLimitKm("");
      setMileageExcessRateMinor(null);
    }
  }, [open]);

  const mutation = useEntryMutation(open, {
    entry: "renew-lease",
    mutationFn: ({ path, body }: HeldRequest) => api.patch<LeaseResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["lease", leaseId] });
      if (onScreen) onOpenChange(false);
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save(value: Minor) {
    const limitKm = Number.parseInt(mileageDailyLimitKm, 10);
    mutation.mutate({
      path: `/api/lease/${leaseId}/renew`,
      body: {
        rentAmountMinor: toWire(value),
        ...(mileageDailyLimitKm.trim() !== "" && !Number.isNaN(limitKm)
          ? { mileageDailyLimitKm: limitKm }
          : {}),
        ...(mileageExcessRateMinor !== null
          ? { mileageExcessRateMinor: toWire(mileageExcessRateMinor) }
          : {}),
      } satisfies RenewLeaseWireRequest,
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Renew" heldBy={[["lease", leaseId]]}>
      <div className="flex flex-col gap-4">
        <LastEntryNote mutation={mutation} />
        <MoneyField
          label="New monthly amount"
          valueMinor={rentAmountMinor}
          onChange={setRentAmountMinor}
        />
        <ChangedSince was={was} />

        <Disclosure sectionName="Mileage terms">
          <div className="flex flex-col gap-4">
            <Field label="Daily km limit" htmlFor="renew-mileage-limit">
              <Input
                id="renew-mileage-limit"
                type="number"
                inputMode="numeric"
                min={1}
                value={mileageDailyLimitKm}
                onChange={(e) => setMileageDailyLimitKm(e.target.value)}
              />
            </Field>
            <MoneyField
              label="Excess fee per km"
              valueMinor={mileageExcessRateMinor}
              onChange={setMileageExcessRateMinor}
            />
          </div>
        </Disclosure>

        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button
          size="cta"
          disabled={rentAmountMinor === null || mutation.isPending}
          onClick={() => {
            if (rentAmountMinor !== null) save(rentAmountMinor);
          }}
        >
          Save new terms
        </Button>
      </div>
    </Sheet>
  );
}
