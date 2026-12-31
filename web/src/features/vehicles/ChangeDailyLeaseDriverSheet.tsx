import { addDays, asBusinessDate, type BusinessDate } from "@fleetsettle/shared";
import type {
  ChangeDailyLeaseDriverRequest,
  DailyLeaseResponse,
  DriverResponse,
  VehicleDailyLeaseHistoryRow,
} from "@fleetsettle/shared/schemas";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { EntityPicker, type EntityOption } from "../../components/EntityPicker.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Button } from "../../design/primitives/Button.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { formatShortDate } from "../../lib/formatShortDate.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { CreateDriverForm } from "../people/CreateDriverForm.js";
import { useDateAtOpening } from "../../lib/useBusinessToday.js";
import { LastEntryNote } from "../../components/LastEntryNote.js";
import { useEntryMutation, type HeldRequest } from "../../lib/useEntryMutation.js";
import { DailyLeaseDateField, DailyLeaseField } from "./DailyLeaseField.js";
import {
  READY,
  useDailyLeaseEntry,
  type DateProblem,
  type Reading,
  type SavableDays,
} from "./dailyLeaseChoice.js";

export interface ChangeDailyLeaseDriverSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vehicleId: string;
  /** Every daily lease of the vehicle; the sheet names the one it changes, or asks (GAP-323). */
  dailyLeases: VehicleDailyLeaseHistoryRow[];
  reading?: Reading;
  today: BusinessDate;
}

/** From its second day: the first belongs to the driver it was agreed with. */
const daysOf = (row: VehicleDailyLeaseHistoryRow): SavableDays => ({
  first: addDays(asBusinessDate(row.effectiveFrom), 1),
  last: row.effectiveTo !== null ? asBusinessDate(row.effectiveTo) : null,
});

function says(problem: DateProblem, row: VehicleDailyLeaseHistoryRow): string | undefined {
  const start = formatShortDate(row.effectiveFrom);
  if (problem === "none") {
    return `This daily lease lasts one day, ${start}, so there is no later day to change the driver from.`;
  }
  return problem === "early"
    ? `This daily lease starts on ${start}. A new driver can take over from the day after.`
    : undefined;
}

/**
 * F-4.7/UC-36/GAP-62: close the daily-lease row and open the replacement with
 * the new driver from an effective date.
 */
export function ChangeDailyLeaseDriverSheet({
  open,
  onOpenChange,
  vehicleId,
  dailyLeases,
  reading = READY,
  today: todayNow,
}: ChangeDailyLeaseDriverSheetProps) {
  const today = useDateAtOpening(open, todayNow);
  const api = useApi();
  const queryClient = useQueryClient();
  const entry = useDailyLeaseEntry(open, today, { dailyLeases }, reading, daysOf);
  const { dailyLease } = entry;
  const [pickedDriver, setDriver] = useState<EntityOption | null>(null);
  // Chosen before the daily lease was: its own driver is not a change.
  const driver = pickedDriver?.id === dailyLease?.driverId ? null : pickedDriver;
  const [addDriverOpen, setAddDriverOpen] = useState(false);

  const driversQuery = useQuery({
    queryKey: ["drivers"],
    queryFn: () => api.get<DriverResponse[]>("/api/driver"),
    enabled: open,
  });
  const driversState = useQueryState(driversQuery);
  const driverOptions: EntityOption[] = (driversQuery.data ?? [])
    .filter((row) => row.id !== dailyLease?.driverId)
    .map((row) => ({
      id: row.id,
      label: row.name,
      ...(row.mobile !== null ? { sublabel: row.mobile } : {}),
    }));

  useEffect(() => {
    if (!open) return;
    setDriver(null);
    setAddDriverOpen(false);
  }, [open, today]);

  const mutation = useEntryMutation(open, {
    entry: "change-daily-lease-driver",
    mutationFn: ({ path, body }: HeldRequest) => api.post<DailyLeaseResponse>(path, body),
    onSuccess: (_saved, _request, onScreen) => {
      void queryClient.invalidateQueries({ queryKey: ["vehicle", vehicleId, "daily-lease"] });
      void queryClient.invalidateQueries({ queryKey: ["daily-lease"] });
      if (onScreen) onOpenChange(false);
    },
  });

  // M-61: the whole request is fixed here, at the tap.
  function save(dailyLeaseId: string, body: ChangeDailyLeaseDriverRequest) {
    mutation.mutate({ path: `/api/daily-lease/${dailyLeaseId}/change-driver`, body });
  }

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange} title="Change driver">
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (dailyLease !== undefined && entry.ready && driver !== null) {
              save(dailyLease.id, { driverId: driver.id, effectiveFrom: entry.date });
            }
          }}
        >
          <LastEntryNote mutation={mutation} />
          <DailyLeaseField entry={entry} vehicleId={vehicleId} />
          {entry.nothing ? null : (
            <>
              {driversState.kind === "error" ? (
                <QueryStateFailure
                  error={driversState.error}
                  retry={driversState.retry}
                  of="the driver list"
                />
              ) : null}
              <EntityPicker
                label="Driver"
                options={driverOptions}
                value={driver}
                onChange={setDriver}
                onAddNew={() => setAddDriverOpen(true)}
                addNewLabel="Add a new driver"
                pending={driversState.kind !== "ready" && driversState.kind !== "error"}
              />
              {driversState.kind === "ready" && driverOptions.length === 0 ? (
                <p className="text-body-sm text-ink-secondary">No other drivers yet.</p>
              ) : null}
              <DailyLeaseDateField
                label="Effective from"
                entry={entry}
                says={says}
                note={
                  entry.notBegun && dailyLease !== undefined
                    ? `Days before this date stay with ${dailyLease.driverName}.`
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
            disabled={!entry.ready || driver === null || mutation.isPending}
          >
            Change driver
          </Button>
        </form>
      </Sheet>
      <Sheet open={addDriverOpen} onOpenChange={setAddDriverOpen} title="Add a driver">
        <CreateDriverForm
          onCreated={(created) => {
            setDriver({ id: created.id, label: created.name });
            setAddDriverOpen(false);
          }}
        />
      </Sheet>
    </>
  );
}
