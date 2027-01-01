import type { BusinessDate, Minor } from "@fleetsettle/shared";
import { addDays, asBusinessDate, toWire } from "@fleetsettle/shared";
import type {
  DailyLeaseRateResponse,
  VehicleDailyLeaseHistoryRow,
} from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { MoneyField } from "../../components/MoneyField.js";
import { Button } from "../../design/primitives/Button.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { formatShortDate } from "../../lib/formatShortDate.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { agreedAmounts } from "./dailyLeaseAmounts.js";
import { DailyLeaseDateField, DailyLeaseField } from "./DailyLeaseField.js";
import {
  READY,
  useDailyLeaseEntry,
  type DateProblem,
  type Reading,
  type SavableDays,
} from "./dailyLeaseChoice.js";

export interface ChangeDailyLeaseRateSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  /** Every daily lease of the vehicle; the sheet names the one it changes, or asks (GAP-323). */
  dailyLeases: VehicleDailyLeaseHistoryRow[];
  reading?: Reading;
  today: BusinessDate;
}

const newestAmountFrom = (row: VehicleDailyLeaseHistoryRow): string =>
  agreedAmounts(row).reduce(
    (newest, agreed) => (agreed.effectiveFrom > newest ? agreed.effectiveFrom : newest),
    row.effectiveFrom,
  );

/** From the day after the newest amount agreed starts (GAP-322). */
const daysOf = (row: VehicleDailyLeaseHistoryRow): SavableDays => ({
  first: addDays(asBusinessDate(newestAmountFrom(row)), 1),
  last: row.effectiveTo !== null ? asBusinessDate(row.effectiveTo) : null,
});

function says(problem: DateProblem, row: VehicleDailyLeaseHistoryRow): string | undefined {
  if (problem === "none") {
    return `The amount for its last day, ${formatShortDate(row.effectiveTo ?? "")}, is already agreed, so there is no later day to change it from.`;
  }
  return problem === "early"
    ? `An amount is already agreed from ${formatShortDate(newestAmountFrom(row))}. Choose a later date.`
    : undefined;
}

/**
 * F-4.3/UC-32/GAP-2: "adjust the amount, and change it going forward" —
 * `effectiveFrom` defaults to today but is editable, not hard-coded, since a
 * catch-up week's own rate change usually took effect days ago. Past days
 * keep their own figure server-side; this form has no separate control for
 * that, it is simply what the write does.
 */
export function ChangeDailyLeaseRateSheet({
  open,
  onOpenChange,
  vehicleId,
  dailyLeases,
  reading = READY,
  today: todayNow,
}: ChangeDailyLeaseRateSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const [dailyLeaseAmountMinor, setDailyLeaseAmountMinor] = useState<Minor | null>(null);
  const entry = useDailyLeaseEntry(open, today, { dailyLeases }, reading, daysOf);
  const { dailyLease } = entry;

  useEffect(() => {
    if (!open) return;
    setDailyLeaseAmountMinor(null);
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
        effectiveFrom: entry.date,
      },
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Change the daily lease amount">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (dailyLease !== undefined && entry.ready && dailyLeaseAmountMinor !== null) {
            save(dailyLease.id, dailyLeaseAmountMinor);
          }
        }}
      >
        <LastEntryNote mutation={mutation} />
        <DailyLeaseField entry={entry} vehicleId={vehicleId} />
        {entry.nothing ? null : (
          <>
            <MoneyField
              label="New daily lease amount"
              valueMinor={dailyLeaseAmountMinor}
              onChange={setDailyLeaseAmountMinor}
            />
            <DailyLeaseDateField
              label="Effective from"
              entry={entry}
              says={says}
              note={
                entry.notBegun
                  ? "Days before this date keep the daily lease amount already agreed."
                  : undefined
              }
            />
          </>
        )}
        {mutation.isError ? (
          <p className="text-body-sm text-critical-ink">{mutation.error.message}</p>
        ) : null}
        <Button
          type="submit"
          size="cta"
          disabled={!entry.ready || dailyLeaseAmountMinor === null || mutation.isPending}
        >
          Change the daily lease amount
        </Button>
      </form>
    </Sheet>
  );
}
