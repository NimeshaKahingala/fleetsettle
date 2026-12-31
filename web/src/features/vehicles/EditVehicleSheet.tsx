import { zodResolver } from "@hookform/resolvers/zod";
import {
  REGISTRATION_NEEDS_CONTENT,
  registrationHasContent,
  vehicleTypeSchema,
  type UpdateVehicleRequest,
  type VehicleResponse,
} from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "../../design/primitives/Button.js";
import { Field } from "../../design/primitives/Field.js";
import { Input } from "../../design/primitives/Input.js";
import { NativeSelect } from "../../design/primitives/NativeSelect.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { fieldErrorId } from "../../lib/fieldErrorId.js";
import { invalidateIdentityReads } from "../../lib/invalidateIdentityReads.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { useFollowRecord } from "../../lib/useFollowRecord.js";
import { ChangedSince } from "../../components/ChangedSince.js";
import { MayBeOld } from "../../components/MayBeOld.js";

export interface EditVehicleSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicle: VehicleResponse;
}

const VEHICLE_TYPES = vehicleTypeSchema.options;

/**
 * `vehicleType` is a plain string here, not `vehicleTypeSchema`: reads stay
 * `string` because QA already holds legacy spellings (GAP-150), and a
 * select that silently snapped "car" to the first option would send a
 * type change nobody asked for. A legacy value is shown as itself, not
 * selectable again, and only an actual choice of a current type is sent.
 */
const editVehicleFormSchema = z.object({
  registration: z
    .string()
    .trim()
    .min(1, "Registration is required")
    .max(50)
    // GAP-239 second review: the server's own rule, so the refusal lands here.
    .refine(registrationHasContent, REGISTRATION_NEEDS_CONTENT),
  vehicleType: z.string(),
});
type EditVehicleFormValues = z.infer<typeof editVehicleFormSchema>;

function defaultsFor(vehicle: VehicleResponse): EditVehicleFormValues {
  return { registration: vehicle.registration, vehicleType: vehicle.vehicleType };
}

/** Only what differs from the record (GAP-239). */
function changedVehicleFields(
  vehicle: VehicleResponse,
  values: EditVehicleFormValues,
): UpdateVehicleRequest {
  const body: UpdateVehicleRequest = {};
  if (values.registration !== vehicle.registration) body.registration = values.registration;
  const type = vehicleTypeSchema.safeParse(values.vehicleType);
  if (values.vehicleType !== vehicle.vehicleType && type.success) body.vehicleType = type.data;
  return body;
}

/**
 * GAP-239/F-1.12: correct a mistyped registration or the wrong type, from
 * the vehicle's own actions menu. Arrangement, paperwork, service interval
 * and archiving each keep their own action beside this one — this sheet
 * does not offer a second way into any of them.
 */
export function EditVehicleSheet({ open, onOpenChange, vehicle }: EditVehicleSheetProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [nothingChanged, setNothingChanged] = useState(false);
  const { register, handleSubmit, reset, watch, getValues, formState } =
    useForm<EditVehicleFormValues>({
      resolver: zodResolver(editVehicleFormSchema),
      defaultValues: defaultsFor(vehicle),
    });

  const { errors } = formState;

  const mutation = useEntryMutation(open, {
    entry: "edit-vehicle",
    mutationFn: ({ path, body }: HeldRequest) => api.patch<VehicleResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      invalidateIdentityReads(queryClient);
      if (onScreen) onOpenChange(false);
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save(body: UpdateVehicleRequest) {
    mutation.mutate({ path: `/api/vehicle/${vehicle.id}`, body });
  }

  useEffect(() => {
    if (!open) return;
    reset(defaultsFor(vehicle));
    setNothingChanged(false);
    mutation.reset();
    // Re-seed from the record each time the sheet opens; while open, edits stay local.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open-time reset only
  }, [open]);
  const was = useFollowRecord({ reset, watch, getValues }, open, defaultsFor(vehicle));

  const isLegacyType = !(VEHICLE_TYPES as readonly string[]).includes(vehicle.vehicleType);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Edit vehicle details">
      <form
        className="flex flex-col gap-4 pb-2"
        onSubmit={(e) =>
          void handleSubmit((values) => {
            const body = changedVehicleFields(vehicle, values);
            if (Object.keys(body).length === 0) {
              setNothingChanged(true);
              return;
            }
            setNothingChanged(false);
            save(body);
          })(e)
        }
      >
        <LastEntryNote mutation={mutation} />
        <MayBeOld reads={[["vehicle", vehicle.id]]} />
        <Field
          label="Registration"
          htmlFor="edit-vehicle-registration"
          error={errors.registration?.message}
        >
          <Input
            id="edit-vehicle-registration"
            aria-invalid={errors.registration !== undefined}
            aria-describedby={fieldErrorId("edit-vehicle-registration")}
            {...register("registration")}
          />
        </Field>
        <ChangedSince was={was.registration} />
        <Field label="Vehicle type" htmlFor="edit-vehicle-type">
          <NativeSelect id="edit-vehicle-type" {...register("vehicleType")}>
            {isLegacyType ? (
              <option value={vehicle.vehicleType} disabled>
                {vehicle.vehicleType}
              </option>
            ) : null}
            {VEHICLE_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <ChangedSince was={was.vehicleType} />

        {nothingChanged ? (
          <p className="text-body-sm text-ink-secondary">Nothing has changed yet.</p>
        ) : null}
        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button type="submit" size="cta" disabled={mutation.isPending}>
          Save vehicle details
        </Button>
      </form>
    </Sheet>
  );
}
