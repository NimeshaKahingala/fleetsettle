import { zodResolver } from "@hookform/resolvers/zod";
import { toWire, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type {
  releaseDepositRequestSchema,
  ReleaseDepositResponse,
} from "@fleetsettle/shared/schemas";
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { DateAndReasonFields } from "../../components/DateAndReasonFields.js";
import { Money } from "../../components/Money.js";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { Card } from "../../design/primitives/Card.js";
import { Label } from "../../design/primitives/Label.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { cn } from "../../lib/cn.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { MayBeOld } from "../../components/MayBeOld.js";
import { useRequestKey } from "../../lib/useRequestKey.js";

export interface ReleaseDepositSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  depositId: string;
  heldMinor: Minor;
  /** The read that figure comes from. It is only shown: a refund sends no amount (M-28). */
  heldFrom?: QueryKey;
  today: BusinessDate;
  /**
   * GAP-231 review (B1): a `held` deposit on a lease already closed out — a
   * closure refund or retain voided afterwards — is settled through closure's
   * own `POST /api/lease/{id}/settle-deposit`, which accepts any lease past
   * step 1. Given, this sheet posts there; absent, to the release endpoint
   * for a deposit on hold (F-2.7). Same refund-or-retain choice either way.
   */
  settleThroughLeaseId?: string;
  /** Where the rest is left after a partial retain, in the words of the screen that opened this. */
  retainHint?: string;
}

/**
 * GAP-230/F-2.7: only "refund" and "retain" are offered here — the same
 * subset `CloseLeaseScreen`'s own step 3 exposes (its own `depositAction`
 * never includes "apply" either). "apply" stays a backend-only capability
 * on this endpoint too, consistent with that precedent rather than a new
 * one; nothing has asked for an obligation picker on this screen.
 */
const releaseDepositFormSchema = z
  .object({
    action: z.enum(["refund", "retain"]),
    amountMinor: z.custom<Minor>((v) => typeof v === "bigint" && v > 0n).optional(),
    occurredOn: z.custom<BusinessDate>((v) => typeof v === "string"),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.action !== "retain" || v.amountMinor !== undefined, {
    path: ["amountMinor"],
    message: "Amount to retain is required",
  });
type ReleaseDepositFormValues = z.infer<typeof releaseDepositFormSchema>;

type ReleaseDepositWireRequest = z.input<typeof releaseDepositRequestSchema>;

/** The same two-state toggle chip `CloseLeaseScreen`'s own deposit step already draws — kept local rather than shared, matching that precedent. */
function chipClass(selected: boolean): string {
  return cn(
    "min-h-tap rounded-sm border px-3 text-body",
    selected
      ? "border-brand bg-brand-wash text-brand-ink"
      : "border-transparent bg-surface-sunken text-ink-primary",
  );
}

/**
 * GAP-230/F-2.7: the one operation that can move money out of a `hold_window`
 * deposit — the owner's own answer, 13 Sept 2026, on where it lives:
 * `DepositReleasesScreen`, not the party's own detail screen. "Retain" needs
 * only a reason, never a linked charge (the owner's second answer) — this
 * form never asks for one. Early release is allowed (the third answer):
 * nothing here checks the deposit's own release date.
 *
 * GAP-232: **retaining part leaves the rest held.** The deposit stays in its
 * hold with whatever was not retained, so once this sheet closes the row is
 * still on `DepositReleasesScreen` showing the new, smaller figure, and its
 * own "Release" button refunds (or retains) the rest. Only retaining exactly
 * what is held settles the deposit. The button says "Retain this amount" and
 * nothing more — it never promised a release of the rest (code-review, 14
 * Sept 2026), and with this fix it does not need to: the rest is not lost,
 * it is simply still there to release.
 */
export function ReleaseDepositSheet({
  open,
  onOpenChange,
  depositId,
  heldMinor,
  heldFrom,
  today: todayNow,
  settleThroughLeaseId,
  retainHint = "Anything you don't retain stays held, and stays on this list to refund.",
}: Readonly<ReleaseDepositSheetProps>) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const requestKey = useRequestKey(open);
  const {
    control,
    formState: { errors },
    handleSubmit,
    reset,
    setValue,
    watch,
  } = useForm<ReleaseDepositFormValues>({
    resolver: zodResolver(releaseDepositFormSchema),
    defaultValues: { action: "refund", occurredOn: today, reason: "" },
  });
  const action = watch("action");
  const occurredOn = watch("occurredOn");
  const reason = watch("reason") ?? "";

  useEffect(() => {
    if (open) reset({ action: "refund", occurredOn: today, reason: "" });
  }, [open, reset, today]);

  const mutation = useEntryMutation(open, {
    entry: "release-deposit",
    sameEntry: true,
    mutationFn: ({ path, body }: HeldRequest) => api.post<ReleaseDepositResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["home", "deposit-releases"] });
      // GAP-231: the customer screen lists the same deposit, and the cash
      // position counts it.
      void queryClient.invalidateQueries({ queryKey: ["customer"] });
      void queryClient.invalidateQueries({ queryKey: ["reports"] });
      if (onScreen) onOpenChange(false);
    },
  });

  // GAP-279: the whole request is fixed here, at the tap (see `useRequestKey`).
  function save(values: ReleaseDepositFormValues) {
    const reason = values.reason?.trim();
    const path =
      settleThroughLeaseId !== undefined
        ? `/api/lease/${settleThroughLeaseId}/settle-deposit`
        : `/api/deposit/${depositId}/release`;
    mutation.mutate({
      path: path,
      body: {
        action: values.action,
        ...(values.action === "retain" && values.amountMinor !== undefined
          ? { amountMinor: toWire(values.amountMinor) }
          : {}),
        occurredOn: values.occurredOn,
        ...(reason !== undefined && reason !== "" ? { reason } : {}),
        requestKey: requestKey(),
      } satisfies ReleaseDepositWireRequest,
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Release this deposit">
      <form className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(save)(e)}>
        <LastEntryNote mutation={mutation} />
        <Card className="flex items-center justify-between gap-4">
          <p className="text-body text-ink-primary">Currently held</p>
          <Money value={heldMinor} />
        </Card>
        {heldFrom !== undefined ? <MayBeOld reads={[heldFrom]} /> : null}

        <div className="flex flex-col gap-2">
          <Label>Action</Label>
          <Controller
            control={control}
            name="action"
            render={({ field }) => (
              <div className="flex gap-2">
                <button
                  type="button"
                  aria-pressed={field.value === "refund"}
                  onClick={() => {
                    field.onChange("refund");
                  }}
                  className={cn(chipClass(field.value === "refund"), "flex-1")}
                >
                  Refund
                </button>
                <button
                  type="button"
                  aria-pressed={field.value === "retain"}
                  onClick={() => {
                    field.onChange("retain");
                  }}
                  className={cn(chipClass(field.value === "retain"), "flex-1")}
                >
                  Retain
                </button>
              </div>
            )}
          />
        </div>

        {action === "retain" ? (
          <div className="flex flex-col gap-1">
            <Controller
              control={control}
              name="amountMinor"
              render={({ field }) => (
                <MoneyField
                  label="Amount to retain"
                  valueMinor={field.value ?? null}
                  onChange={field.onChange}
                />
              )}
            />
            {errors.amountMinor ? (
              <p className="text-body-sm text-critical-ink">{errors.amountMinor.message}</p>
            ) : null}
            <p className="text-body-sm text-ink-muted">{retainHint}</p>
          </div>
        ) : null}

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
        <Button type="submit" size="cta" disabled={mutation.isPending}>
          {action === "refund" ? "Refund the deposit" : "Retain this amount"}
        </Button>
      </form>
    </Sheet>
  );
}
