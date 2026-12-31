import type { BusinessDate, Minor } from "@fleetsettle/shared";
import { addDays, asBusinessDate, toWire } from "@fleetsettle/shared";
import type {
  DailyLeaseRateResponse,
  VehicleDailyLeaseHistoryRow,
} from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "../../components/DateField.js";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { agreedAmounts } from "./dailyLeaseAmounts.js";
import { DailyLeaseField } from "./DailyLeaseField.js";
import { useDailyLeaseChoice } from "./dailyLeaseChoice.js";

export interface ChangeDailyLeaseRateSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  /** Every daily lease of the vehicle; the sheet names the one it changes, or asks (GAP-323). */
  dailyLeases: VehicleDailyLeaseHistoryRow[];
  today: BusinessDate;
}

/**
 * F-4.3/UC-32/GAP-2: "adjust the amount, and change it going forward" —
 * `effectiveFrom` defaults to today but is editable, not hard-coded, since a
 * catch-up week's own rate change usually took effect days ago. Past days
 * keep their own figure server-side; this form has no separate control for
 * that, it is simply what the write does. On a daily lease that has not begun
 * the date starts at the day after its newest amount does, the earliest the
 * server takes.
 */
export function ChangeDailyLeaseRateSheet({
  open,
  onOpenChange,
  vehicleId,
  dailyLeases,
  today: todayNow,
}: ChangeDailyLeaseRateSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const [dailyLeaseAmountMinor, setDailyLeaseAmountMinor] = useState<Minor | null>(null);
  const choice = useDailyLeaseChoice(open, dailyLeases, today);
  const { dailyLease } = choice;
  const notBegun = dailyLease !== undefined && dailyLease.effectiveFrom > today;
  // Null until the person sets it, so it follows the daily lease chosen.
  const [pickedDate, setEffectiveFrom] = useState<BusinessDate | null>(null);
  const effectiveFrom =
    pickedDate ??
    (notBegun
      ? addDays(
          asBusinessDate(
            agreedAmounts(dailyLease).reduce(
              (newest, agreed) => (agreed.effectiveFrom > newest ? agreed.effectiveFrom : newest),
              dailyLease.effectiveFrom,
            ),
          ),
          1,
        )
      : today);

  useEffect(() => {
    if (!open) return;
    setDailyLeaseAmountMinor(null);
    setEffectiveFrom(null);
  }, [open]);

  const mutation = useEntryMutation(open, {
    entry: "change-daily-lease-amount",
    mutationFn: ({ path, body }: HeldRequest) => api.post<DailyLeaseRateResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["vehicle", vehicleId, "daily-lease"] });
      void queryClient.invalidateQueries({ queryKey: ["daily-lease"] });
      if (onScreen) onOpenChange(false);
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save(dailyLeaseId: string, amountMinor: Minor) {
    mutation.mutate({
      path: `/api/daily-lease/${dailyLeaseId}/rate`,
      body: {
        dailyLeaseAmountMinor: toWire(amountMinor),
        effectiveFrom,
      },
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Change the daily lease amount">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (dailyLease !== undefined && dailyLeaseAmountMinor !== null) {
            save(dailyLease.id, dailyLeaseAmountMinor);
          }
        }}
      >
        <LastEntryNote mutation={mutation} />
        <DailyLeaseField choice={choice} />
        <MoneyField
          label="New daily lease amount"
          valueMinor={dailyLeaseAmountMinor}
          onChange={setDailyLeaseAmountMinor}
        />
        <DateField
          label="Effective from"
          today={today}
          value={effectiveFrom}
          onChange={setEffectiveFrom}
        />
        {notBegun ? (
          <p className="text-body-sm text-ink-secondary">
            Days before this date keep the daily lease amount already agreed.
          </p>
        ) : null}

        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button
          type="submit"
          size="cta"
          disabled={
            dailyLease === undefined || dailyLeaseAmountMinor === null || mutation.isPending
          }
        >
          Change the daily lease amount
        </Button>
      </form>
    </Sheet>
  );
}
