import { EntityPicker } from "../../components/EntityPicker.js";
import { dailyLeaseDates, type DailyLeaseChoice } from "./dailyLeaseChoice.js";

/**
 * GAP-323: names the daily lease a sheet is about to change, by its driver and
 * its dates. Only words when there is one; a picker when there is a choice.
 */
export function DailyLeaseField({
  choice: { options, dailyLease, choose, today },
}: {
  choice: DailyLeaseChoice;
}) {
  if (options.length === 0) {
    return (
      <p className="text-body-sm text-ink-secondary">
        This vehicle has no daily lease running or agreed.
      </p>
    );
  }

  const dates =
    dailyLease !== undefined ? (
      <p className="text-body-sm text-ink-secondary">{dailyLeaseDates(dailyLease, today)}</p>
    ) : null;

  if (options.length === 1) {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-label font-medium text-ink-secondary">Daily lease</p>
        <p className="break-words text-body text-ink-primary">{dailyLease?.driverName}</p>
        {dates}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <EntityPicker
        label="Daily lease"
        options={options.map((row) => ({
          id: row.id,
          label: row.driverName,
          sublabel: dailyLeaseDates(row, today),
        }))}
        value={
          dailyLease !== undefined ? { id: dailyLease.id, label: dailyLease.driverName } : null
        }
        onChange={({ id }) => choose(id)}
      />
      {dates ?? (
        <p className="text-body-sm text-ink-secondary">
          This vehicle has {options.length} daily leases running or agreed. Choose which one.
        </p>
      )}
    </div>
  );
}
