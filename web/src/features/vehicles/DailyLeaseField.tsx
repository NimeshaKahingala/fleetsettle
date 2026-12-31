import type { VehicleDailyLeaseHistoryRow } from "@fleetsettle/shared/schemas";
import { DateField } from "../../components/DateField.js";
import { EntityPicker } from "../../components/EntityPicker.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Button } from "../../design/primitives/Button.js";
import { formatShortDate } from "../../lib/formatShortDate.js";
import { MayBeOld } from "../../components/MayBeOld.js";
import {
  dailyLeaseDates,
  dailyLeasesKey,
  type DailyLeaseEntry,
  type DateProblem,
} from "./dailyLeaseChoice.js";

/**
 * GAP-323: names the daily lease a sheet is about to change, by its driver and
 * its dates. With one running and others agreed ahead, "Change" picks another;
 * with none running and more than one ahead, it asks.
 */
export function DailyLeaseField({
  entry: { reading, options, dailyLease, running, choose, today },
  vehicleId,
}: {
  entry: DailyLeaseEntry;
  vehicleId: string;
}) {
  if (reading.kind === "error") {
    return (
      <QueryStateFailure
        error={reading.error}
        retry={reading.retry}
        of="this vehicle's daily leases"
      />
    );
  }
  if (reading.kind === "offline") {
    return (
      <p className="text-body-sm text-ink-secondary">
        There is no connection. This vehicle's daily leases will load when it is back.
      </p>
    );
  }
  if (reading.kind !== "ready") return <p className="text-body text-ink-muted">Loading…</p>;
  if (options.length === 0) {
    return (
      <p className="text-body-sm text-ink-secondary">
        This vehicle has no daily lease running or agreed.
      </p>
    );
  }

  const dates = dailyLease !== undefined ? dailyLeaseDates(dailyLease, today) : "";
  // The driver alone does not tell two of the same driver's apart.
  const old = <MayBeOld reads={[dailyLeasesKey(vehicleId)]} />;
  const spoken = dates.charAt(0).toLowerCase() + dates.slice(1);
  const picker = {
    label: "Daily lease",
    options: options.map((row) => ({
      id: row.id,
      label: row.driverName,
      sublabel: dailyLeaseDates(row, today),
    })),
    value: dailyLease !== undefined ? { id: dailyLease.id, label: dailyLease.driverName } : null,
    onChange: ({ id }: { id: string }) => choose(id),
  };

  if (dailyLease !== undefined && (running || options.length === 1)) {
    return (
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-label font-medium text-ink-secondary">Daily lease</p>
          <p className="break-words text-body text-ink-primary">{dailyLease.driverName}</p>
          <p className="text-body-sm text-ink-secondary">{dates}</p>
          {old}
        </div>
        {options.length > 1 ? (
          <EntityPicker
            {...picker}
            trigger={(openPicker) => (
              <Button
                type="button"
                variant="outline"
                aria-label={`Change. Daily lease: ${dailyLease.driverName}, ${spoken}`}
                onClick={openPicker}
              >
                Change
              </Button>
            )}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <EntityPicker {...picker} valueDetail={spoken} />
      <p className="text-body-sm text-ink-secondary">
        {dailyLease !== undefined
          ? dates
          : `This vehicle has ${options.length.toString()} daily leases agreed and none running. Choose which one.`}
      </p>
      {old}
    </div>
  );
}

/**
 * The date a change takes effect, held to the days of the daily lease it is
 * for. `says` is the sheet's own reason for a date that cannot be saved; one
 * after the last day reads the same on every sheet that does not give its own.
 */
export function DailyLeaseDateField({
  label,
  entry: { reading, dailyLease, date, dateUnset, setDate, problem, today },
  says,
  note,
}: {
  label: string;
  entry: DailyLeaseEntry;
  says: (problem: DateProblem, row: VehicleDailyLeaseHistoryRow) => string | undefined;
  /** What saving this date leaves as it was, when that needs saying. */
  note?: string | undefined;
}) {
  // It would change by itself once the list is there.
  if (reading.kind !== "ready") return null;
  const why =
    problem === null || dailyLease === undefined
      ? undefined
      : (says(problem, dailyLease) ??
        `This daily lease's last day is ${formatShortDate(dailyLease.effectiveTo ?? date)}. Choose that day or an earlier one.`);
  if (problem === "none") return <p className="text-body-sm text-critical-ink">{why}</p>;
  return (
    <>
      <DateField label={label} today={today} value={dateUnset ? null : date} onChange={setDate} />
      {why !== undefined ? (
        <p className="text-body-sm text-critical-ink">{why}</p>
      ) : note !== undefined ? (
        <p className="text-body-sm text-ink-secondary">{note}</p>
      ) : null}
    </>
  );
}
