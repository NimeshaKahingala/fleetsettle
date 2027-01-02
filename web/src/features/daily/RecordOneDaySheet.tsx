import { asBusinessDate, parse } from "@fleetsettle/shared";
import type { DayRecordResponse, UnconfirmedDayRecordRow } from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { Check, CircleAlert } from "lucide-react";
import { useState } from "react";
import { DayCard } from "../../components/DayCard.js";
import { Money } from "../../components/Money.js";
import { SyncChip } from "../../components/SyncChip.js";
import { Card } from "../../design/primitives/Card.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { cn } from "../../lib/cn.js";
import { formatDayDate } from "../../lib/formatDayDate.js";
import { rowButtonFocus } from "../../lib/rowButtonFocus.js";
import { scrollAboveFoot } from "../../lib/scrollAboveFoot.js";
import { dayKey, openRecord, type AnsweredDay } from "../home/earlierDays.js";
import { ConfirmDayCard } from "./ConfirmDayCard.js";
import { recordedStateLabel } from "./RecordedDaysCard.js";

export interface RecordOneDaySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dailyLeaseId: string;
  vehicleLabel: string;
  driverLabel: string;
  /** Every day of the group, answered or not, oldest first. */
  listed: UnconfirmedDayRecordRow[];
  /** The ones still waiting, with "Confirm all". */
  waiting: UnconfirmedDayRecordRow[];
  answered: AnsweredDay[];
  onSending: (day: UnconfirmedDayRecordRow) => unknown;
  onFailed: (day: UnconfirmedDayRecordRow, error: Error) => void;
  onRecorded: (day: UnconfirmedDayRecordRow, record: DayRecordResponse) => Promise<void>;
}

/** What a day's row says at its end: the amount while it waits, then what became of it. */
function DayStanding({
  day,
  isWaiting,
  answer,
}: Readonly<{
  day: UnconfirmedDayRecordRow;
  isWaiting: boolean;
  answer: AnsweredDay | undefined;
}>) {
  if (isWaiting) return <Money value={parse(day.expectedMinor)} />;
  if (answer?.status === "sending") return <SyncChip synced={false} />;
  if (answer?.status === "failed") {
    return (
      <span className="inline-flex items-center gap-1 text-body-sm text-critical-ink">
        <CircleAlert className="size-4 shrink-0" aria-hidden />
        {answer.inDoubt ? "May have been saved" : "Not saved"}
      </span>
    );
  }
  return (
    <span className="text-right text-body-sm text-ink-secondary">
      {answer?.record ? recordedStateLabel(answer.record.state) : "No longer waiting"}
    </span>
  );
}

/**
 * F-4.6 step 3 (GAP-398): one day of several, answered differently from the
 * rest. The days are a list, and the one chosen shows its own day card below.
 *
 * The day card is the sheet's `foot`, so nothing that changes above it moves it
 * (M-50): the list, the row that says it is old, or why a day was not saved. Its place is kept from the
 * start, so the sheet opens with no money button on it and a second tap on a
 * row lands on the row. An answered day keeps its row and its card, and the
 * sheet stays open: closing by itself would put Home's buttons under the finger.
 */
export function RecordOneDaySheet({
  open,
  onOpenChange,
  dailyLeaseId,
  vehicleLabel,
  driverLabel,
  listed,
  waiting,
  answered,
  onSending,
  onFailed,
  onRecorded,
}: Readonly<RecordOneDaySheetProps>) {
  const queryClient = useQueryClient();
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const chosen = listed.find((day) => dayKey(day) === chosenKey);
  const answerOf = (day: UnconfirmedDayRecordRow) =>
    answered.find((one) => dayKey(one.day) === dayKey(day));
  const chosenAnswer = chosen === undefined ? undefined : answerOf(chosen);
  const waitingKeys = new Set(waiting.map(dayKey));
  const listKey = ["day-record", "unconfirmed"];

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setChosenKey(null);
        onOpenChange(next);
      }}
      title="Record a day by itself"
      description={`${vehicleLabel} · ${driverLabel}`}
      showsFrom={[listKey, ["day-record", dailyLeaseId, chosen?.businessDate ?? null]]}
      onLetGo={() => {
        setChosenKey(null);
      }}
      foot={
        <div className="grid grid-cols-1">
          {/* Every day's card, unseen: room for the tallest, whichever is chosen. */}
          {listed.map((day) => (
            <div key={dayKey(day)} className="invisible col-start-1 row-start-1" aria-hidden>
              <DayCard
                vehicleLabel={vehicleLabel}
                dateLabel={formatDayDate(day.businessDate)}
                expectedFromLabel={`Expected from ${driverLabel}`}
                amountMinor={parse(day.expectedMinor)}
                elevated={false}
                onPaidInFull={noTap}
                onSomethingElse={noTap}
                onDidntRun={noTap}
              />
            </div>
          ))}
          <div className="col-start-1 row-start-1 grid grid-cols-1">
            {chosen === undefined ? (
              <Card className="flex items-center justify-center shadow-none">
                <p className="text-body-sm text-ink-secondary">Choose a day from the list.</p>
              </Card>
            ) : (
              <ConfirmDayCard
                key={dayKey(chosen)}
                dailyLeaseId={chosen.dailyLeaseId}
                vehicleLabel={vehicleLabel}
                driverLabel={driverLabel}
                dateLabel={formatDayDate(chosen.businessDate)}
                today={asBusinessDate(chosen.businessDate)}
                elevated={false}
                known={{
                  record: chosenAnswer?.record ?? openRecord(chosen),
                  at: queryClient.getQueryState(listKey)?.dataUpdatedAt ?? 0,
                }}
                onSending={() => onSending(chosen)}
                onFailed={(error) => {
                  onFailed(chosen, error);
                }}
                onRecorded={(record) => onRecorded(chosen, record)}
              />
            )}
          </div>
        </div>
      }
    >
      <ul aria-label="Days" data-view-fields className="flex flex-col gap-2 p-0.5">
        {listed.map((day) => {
          const isChosen = day === chosen;
          const problem = answerOf(day)?.problem;
          return (
            <li key={dayKey(day)}>
              <button
                type="button"
                aria-pressed={isChosen}
                onClick={() => {
                  setChosenKey(dayKey(day));
                }}
                className={cn(
                  "flex min-h-tap w-full flex-wrap items-center justify-between gap-x-3 rounded-sm border px-3 py-1 text-left text-body text-ink-primary active:bg-brand-wash",
                  isChosen ? "border-brand bg-brand-wash" : "border-line-hairline",
                  rowButtonFocus,
                )}
              >
                <span className="flex items-center gap-2">
                  <Check
                    className={cn("size-4 shrink-0 text-brand-ink", !isChosen && "invisible")}
                    aria-hidden
                  />
                  <span>
                    {formatDayDate(day.businessDate)}
                    <span className="sr-only">, {driverLabel}</span>
                  </span>
                </span>
                <DayStanding
                  day={day}
                  isWaiting={waitingKeys.has(dayKey(day))}
                  answer={answerOf(day)}
                />
              </button>
              {problem != null ? (
                // Here and not on the card, which it would make taller: its buttons would move.
                // Chosen or not: a tap on one day must not move the others.
                <p
                  ref={showReason}
                  role="alert"
                  className="px-3 pt-1 text-body-sm text-critical-ink"
                >
                  {formatDayDate(day.businessDate)}: {problem}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

const noTap = () => undefined;

/** As the answer comes: the chosen day with its reason under it, which can be out of sight. */
function showReason(reason: HTMLElement | null) {
  const day = reason?.parentElement;
  if (day?.querySelector("[aria-pressed=true]")) scrollAboveFoot(day);
}
