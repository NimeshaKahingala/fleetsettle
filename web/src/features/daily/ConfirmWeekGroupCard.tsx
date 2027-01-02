import { add, parse, ZERO } from "@fleetsettle/shared";
import type {
  ConfirmDaysBulkResponse,
  DayRecordResponse,
  UnconfirmedDayRecordRow,
} from "@fleetsettle/shared/schemas";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useRef } from "react";
import { Money } from "../../components/Money.js";
import { SyncChip } from "../../components/SyncChip.js";
import { Button } from "../../design/primitives/Button.js";
import { Card } from "../../design/primitives/Card.js";
import { useApi } from "../../lib/ApiContext.js";
import { cn } from "../../lib/cn.js";
import { useKeptMutation } from "../../lib/useKeptMutation.js";
import { writeErrorMessage } from "../../lib/writeErrorMessage.js";
import { isSettled, type AnsweredDay, type GroupCard } from "../home/earlierDays.js";
import { RecordedDaysCard } from "./RecordedDaysCard.js";
import { RecordOneDaySheet } from "./RecordOneDaySheet.js";

/** What is done with one day of the group from its sheet (GAP-398). */
export interface OneDayHandlers {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `height` is this card's, as for `onSending`. */
  onSending: (day: UnconfirmedDayRecordRow, height: number) => unknown;
  onFailed: (day: UnconfirmedDayRecordRow, error: Error) => void;
  onRecorded: (day: UnconfirmedDayRecordRow, record: DayRecordResponse) => Promise<void>;
}

export interface ConfirmWeekGroupCardProps {
  dailyLeaseId: string;
  vehicleLabel: string;
  driverLabel: string;
  /**
   * `days` are what "Confirm all" counts and sends, oldest first. While
   * `waitsFor` is not yet saved there is no such button here (M-50).
   */
  group: Pick<GroupCard, "days" | "answered" | "listed" | "waitsFor" | "height">;
  oneDay: OneDayHandlers;
  /**
   * M-50: Home keeps this card's place, at this height in CSS px, from the tap
   * on. What this returns stays with the write, for a Home that is opened
   * again before the answer.
   */
  onSending?: (height: number) => unknown;
  onFailed?: (error: Error) => void;
  onRecorded?: (recorded: ConfirmDaysBulkResponse) => Promise<void>;
}

function formatShortDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

/** Two lines whatever it says: a card a line shorter for one day less would move its buttons (M-50). */
function WaitingWords({ days }: Readonly<{ days: UnconfirmedDayRecordRow[] }>) {
  const [oldest] = days;
  const date = oldest === undefined ? "" : formatShortDate(oldest.businessDate);
  const count = days.length === 1 ? "1 day waiting, " : `${days.length.toString()} days waiting, `;
  return (
    <p className="text-body-sm text-ink-muted">
      <span className="block">{oldest === undefined ? "No other days waiting" : count}</span>
      <span className="block min-h-[1lh]">{days.length > 1 ? `oldest ${date}` : date}</span>
    </p>
  );
}

function confirmWords(days: UnconfirmedDayRecordRow[]): string {
  const [oldest] = days;
  return oldest !== undefined && days.length === 1
    ? `Confirm ${formatShortDate(oldest.businessDate)} at expected amount`
    : `Confirm all ${days.length.toString()} at expected amount`;
}

/** What holds back "Confirm all". Two lines at most at 320px: why a day was not saved is in the sheet, which has room for it. */
function waitWords(date: string, answer: AnsweredDay | undefined, others: boolean): string {
  const day = formatShortDate(date);
  if (answer?.status === "failed") {
    return answer.inDoubt
      ? `${day} may have been saved. Open it to check.`
      : `${day} was not saved. Open it to see why.`;
  }
  return others ? `${day} has to be saved first` : `${day} is still to be saved`;
}

/**
 * In place of "Confirm all" while a day answered by itself is not saved. Over
 * an unseen copy of the button's words, which can take two lines: the card
 * must be no shorter without the button, and no taller when the day is refused.
 */
function WaitsForOneDay({
  words,
  label,
  isProblem,
}: Readonly<{ words: string; label: string; isProblem: boolean }>) {
  return (
    <div className="grid min-h-12 items-center">
      <span className="invisible col-start-1 row-start-1 px-4 text-body font-medium" aria-hidden>
        {label}
      </span>
      <p
        {...(isProblem ? { role: "alert" } : {})}
        className={cn(
          "col-start-1 row-start-1 text-body-sm",
          isProblem ? "text-critical-ink" : "text-ink-secondary",
        )}
      >
        {words}
      </p>
    </div>
  );
}

/**
 * F-4.6/UC-38/GAP-2: "the stack shows every open day, oldest first …
 * Confirm all — one action." Offered instead of `ConfirmDayCard` whenever
 * one lease has two or more days waiting — a single day is already a
 * one-tap `paid_in_full` away via its own card, so a bulk action would only
 * duplicate it. The card has the count and the total; the days themselves are
 * one tap away, in the sheet where one of them can be answered differently
 * (F-4.6 step 3, GAP-398). It then leaves the count, the total and the request.
 */
export function ConfirmWeekGroupCard({
  dailyLeaseId,
  vehicleLabel,
  driverLabel,
  group: { days, answered, listed, waitsFor, height: keptHeight },
  oneDay,
  onSending,
  onFailed,
  onRecorded,
}: Readonly<ConfirmWeekGroupCardProps>) {
  const api = useApi();
  const queryClient = useQueryClient();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const whose = useId();
  const heightNow = () => cardRef.current?.getBoundingClientRect().height ?? keptHeight;

  const mutation = useKeptMutation({
    mutationKey: ["confirm-days", dailyLeaseId],
    // GAP-262: the days are what was tapped, so they travel with the write and
    // are never read from `days` here. A write queued while offline runs this
    // function as last rendered, by when the list can hold a day nobody saw.
    mutationFn: (dates: string[]) =>
      api.post<ConfirmDaysBulkResponse>(`/api/day-record/${dailyLeaseId}/confirm-week`, { dates }),
    onMutate: () => {
      const height = heightNow();
      return { height, held: onSending?.(height) };
    },
    onError: (error) => {
      onFailed?.(error);
    },
    onSuccess: async (recorded) => {
      await onRecorded?.(recorded);
      void queryClient.invalidateQueries({ queryKey: ["day-record", "unconfirmed"] });
    },
  });

  const sheet = (
    <RecordOneDaySheet
      open={oneDay.open}
      onOpenChange={oneDay.onOpenChange}
      dailyLeaseId={dailyLeaseId}
      vehicleLabel={vehicleLabel}
      driverLabel={driverLabel}
      listed={listed}
      waiting={days}
      answered={answered}
      onSending={(day) => oneDay.onSending(day, heightNow())}
      onFailed={oneDay.onFailed}
      onRecorded={oneDay.onRecorded}
    />
  );

  if (days.length === 0 && answered.every(isSettled)) {
    // The sheet stays: it is where the last of them was just recorded.
    return (
      <>
        <RecordedDaysCard
          vehicleLabel={vehicleLabel}
          driverLabel={driverLabel}
          confirmed={answered.flatMap(({ record }) => record ?? [])}
          minHeight={keptHeight}
          cardRef={cardRef}
        />
        {sheet}
      </>
    );
  }

  const totalExpected = days.reduce((sum, d) => add(sum, parse(d.expectedMinor)), ZERO);
  const label = confirmWords(days);
  const held = answered.find(({ day }) => day.businessDate === waitsFor);
  const isSent = mutation.isPending || mutation.isSuccess;
  const minHeight = Math.max(keptHeight, isSent ? (mutation.context?.height ?? 0) : 0);

  return (
    <>
      <Card ref={cardRef} className="flex flex-col gap-3" style={{ minHeight }}>
        {/* The name has its own line, so that a shorter amount cannot change how it wraps. */}
        <div>
          <p id={whose} className="text-body text-ink-primary">
            {vehicleLabel} · {driverLabel}
          </p>
          <div className="flex items-center justify-between gap-4">
            <WaitingWords days={days} />
            {days.length > 0 ? <Money value={totalExpected} className="text-title" /> : null}
          </div>
        </div>
        {isSent ? (
          // M-12: sent, or queued while offline, and not recorded until the server answers.
          <div className="flex min-h-tap items-center">
            <SyncChip synced={mutation.isSuccess} />
          </div>
        ) : (
          <>
            {waitsFor === null ? (
              <Button
                size="default"
                // Two lines tall with one line too: at 375px "10" takes one more than "9".
                className="min-h-12"
                aria-describedby={whose}
                onClick={() => mutation.mutate(days.map((day) => day.businessDate))}
              >
                {label}
              </Button>
            ) : (
              <WaitsForOneDay
                words={waitWords(waitsFor, held, days.length > 0)}
                label={label}
                isProblem={held?.status === "failed"}
              />
            )}
            <Button
              variant="outline"
              aria-describedby={whose}
              onClick={() => {
                oneDay.onOpenChange(true);
              }}
            >
              Record a day by itself
            </Button>
          </>
        )}
        {mutation.error !== null ? (
          <p role="alert" className="text-body-sm text-critical-ink">
            {writeErrorMessage(mutation.error)}
          </p>
        ) : null}
      </Card>
      {sheet}
    </>
  );
}
