import { zodResolver } from "@hookform/resolvers/zod";
import {
  format,
  stillOwedOnWire,
  toWire,
  type BusinessDate,
  type Minor,
} from "@fleetsettle/shared";
import type {
  depositMovementRequestSchema,
  DepositResponse,
  LeaseObligationRow,
} from "@fleetsettle/shared/schemas";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { DateAndReasonFields } from "../../components/DateAndReasonFields.js";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { Field } from "../../design/primitives/Field.js";
import { NativeSelect } from "../../design/primitives/NativeSelect.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { fieldErrorId } from "../../lib/fieldErrorId.js";
import { OBLIGATION_KIND_LABEL } from "../../lib/obligationStatusLabel.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { MayBeOld } from "../../components/MayBeOld.js";
import { useRequestKey } from "../../lib/useRequestKey.js";

export interface DepositMovementSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Whose deposit — decides which reads refresh. GAP-231 review (B1b): a customer's too. */
  party: { type: "driver" | "customer"; id: string };
  depositId: string | null;
  obligations: LeaseObligationRow[];
  /** The read the arrears come from. They are only shown: the amount is typed (M-28). */
  obligationsFrom?: QueryKey;
  today: BusinessDate;
  /**
   * Which movements to offer; all of them when absent (the driver's screen).
   * The customer screen offers only a top-up — the way a handover amount
   * whose `taken` was voided is recorded again; a lease deposit's draws are
   * closure's and release's (F-2.6, F-2.7).
   */
  movementTypes?: readonly DepositMovementFormValues["movementType"][];
}

const depositMovementFormSchema = z
  .object({
    movementType: z.enum(["topped_up", "reduced", "applied", "refunded", "retained"]),
    amountMinor: z.custom<Minor>((v) => typeof v === "bigint" && v > 0n),
    occurredOn: z.custom<BusinessDate>((v) => typeof v === "string"),
    // The native select's unset option is "", not absent — .uuid() would
    // fail on that before .refine() below ever runs, surfacing Zod's raw
    // "Invalid UUID" instead of the friendly required-selection message.
    obligationId: z
      .string()
      .transform((v) => (v === "" ? undefined : v))
      .pipe(z.string().uuid().optional())
      .optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.movementType !== "applied" || v.obligationId !== undefined, {
    path: ["obligationId"],
    message: "Choose the arrears this deposit is being applied to",
  });
type DepositMovementFormValues = z.infer<typeof depositMovementFormSchema>;

type DepositMovementWireRequest = z.input<typeof depositMovementRequestSchema>;

const MOVEMENT_LABEL: Record<DepositMovementFormValues["movementType"], string> = {
  topped_up: "Top up",
  reduced: "Reduce",
  applied: "Apply to arrears",
  refunded: "Refund",
  retained: "Retain",
};

export function DepositMovementSheet({
  open,
  onOpenChange,
  party,
  depositId,
  obligations,
  obligationsFrom,
  today,
  movementTypes,
}: DepositMovementSheetProps) {
  const offered = Object.entries(MOVEMENT_LABEL).filter(
    ([value]) =>
      movementTypes === undefined ||
      movementTypes.includes(value as DepositMovementFormValues["movementType"]),
  );
  const api = useApi();
  const queryClient = useQueryClient();
  const requestKey = useRequestKey(open);
  const {
    control,
    formState: { errors },
    handleSubmit,
    register,
    reset,
    setValue,
    watch,
  } = useForm<DepositMovementFormValues>({
    resolver: zodResolver(depositMovementFormSchema),
    defaultValues: { movementType: "topped_up", occurredOn: today, reason: "" },
  });
  const movementType = watch("movementType");
  const occurredOn = watch("occurredOn");
  const reason = watch("reason") ?? "";

  useEffect(() => {
    if (open) reset({ movementType: "topped_up", occurredOn: today, reason: "" });
  }, [open, reset, today]);

  const mutation = useEntryMutation(open, {
    entry: "deposit-movement",
    sameEntry: true,
    mutationFn: ({ path, body }: HeldRequest) => api.post<DepositResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      if (party.type === "driver") {
        void queryClient.invalidateQueries({ queryKey: ["driver", party.id, "balances"] });
        void queryClient.invalidateQueries({ queryKey: ["driver", party.id, "view"] });
      } else {
        void queryClient.invalidateQueries({ queryKey: ["customer", party.id, "deposit"] });
        void queryClient.invalidateQueries({ queryKey: ["home", "deposit-releases"] });
        void queryClient.invalidateQueries({ queryKey: ["reports"] });
      }
      if (onScreen) onOpenChange(false);
    },
  });

  // GAP-279: the whole request is fixed here, at the tap (see `useRequestKey`).
  function save(values: DepositMovementFormValues) {
    if (depositId === null) return;
    const reason = values.reason?.trim();
    mutation.mutate({
      path: `/api/deposit/${depositId}/movement`,
      body: {
        movementType: values.movementType,
        amountMinor: toWire(values.amountMinor),
        occurredOn: values.occurredOn,
        ...(values.movementType === "applied" && values.obligationId !== undefined
          ? { obligationId: values.obligationId }
          : {}),
        ...(reason !== undefined && reason !== "" ? { reason } : {}),
        requestKey: requestKey(),
      } satisfies DepositMovementWireRequest,
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Record deposit movement">
      <form className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(save)(e)}>
        <LastEntryNote mutation={mutation} />
        <Field
          label="Movement"
          htmlFor="deposit-movement-type"
          error={errors.movementType?.message}
        >
          <NativeSelect
            id="deposit-movement-type"
            aria-invalid={errors.movementType !== undefined}
            aria-describedby={fieldErrorId("deposit-movement-type")}
            {...register("movementType")}
          >
            {offered.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {movementType === "applied" ? (
          <Field
            label="Arrears"
            htmlFor="deposit-movement-obligation"
            error={errors.obligationId?.message}
          >
            <NativeSelect
              id="deposit-movement-obligation"
              aria-invalid={errors.obligationId !== undefined}
              aria-describedby={fieldErrorId("deposit-movement-obligation")}
              {...register("obligationId")}
            >
              <option value="">Choose arrears</option>
              {obligations.map((obligation) => {
                return (
                  <option key={obligation.id} value={obligation.id}>
                    {OBLIGATION_KIND_LABEL[obligation.kind] ?? obligation.kind} due{" "}
                    {obligation.dueOn} - Rs {format(stillOwedOnWire(obligation))}
                  </option>
                );
              })}
            </NativeSelect>
            {obligationsFrom !== undefined ? <MayBeOld reads={[obligationsFrom]} /> : null}
          </Field>
        ) : null}
        <Controller
          control={control}
          name="amountMinor"
          render={({ field }) => (
            <MoneyField label="Amount" valueMinor={field.value ?? null} onChange={field.onChange} />
          )}
        />
        <DateAndReasonFields
          occurredOn={occurredOn}
          onOccurredOnChange={(value) => {
            setValue("occurredOn", value);
          }}
          reason={reason}
          onReasonChange={(value) => {
            setValue("reason", value);
          }}
          today={today}
        />

        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button type="submit" size="cta" disabled={mutation.isPending || depositId === null}>
          Record movement
        </Button>
      </form>
    </Sheet>
  );
}
