import { add, parse, ZERO } from "@fleetsettle/shared";
import type { DayRecordResponse } from "@fleetsettle/shared/schemas";
import { Check } from "lucide-react";
import { Money } from "../../components/Money.js";
import { Card } from "../../design/primitives/Card.js";
import { dayStateLabel } from "../../lib/dayStateLabel.js";
import { describeDates } from "../../lib/describeDates.js";

export interface RecordedDaysCardProps {
  vehicleLabel: string;
  driverLabel: string;
  /** The days as the server recorded them. Empty when none of them was still waiting when it was asked. */
  confirmed: DayRecordResponse[];
  /** The height of the `ConfirmWeekGroupCard` this stands in for, in CSS px. */
  minHeight: number;
}

/**
 * M-50: "Confirm all" once it is recorded. It says what the server recorded,
 * never what was asked for, and has nothing to tap: it sits where a money
 * button was a moment ago, and a second tap there must do nothing.
 */
export function RecordedDaysCard({
  vehicleLabel,
  driverLabel,
  confirmed,
  minHeight,
}: RecordedDaysCardProps) {
  const labels = [...new Set(confirmed.map((day) => stateWords(day.state)))];
  return (
    <Card className="flex flex-col gap-3" style={{ minHeight }}>
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-body text-ink-primary">
            {vehicleLabel} · {driverLabel}
          </p>
          <p className="text-body-sm text-ink-muted">
            {confirmed.length === 0
              ? "No longer waiting"
              : `${confirmed.length.toString()} ${confirmed.length === 1 ? "day" : "days"} recorded`}
          </p>
        </div>
        {confirmed.length > 0 ? (
          <Money
            value={confirmed.reduce((sum, day) => add(sum, parse(day.receivedMinor)), ZERO)}
            className="text-title"
          />
        ) : null}
      </div>
      {confirmed.length === 0 ? (
        <p className="text-body-sm text-ink-secondary">These days were already recorded.</p>
      ) : null}
      {labels.map((label) => (
        <p key={label} className="flex items-start gap-2 text-body-sm text-ink-secondary">
          <Check className="mt-0.5 size-4 shrink-0 text-good-ink" aria-hidden />
          <span>
            {label} ·{" "}
            {describeDates(
              confirmed
                .filter((day) => stateWords(day.state) === label)
                .map((day) => day.businessDate),
            )}
          </span>
        </p>
      ))}
    </Card>
  );
}

/** "Paid in full" is the button's own name for the state a single day's card calls "Confirmed". */
const stateWords = (state: DayRecordResponse["state"]): string =>
  state === "ran_paid_full" ? "Paid in full" : dayStateLabel(state);
