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
  cardRef?: React.Ref<HTMLDivElement>;
}

/**
 * M-50: "Confirm all" once it is recorded. It says what the server recorded,
 * never what was asked for, and has nothing to tap: it sits where a money
 * button was a moment ago, and a second tap there must do nothing.
 *
 * Its text must fit the height of the card it replaces at 320px, or it pushes
 * the next driver's button: two lines under the heading, no more.
 */
export function RecordedDaysCard({
  vehicleLabel,
  driverLabel,
  confirmed,
  minHeight,
  cardRef,
}: RecordedDaysCardProps) {
  // The server also answers for a day a trip had already paused. It was not recorded here.
  const recorded = confirmed.filter((day) => day.state !== "paused_for_trip");
  return (
    <Card ref={cardRef} className="flex flex-col gap-3" style={{ minHeight }}>
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-body text-ink-primary">
            {vehicleLabel} · {driverLabel}
          </p>
          <p className="text-body-sm text-ink-muted">
            {recorded.length === 0
              ? "No longer waiting"
              : `${recorded.length.toString()} ${recorded.length === 1 ? "day" : "days"} recorded`}
          </p>
        </div>
        {recorded.length > 0 ? (
          // Over the amount, not beside it: any wider and the name wraps where it did not before.
          <p className="text-right text-body-sm text-ink-secondary">
            Received{" "}
            <Money
              value={recorded.reduce((sum, day) => add(sum, parse(day.receivedMinor)), ZERO)}
              className="block text-title"
            />
          </p>
        ) : null}
      </div>
      {confirmed.length === 0 ? (
        // Someone else recorded them, a trip paused them, or this write landed
        // and its answer was lost. Nothing here can say which.
        <p className="text-body-sm text-ink-secondary">There is nothing left to record here.</p>
      ) : (
        <p className="flex items-start gap-2 text-body-sm text-ink-secondary">
          {recorded.length > 0 ? (
            <Check className="mt-0.5 size-4 shrink-0 text-good-ink" aria-hidden />
          ) : null}
          <span>{describeDays(confirmed)}</span>
        </p>
      )}
    </Card>
  );
}

/**
 * One state: which days. More than one, because a day was answered by itself
 * (GAP-398) or changed on another device: how many of each.
 */
function describeDays(days: DayRecordResponse[]): string {
  const labels = days.map((day) => recordedStateLabel(day.state));
  const [first = "", ...others] = new Set(labels);
  if (others.length === 0)
    return `${first} · ${describeDates(days.map((day) => day.businessDate))}`;
  return [first, ...others]
    .map((label) => `${label}: ${labels.filter((l) => l === label).length.toString()}`)
    .join(" · ");
}

/** In a list of days. "Paid in full" is the button's own name for the state a single day's card calls "Confirmed". */
export const recordedStateLabel = (state: DayRecordResponse["state"]): string =>
  state === "ran_paid_full" ? "Paid in full" : dayStateLabel(state);
