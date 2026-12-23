import { zodResolver } from "@hookform/resolvers/zod";
import { toWire, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type { DriverResponse, updateDriverRequestSchema } from "@fleetsettle/shared/schemas";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { DateField } from "../../components/DateField.js";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { Field } from "../../design/primitives/Field.js";
import { Input } from "../../design/primitives/Input.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { fieldErrorId } from "../../lib/fieldErrorId.js";
import { invalidateIdentityReads } from "../../lib/invalidateIdentityReads.js";

export interface EditDriverSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  driver: DriverResponse;
  /** Injected — the business timezone's today (CLAUDE.md → Time), the starting point when a licence expiry is first added. */
  today: BusinessDate;
}

/**
 * Form-local, the same split `CreateDriverForm` documents: money stays
 * `Minor` in form state and becomes a wire string only in `mutationFn`. A
 * blank mobile means "no mobile" (`null` on the wire), not "unchanged" —
 * the form is prefilled, so unchanged is simply the value it started with.
 */
const editDriverFormSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  mobile: z.string().trim().max(30),
  driverDayFeeMinor: z.custom<Minor>((v) => typeof v === "bigint").nullable(),
  driverTripFeeMinor: z.custom<Minor>((v) => typeof v === "bigint").nullable(),
  licenceExpiry: z.custom<BusinessDate>((v) => typeof v === "string").nullable(),
});
type EditDriverFormValues = z.infer<typeof editDriverFormSchema>;

type UpdateDriverWireRequest = z.input<typeof updateDriverRequestSchema>;

function defaultsFor(driver: DriverResponse): EditDriverFormValues {
  return {
    name: driver.name,
    mobile: driver.mobile ?? "",
    driverDayFeeMinor:
      driver.driverDayFeeMinor !== null ? (BigInt(driver.driverDayFeeMinor) as Minor) : null,
    driverTripFeeMinor:
      driver.driverTripFeeMinor !== null ? (BigInt(driver.driverTripFeeMinor) as Minor) : null,
    licenceExpiry: driver.licenceExpiry as BusinessDate | null,
  };
}

/** Only what differs from the record goes on the wire (GAP-239) — the server writes and audits exactly those keys. */
function changedDriverFields(
  driver: DriverResponse,
  values: EditDriverFormValues,
): UpdateDriverWireRequest {
  const body: UpdateDriverWireRequest = {};
  if (values.name !== driver.name) body.name = values.name;
  const mobile = values.mobile === "" ? null : values.mobile;
  if (mobile !== driver.mobile) body.mobile = mobile;
  const day = values.driverDayFeeMinor !== null ? toWire(values.driverDayFeeMinor) : null;
  if (day !== driver.driverDayFeeMinor) body.driverDayFeeMinor = day;
  const trip = values.driverTripFeeMinor !== null ? toWire(values.driverTripFeeMinor) : null;
  if (trip !== driver.driverTripFeeMinor) body.driverTripFeeMinor = trip;
  if (values.licenceExpiry !== driver.licenceExpiry) body.licenceExpiry = values.licenceExpiry;
  return body;
}

/**
 * GAP-239/F-1.12: correct a driver's name, mobile, licence expiry or default
 * fees — reached from the driver's own actions menu. Settlement rhythm is
 * deliberately absent (F-1.12 says why). The two fees are defaults that
 * pre-fill only what is entered from now on; the sheet says so, because the first
 * question a manager asks after changing one is whether last month moved.
 */
export function EditDriverSheet({ open, onOpenChange, driver, today }: EditDriverSheetProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [nothingChanged, setNothingChanged] = useState(false);
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EditDriverFormValues>({
    resolver: zodResolver(editDriverFormSchema),
    defaultValues: defaultsFor(driver),
  });

  const mutation = useMutation({
    mutationFn: (body: UpdateDriverWireRequest) =>
      api.patch<DriverResponse>(`/api/driver/${driver.id}`, body),
    onSuccess: () => {
      invalidateIdentityReads(queryClient);
      onOpenChange(false);
    },
  });

  useEffect(() => {
    if (!open) return;
    reset(defaultsFor(driver));
    setNothingChanged(false);
    mutation.reset();
    // Re-seed from the record each time the sheet opens; while open, edits stay local.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open-time reset only
  }, [open]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Edit driver details">
      <form
        className="flex flex-col gap-4 pb-2"
        onSubmit={(e) =>
          void handleSubmit((values) => {
            const body = changedDriverFields(driver, values);
            if (Object.keys(body).length === 0) {
              setNothingChanged(true);
              return;
            }
            setNothingChanged(false);
            mutation.mutate(body);
          })(e)
        }
      >
        <Field label="Name" htmlFor="edit-driver-name" error={errors.name?.message}>
          <Input
            id="edit-driver-name"
            autoComplete="name"
            aria-invalid={errors.name !== undefined}
            aria-describedby={fieldErrorId("edit-driver-name")}
            {...register("name")}
          />
        </Field>
        <Field label="Mobile" htmlFor="edit-driver-mobile" optional error={errors.mobile?.message}>
          <Input
            id="edit-driver-mobile"
            autoComplete="tel"
            inputMode="tel"
            aria-invalid={errors.mobile !== undefined}
            aria-describedby={fieldErrorId("edit-driver-mobile")}
            {...register("mobile")}
          />
        </Field>

        <Controller
          control={control}
          name="licenceExpiry"
          render={({ field }) =>
            field.value === null ? (
              <Button type="button" variant="outline" onClick={() => field.onChange(today)}>
                Add licence expiry
              </Button>
            ) : (
              <div className="flex flex-col gap-2">
                <DateField
                  label="Licence expiry"
                  today={today}
                  value={field.value}
                  onChange={field.onChange}
                />
                <Button
                  type="button"
                  variant="ghost"
                  className="self-start"
                  onClick={() => field.onChange(null)}
                >
                  Remove licence expiry
                </Button>
              </div>
            )
          }
        />

        <Controller
          control={control}
          name="driverDayFeeMinor"
          render={({ field }) => (
            <MoneyField label="Driver day fee" valueMinor={field.value} onChange={field.onChange} />
          )}
        />
        <Controller
          control={control}
          name="driverTripFeeMinor"
          render={({ field }) => (
            <MoneyField
              label="Driver trip fee"
              valueMinor={field.value}
              onChange={field.onChange}
            />
          )}
        />
        <p className="text-body-sm text-ink-secondary">
          A new fee only pre-fills what you enter from now on. Nothing already recorded changes.
        </p>

        {nothingChanged ? (
          <p className="text-body-sm text-ink-secondary">Nothing has changed yet.</p>
        ) : null}
        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button type="submit" size="cta" disabled={mutation.isPending}>
          Save driver details
        </Button>
      </form>
    </Sheet>
  );
}
