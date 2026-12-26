import type { BusinessDate } from "@fleetsettle/shared";
import type {
  AccountingPeriodListRow,
  AgeingResponse,
  CashPositionResponse,
  DistributableCashResponse,
  LostDaysResponse,
  ReceivablesResponse,
  VehicleMonthResponse,
  VehicleYearResponse,
} from "@fleetsettle/shared/schemas";
import { useQueries, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useApi } from "../../../lib/ApiContext.js";
import { cn } from "../../../lib/cn.js";
import { formatShortDate } from "../../../lib/formatShortDate.js";
import { rowButtonFocus } from "../../../lib/rowButtonFocus.js";
import { useQueryState } from "../../../lib/useQueryState.js";
import { LostDaysPanel } from "./LostDaysPanel.js";
import { CashPanel, OverduePanel, TakeOutPanel, WhoOwesPanel } from "./TodayPanels.js";
import { TrendPanel } from "./TrendPanel.js";
import { VehicleProfitPanel } from "./VehicleProfitPanel.js";
import {
  buildTrend,
  lateFromBefore,
  spanOf,
  SPAN_CHOICES,
  type MonthRead,
  type Span,
  type SpanMonths,
} from "./trend.js";

/** The report a panel leads to, with what the panel read it with, so both show the same thing. */
export type ReportLink =
  | { report: "vehicle-month"; periodId: string }
  | { report: "vehicle-year" | "lost-days"; from: BusinessDate; to: BusinessDate }
  | { report: "ageing"; asOfDate: BusinessDate }
  | { report: "receivables" | "distributable-cash" | "cash-position" };

export interface OwnerDashboardProps {
  /** Undefined until the list has been read; its failure is the screen's own to say. */
  periods: AccountingPeriodListRow[] | undefined;
  months: SpanMonths;
  onMonthsChange: (months: SpanMonths) => void;
  today: BusinessDate;
  onOpenReport: (link: ReportLink) => void;
}

/**
 * How long a closed month is shown without being asked for again, so that
 * coming back to the window does not re-read all twelve. A closed month can
 * still change (GAP-259), so coming back sooner than this can show one as it was
 * before a change made on another device; later, it is read again. A change
 * made in this app does not wait: see `OverTime`.
 */
const CLOSED_MONTH_FRESH_MS = 5 * 60 * 1000;

function toMonthRead(result: UseQueryResult<VehicleMonthResponse>): MonthRead {
  if (result.isError) {
    return { kind: "error", error: result.error, retry: () => void result.refetch() };
  }
  return result.isPending ? { kind: "pending" } : { kind: "ready", report: result.data };
}

/**
 * M-52: the owner's dashboard, beneath *This month* from `lg`. Mounted only
 * there, so a phone never asks for any of this. It reads and leads to reports
 * and nothing else: every figure is one a report returned, or the plain sum of
 * one of its columns.
 */
export function OwnerDashboard({
  periods,
  months,
  onMonthsChange,
  today,
  onOpenReport,
}: OwnerDashboardProps) {
  const span = periods !== undefined ? spanOf(periods, months) : undefined;
  return (
    <div className="@container flex flex-col gap-4 pt-6">
      {span !== undefined ? (
        <OverTime
          span={span}
          today={today}
          months={months}
          onMonthsChange={onMonthsChange}
          onOpenReport={onOpenReport}
        />
      ) : null}
      <Today today={today} onOpenReport={onOpenReport} />
    </div>
  );
}

function OverTime({
  span,
  today,
  months,
  onMonthsChange,
  onOpenReport,
}: { span: Span } & Pick<
  OwnerDashboardProps,
  "today" | "months" | "onMonthsChange" | "onOpenReport"
>) {
  const api = useApi();
  const mutations = useQueryClient().getMutationCache();
  const { from, to } = span;

  // Any write since a month was read makes it old, whether or not that write's
  // own sheet clears the reports. A finished one is remembered for five minutes.
  const freshFor = (query: { state: { dataUpdatedAt: number } }) =>
    mutations
      .getAll()
      .some(
        ({ state }) => state.status === "pending" || state.submittedAt >= query.state.dataUpdatedAt,
      )
      ? 0
      : CLOSED_MONTH_FRESH_MS;

  const monthQueries = useQueries({
    queries: span.months.map((period) => ({
      // The key This month and the report itself use: the two newest months are not asked for twice.
      queryKey: ["reports", "vehicle-month", period.id],
      queryFn: () =>
        api.get<VehicleMonthResponse>(`/api/reports/vehicle-month?periodId=${period.id}`),
      ...(period.status === "closed" ? { staleTime: freshFor } : {}),
    })),
  });
  const yearState = useQueryState(
    useQuery({
      queryKey: ["reports", "vehicle-year", from, to],
      queryFn: () =>
        api.get<VehicleYearResponse>(`/api/reports/vehicle-year?from=${from}&to=${to}`),
    }),
  );
  const lostState = useQueryState(
    useQuery({
      queryKey: ["reports", "lost-days", from, to],
      queryFn: () => api.get<LostDaysResponse>(`/api/reports/lost-days?from=${from}&to=${to}`),
    }),
  );

  const trend = buildTrend(span.months, monthQueries.map(toMonthRead));
  const open = span.months.find((p) => p.status === "open");
  const openMonth = open?.periodStart;

  return (
    <section aria-label="Over time" className="flex flex-col gap-4">
      <div className="flex min-h-tap flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div>
          <h2 className="text-title font-semibold text-ink-primary">Over time</h2>
          <p className="text-body-sm text-ink-secondary">
            {formatShortDate(from)} – {formatShortDate(to)}
          </p>
        </div>
        {span.recorded > SPAN_CHOICES[0] ? (
          <div
            role="group"
            aria-label="Months shown"
            className="flex gap-2 rounded-sm border border-line-hairline p-0.5"
          >
            {SPAN_CHOICES.map((choice) => (
              <button
                key={choice}
                type="button"
                aria-pressed={choice === months}
                onClick={() => onMonthsChange(choice)}
                className={cn(
                  "min-h-tap rounded-sm px-4 text-body-sm",
                  rowButtonFocus,
                  choice === months
                    ? "bg-brand-wash font-medium text-brand-ink"
                    : "text-ink-secondary",
                )}
              >
                {span.recorded < choice
                  ? `All ${span.recorded.toString()} months`
                  : `${choice.toString()} months`}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-body-sm text-ink-secondary">Every month so far</p>
        )}
      </div>

      <TrendPanel
        trend={trend}
        onOpenMonth={(periodId) => onOpenReport({ report: "vehicle-month", periodId })}
      />
      <div className="grid gap-4 @min-[54rem]:grid-cols-2">
        <VehicleProfitPanel
          state={yearState}
          openMonth={openMonth}
          endedOn={open !== undefined && open.periodEnd < today ? open.periodEnd : undefined}
          lateFromBefore={lateFromBefore(trend, from)}
          onOpen={() => onOpenReport({ report: "vehicle-year", from, to })}
        />
        <LostDaysPanel
          state={lostState}
          from={from}
          to={to}
          openMonth={openMonth}
          onOpen={() => onOpenReport({ report: "lost-days", from, to })}
        />
      </div>
    </section>
  );
}

function Today({ today, onOpenReport }: Pick<OwnerDashboardProps, "today" | "onOpenReport">) {
  const api = useApi();
  const owes = useQueryState(
    useQuery({
      queryKey: ["reports", "receivables"],
      queryFn: () => api.get<ReceivablesResponse>("/api/reports/receivables"),
    }),
  );
  const ageing = useQueryState(
    useQuery({
      queryKey: ["reports", "ageing", today],
      queryFn: () => api.get<AgeingResponse>(`/api/reports/ageing?asOfDate=${today}`),
    }),
  );
  const takeOut = useQueryState(
    useQuery({
      queryKey: ["reports", "distributable-cash"],
      queryFn: () => api.get<DistributableCashResponse>("/api/reports/distributable-cash"),
    }),
  );
  const cash = useQueryState(
    useQuery({
      queryKey: ["reports", "cash-position"],
      queryFn: () => api.get<CashPositionResponse>("/api/reports/cash-position"),
    }),
  );
  return (
    <section aria-label="Today" className="flex flex-col gap-4">
      <h2 className="text-title font-semibold text-ink-primary">Today</h2>
      <div className="grid gap-4 @min-[54rem]:grid-cols-2">
        <WhoOwesPanel state={owes} onOpen={() => onOpenReport({ report: "receivables" })} />
        <OverduePanel
          state={ageing}
          onOpen={() => onOpenReport({ report: "ageing", asOfDate: today })}
        />
        <TakeOutPanel
          state={takeOut}
          onOpen={() => onOpenReport({ report: "distributable-cash" })}
        />
        <CashPanel state={cash} onOpen={() => onOpenReport({ report: "cash-position" })} />
      </div>
    </section>
  );
}
