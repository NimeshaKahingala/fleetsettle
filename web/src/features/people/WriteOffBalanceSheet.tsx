import { toWire, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { VehicleResponse, WriteOffResponse } from "@fleetsettle/shared/schemas";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { EntityPicker, type EntityOption } from "../../components/EntityPicker.js";
import { DateField } from "../../components/DateField.js";
import { MoneyField } from "../../components/MoneyField.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Button } from "../../design/primitives/Button.js";
import { Field } from "../../design/primitives/Field.js";
import { Input } from "../../design/primitives/Input.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { useRequestKey } from "../../lib/useRequestKey.js";

export interface WriteOffBalanceSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  party: { type: "customer" | "driver"; id: string };
  today: BusinessDate;
}

/** F-8.3/UC-90: standalone customer/driver loss, not tied to one visible due or obligation. */
export function WriteOffBalanceSheet({
  open,
  onOpenChange,
  party,
  today: todayNow,
}: WriteOffBalanceSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const requestKey = useRequestKey(open);
  const [amountMinor, setAmountMinor] = useState<Minor | null>(null);
  const [reason, setReason] = useState("");
  const [writtenOffOn, setWrittenOffOn] = useState<BusinessDate>(today);
  const [selectedVehicle, setSelectedVehicle] = useState<EntityOption | null>(null);

  const vehiclesQuery = useQuery({
    queryKey: ["vehicles", "write-off-picker"],
    queryFn: () => api.get<VehicleResponse[]>("/api/vehicle"),
    enabled: open,
  });
  const vehiclesState = useQueryState(vehiclesQuery);
  const vehicleOptions: EntityOption[] = (vehiclesQuery.data ?? []).map((vehicle) => ({
    id: vehicle.id,
    label: vehicle.registration,
    sublabel: vehicle.vehicleType,
  }));

  useEffect(() => {
    if (!open) return;
    setAmountMinor(null);
    setReason("");
    setWrittenOffOn(today);
    setSelectedVehicle(null);
  }, [open, today]);

  const mutation = useEntryMutation(open, {
    entry: "write-off-balance",
    sameEntry: true,
    mutationFn: ({ path, body }: HeldRequest) => api.post<WriteOffResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["write-off"] });
      if (party.type === "customer") {
        void queryClient.invalidateQueries({ queryKey: ["customer", party.id, "obligation"] });
      } else {
        void queryClient.invalidateQueries({ queryKey: ["driver", party.id, "balances"] });
        void queryClient.invalidateQueries({ queryKey: ["driver", party.id, "view"] });
      }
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
        partyType: party.type,
        ...(party.type === "customer"
          ? { partyCustomerId: party.id }
          : { partyDriverId: party.id }),
        amountMinor: toWire(value),
        reason: reason.trim(),
        writtenOffOn,
        ...(selectedVehicle !== null ? { vehicleId: selectedVehicle.id } : {}),
        requestKey: requestKey(),
      },
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Write off balance">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (amountMinor !== null && reason.trim() !== "") save(amountMinor);
        }}
      >
        <LastEntryNote mutation={mutation} />
        <MoneyField label="Amount" valueMinor={amountMinor} onChange={setAmountMinor} />
        <Field label="Reason" htmlFor="writeOffBalanceReason">
          <Input
            id="writeOffBalanceReason"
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
        {vehiclesState.kind === "error" ? (
          <QueryStateFailure
            error={vehiclesState.error}
            retry={vehiclesState.retry}
            of="vehicles"
          />
        ) : (
          <EntityPicker
            label="Vehicle"
            options={vehicleOptions}
            value={selectedVehicle}
            onChange={setSelectedVehicle}
            pending={vehiclesState.kind === "idle" || vehiclesState.kind === "pending"}
          />
        )}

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
