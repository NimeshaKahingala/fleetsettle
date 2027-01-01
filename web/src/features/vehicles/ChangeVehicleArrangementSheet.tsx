import type { BusinessDate } from "@fleetsettle/shared";
import type {
  ChangeVehicleArrangementRequest,
  VehicleArrangementResponse,
  VehicleResponse,
} from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "../../components/DateField.js";
import { Button } from "../../design/primitives/Button.js";
import { Field } from "../../design/primitives/Field.js";
import { NativeSelect } from "../../design/primitives/NativeSelect.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { ARRANGEMENT_LABEL } from "../../lib/arrangementLabel.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { ChangedSince } from "../../components/ChangedSince.js";
import { usePrefill } from "../../lib/usePrefill.js";

const ARRANGEMENT_CODES = ["A", "B", "C"] as const;

function nextArrangement(currentArrangement: VehicleResponse["arrangement"]) {
  return ARRANGEMENT_CODES.find((code) => code !== currentArrangement) ?? "A";
}

export interface ChangeVehicleArrangementSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  currentArrangement: VehicleResponse["arrangement"];
  today: BusinessDate;
}

/** F-1.2/UC-94/GAP-54: close the current vehicle arrangement row and open a new one from an effective business date. */
export function ChangeVehicleArrangementSheet({
  open,
  onOpenChange,
  vehicleId,
  currentArrangement,
  today: todayNow,
}: ChangeVehicleArrangementSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const [arrangement, setArrangement, was] = usePrefill<
    ChangeVehicleArrangementRequest["arrangement"]
  >(open, nextArrangement(currentArrangement));
  const [effectiveFrom, setEffectiveFrom] = useState<BusinessDate>(today);

  useEffect(() => {
    if (!open) return;
    setEffectiveFrom(today);
  }, [open, today]);

  const mutation = useEntryMutation(open, {
    entry: "change-arrangement",
    mutationFn: ({ path, body }: HeldRequest) => api.post<VehicleArrangementResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["vehicle", vehicleId] });
      void queryClient.invalidateQueries({ queryKey: ["vehicles"] });
      if (onScreen) onOpenChange(false);
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save(body: ChangeVehicleArrangementRequest) {
    mutation.mutate({ path: `/api/vehicle/${vehicleId}/arrangement`, body });
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Change arrangement"
      heldBy={[["vehicle", vehicleId]]}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          save({ arrangement, effectiveFrom });
        }}
      >
        <LastEntryNote mutation={mutation} />
        <Field label="New arrangement" htmlFor="vehicleArrangement">
          <NativeSelect
            id="vehicleArrangement"
            value={arrangement}
            onChange={(event) => {
              setArrangement(event.target.value as ChangeVehicleArrangementRequest["arrangement"]);
            }}
          >
            {ARRANGEMENT_CODES.map((code) => (
              <option key={code} value={code} disabled={code === currentArrangement}>
                {ARRANGEMENT_LABEL[code] ?? code}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <ChangedSince was={was === undefined ? undefined : (ARRANGEMENT_LABEL[was] ?? was)} />
        <DateField
          label="Effective from"
          today={today}
          value={effectiveFrom}
          onChange={setEffectiveFrom}
        />

        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button
          type="submit"
          size="cta"
          disabled={arrangement === currentArrangement || mutation.isPending}
        >
          Change arrangement
        </Button>
      </form>
    </Sheet>
  );
}
