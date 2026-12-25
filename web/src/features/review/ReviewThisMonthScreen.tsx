import { parse } from "@fleetsettle/shared";
import type {
  AccountingPeriodListRow,
  OverheadsResponse,
  PartnerSummaryResponse,
  PaperworkWarningRow,
  VehicleMonthResponse,
} from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Money } from "../../components/Money.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Card } from "../../design/primitives/Card.js";
import { Screen } from "../../design/primitives/Screen.js";
import { StatTile } from "../../design/primitives/StatTile.js";
import { cn } from "../../lib/cn.js";
import { formatPeriodLabel } from "../../lib/formatPeriodLabel.js";
import { rowButtonFocus } from "../../lib/rowButtonFocus.js";
import { useApi } from "../../lib/ApiContext.js";
import { useMe } from "../../lib/useMe.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { PAPERWORK_DOC_TYPE_LABEL } from "../../lib/paperworkDocTypeLabel.js";
import { LateFacts } from "./LateFacts.js";
import { ComparisonKey, MonthComparison } from "./MonthComparison.js";
import {
  changeBetween,
  compareTotals,
  compareVehicles,
  computeMyShare,
  sameVehicles,
  axisForMeasures,
  type Measure,
  type PreviousMonth,
} from "./compareMonths.js";
import { VehiclePerformanceCard } from "./VehiclePerformanceCard.js";

export interface ReviewThisMonthScreenProps {
  onSelectVehicle: (vehicleId: string, periodId: string) => void;
  onSelectMyMoney: () => void;
  onBack?: () => void;
}

function overheadsMeasure(current: OverheadsResponse, previous: Measure["previous"]): Measure {
  return {
    key: "overheads",
    label: "Overheads (no vehicle)",
    current: { value: parse(current.totalMinor) },
    ...(previous !== undefined ? { previous } : {}),
  };
}

/**
 * UI §7.8, the passive owner's own 60 seconds (F-4.5) — and, per B0b's
 * shared-route design, `owner_manager`'s too, from `/more → My share`.
 * **Read-only by construction**: every card here navigates to a display,
 * never to a write flow (§7.8's own rule, "no entry affordance anywhere").
 *
 * The overheads block reads `GET /api/reports/overheads` directly — GAP-41
 * closed 8 Aug 2026, so the block this screen was originally scoped
 * without (B4-REPORTS-DESIGN.md §9.2's Wave 1/Wave 2 split, written before
 * that gap closed) has no live blocker left. Built here rather than
 * deferred to a Wave 2 that no longer has a reason to hold it — the same
 * "a gap's reason is a fact with a date on it" pattern this repository has
 * already named three times (TRACKER.md §6).
 */
export function ReviewThisMonthScreen({
  onSelectVehicle,
  onSelectMyMoney,
  onBack,
}: ReviewThisMonthScreenProps) {
  const api = useApi();
  const me = useMe();
  const [comparing, setComparing] = useState(false);

  const periodsQuery = useQuery({
    queryKey: ["accounting-period"],
    queryFn: () => api.get<AccountingPeriodListRow[]>("/api/accounting-period"),
  });

  const current = periodsQuery.data?.find((p) => p.status === "open") ?? periodsQuery.data?.[0];
  const currentIndex =
    current !== undefined ? (periodsQuery.data?.findIndex((p) => p.id === current.id) ?? -1) : -1;
  const previous = currentIndex >= 0 ? periodsQuery.data?.[currentIndex + 1] : undefined;

  const currentReportQuery = useQuery({
    queryKey: ["reports", "vehicle-month", current?.id],
    queryFn: () => {
      if (current === undefined) throw new Error("no period resolved yet");
      return api.get<VehicleMonthResponse>(`/api/reports/vehicle-month?periodId=${current.id}`);
    },
    enabled: current !== undefined,
  });

  const previousReportQuery = useQuery({
    queryKey: ["reports", "vehicle-month", previous?.id],
    queryFn: () => {
      if (previous === undefined) throw new Error("no previous period");
      return api.get<VehicleMonthResponse>(`/api/reports/vehicle-month?periodId=${previous.id}`);
    },
    enabled: previous !== undefined,
  });

  const overheadsQuery = useQuery({
    queryKey: ["reports", "overheads", current?.id],
    queryFn: () => {
      if (current === undefined) throw new Error("no period resolved yet");
      return api.get<OverheadsResponse>(`/api/reports/overheads?periodId=${current.id}`);
    },
    enabled: current !== undefined,
  });

  const previousOverheadsQuery = useQuery({
    queryKey: ["reports", "overheads", previous?.id],
    queryFn: () => {
      if (previous === undefined) throw new Error("no previous period");
      return api.get<OverheadsResponse>(`/api/reports/overheads?periodId=${previous.id}`);
    },
    enabled: previous !== undefined,
  });

  const warningsQuery = useQuery({
    queryKey: ["home", "paperwork-warnings"],
    queryFn: () => api.get<PaperworkWarningRow[]>("/api/home/paperwork-warnings"),
  });

  const partnerQuery = useQuery({
    queryKey: ["partner", me.userId],
    queryFn: () => api.get<PartnerSummaryResponse>(`/api/partner/${me.userId}`),
  });

  const periodsState = useQueryState(periodsQuery);
  const currentReportState = useQueryState(currentReportQuery);
  const previousReportState = useQueryState(previousReportQuery);
  const overheadsState = useQueryState(overheadsQuery);
  const previousOverheadsState = useQueryState(previousOverheadsQuery);
  const warningsState = useQueryState(warningsQuery);
  const partnerState = useQueryState(partnerQuery);

  const screenProps = {
    title: "This month",
    contentWidth: "wide" as const,
    ...(onBack !== undefined ? { onBack } : {}),
  };

  // GAP-101: `periodsQuery` failing is checked first — without it `current`
  // never resolves, so `currentReportQuery` stays `idle` forever, not
  // `pending`. `previousReportQuery` failing is not blocking here: a missing
  // delta already reads as "nothing to compare against" (§5.4's own rule),
  // the same honest omission a genuinely first period gets.
  if (periodsState.kind === "error") {
    return (
      <Screen {...screenProps}>
        <QueryStateFailure
          error={periodsState.error}
          retry={periodsState.retry}
          of="the accounting periods"
        />
      </Screen>
    );
  }
  if (currentReportState.kind === "error") {
    return (
      <Screen {...screenProps}>
        <QueryStateFailure
          error={currentReportState.error}
          retry={currentReportState.retry}
          of="this month"
        />
      </Screen>
    );
  }
  if (currentReportState.kind !== "ready") {
    return (
      <Screen {...screenProps}>
        <p className="text-body text-ink-muted">Loading…</p>
      </Screen>
    );
  }

  const currentReport = currentReportState.data;
  const vehicles = currentReport.vehicles;
  const myShare = computeMyShare(vehicles, me.userId);

  const previousMonth: PreviousMonth =
    previous === undefined
      ? { missing: "no earlier month" }
      : previousReportState.kind === "ready"
        ? previousReportState.data
        : undefined;
  // §5.4, decided 7 Aug 2026: the headline's own change is omitted entirely
  // (not 0%, not NotAvailable) with nothing to compare against — no earlier
  // month, or an earlier share of exactly zero.
  const headlineChange =
    previousReportState.kind === "ready" &&
    sameVehicles(vehicles, previousReportState.data.vehicles)
      ? changeBetween(myShare, computeMyShare(previousReportState.data.vehicles, me.userId))
      : undefined;

  const months = {
    current: currentReport.period.periodStart,
    previous: previous?.periodStart,
  };
  const totals = compareTotals(vehicles, previousMonth, me.userId);
  const comparisons = compareVehicles(vehicles, previousMonth, me.userId);
  const axis = axisForMeasures(comparisons.flatMap((c) => c.measures));
  const vehicleById = new Map(vehicles.map((v) => [v.vehicleId, v]));

  // M-49: the same elements at every width. A phone opens the comparison
  // with a button; a wide screen always has it open.
  const block = comparing ? "" : "hidden @min-[54rem]:block";
  const summary = comparing ? "hidden" : "@min-[54rem]:hidden";

  // GAP-125/S0-3: gated on `ready`, not `?? []` — a failed or in-flight read
  // must not silently read as "no vehicle has an expiring document" (W-56).
  const vehicleWarnings = new Map(
    warningsState.kind === "ready"
      ? warningsState.data
          .filter((w) => w.subjectType === "vehicle")
          .map((w) => [
            w.subjectId,
            `${PAPERWORK_DOC_TYPE_LABEL[w.docType]} expires ${w.expiryDate}`,
          ])
      : [],
  );

  return (
    <Screen {...screenProps}>
      <div className="@container">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-4 @min-[54rem]:grid @min-[54rem]:grid-cols-3">
            <StatTile
              label="My share this month"
              value={<Money value={myShare} />}
              size="hero"
              {...(headlineChange !== undefined && headlineChange.percent !== null
                ? {
                    delta: {
                      value: headlineChange.percent,
                      direction: headlineChange.direction === "down" ? "down" : "up",
                      sentiment: headlineChange.direction === "down" ? "serious" : "good",
                      label: "vs last month",
                    },
                  }
                : {})}
            />

            {previous !== undefined ? (
              <button
                type="button"
                aria-expanded={comparing}
                onClick={() => setComparing((v) => !v)}
                className={cn(
                  "min-h-tap self-start rounded-sm bg-surface-sunken px-3 text-body text-ink-primary @min-[54rem]:hidden",
                  rowButtonFocus,
                )}
              >
                {comparing ? "Hide" : "Compare with"} {formatPeriodLabel(previous.periodStart)}
              </button>
            ) : null}
            <Card className="flex flex-col gap-2 @min-[54rem]:col-span-2">
              <h2 className="text-label font-medium text-ink-secondary">All vehicles</h2>
              <div className={cn("flex flex-col gap-2", summary)}>
                {totals.slice(0, 3).map((m) => (
                  <div key={m.key} className="flex justify-between text-body-sm text-ink-secondary">
                    <span>{m.label}</span>
                    {"value" in m.current ? <Money value={m.current.value} /> : null}
                  </div>
                ))}
              </div>
              <div className={block}>
                <MonthComparison
                  subject="All vehicles"
                  measures={totals}
                  months={months}
                  className="@min-[54rem]:grid-cols-2 @min-[70rem]:grid-cols-4"
                />
              </div>
            </Card>
          </div>

          <ComparisonKey
            months={months}
            stillOpen={current?.status === "open"}
            className={comparing ? "flex" : "hidden @min-[54rem]:flex"}
          />
          {previousReportState.kind === "error" ? (
            <div className={block}>
              <QueryStateFailure
                error={previousReportState.error}
                retry={previousReportState.retry}
                of="last month"
              />
            </div>
          ) : previousReportState.kind === "pending" ? (
            <p className={cn("text-body text-ink-muted", block)}>Loading last month…</p>
          ) : null}

          {warningsState.kind === "error" ? (
            <QueryStateFailure
              error={warningsState.error}
              retry={warningsState.retry}
              of="paperwork warnings"
            />
          ) : null}

          <div className="grid grid-cols-[minmax(0,1fr)] gap-2 @min-[54rem]:grid-cols-2 @min-[54rem]:gap-4 @min-[70rem]:grid-cols-3">
            {comparisons.map((c) => {
              const vehicle = vehicleById.get(c.vehicleId);
              const warning = vehicleWarnings.get(c.vehicleId);
              const comparison = (
                <>
                  <MonthComparison
                    subject={c.registration}
                    measures={c.measures}
                    months={months}
                    axis={axis}
                  />
                  {c.previousLateFacts.length > 0 && months.previous !== undefined ? (
                    <div className="mt-3 flex flex-col gap-2">
                      <p className="text-caption text-ink-muted">
                        Counted in {formatPeriodLabel(months.previous)}
                      </p>
                      <LateFacts facts={c.previousLateFacts} />
                    </div>
                  ) : null}
                </>
              );
              // Only last month knew this vehicle: nothing to open, but leaving
              // it out would make the others look like all of them.
              if (vehicle === undefined) {
                return (
                  <Card key={c.vehicleId} className={block}>
                    <p className="pb-2 text-body font-medium text-ink-primary">{c.registration}</p>
                    {comparison}
                  </Card>
                );
              }
              const mine = vehicle.ownerShares.find((s) => s.userId === me.userId);
              return (
                <div key={c.vehicleId} className="flex min-w-0 flex-col">
                  <VehiclePerformanceCard
                    vehicle={vehicle}
                    myShareMinor={mine?.profitShareMinor}
                    {...(warning !== undefined ? { warning } : {})}
                    className={comparing ? "rounded-b-none" : "@min-[54rem]:rounded-b-none"}
                    rowsClassName={summary}
                    onClick={() => {
                      if (current !== undefined) onSelectVehicle(c.vehicleId, current.id);
                    }}
                  />
                  <Card className={cn("flex-1 rounded-t-none border-t-0", block)}>
                    {comparison}
                  </Card>
                </div>
              );
            })}
          </div>

          <div className="flex flex-col gap-4 @min-[54rem]:grid @min-[54rem]:grid-cols-2 @min-[54rem]:items-start">
            {overheadsState.kind === "error" ? (
              <QueryStateFailure
                error={overheadsState.error}
                retry={overheadsState.retry}
                of="overheads"
              />
            ) : overheadsState.kind === "ready" ? (
              <Card>
                <div className={cn("flex justify-between", summary)}>
                  <span className="text-body-sm text-ink-secondary">Overheads (no vehicle)</span>
                  <Money value={parse(overheadsState.data.totalMinor)} />
                </div>
                <div className={block}>
                  <MonthComparison
                    subject="Overheads"
                    measures={[
                      overheadsMeasure(
                        overheadsState.data,
                        previous === undefined
                          ? { missing: "no earlier month" }
                          : previousOverheadsState.kind === "ready"
                            ? { value: parse(previousOverheadsState.data.totalMinor) }
                            : undefined,
                      ),
                    ]}
                    months={months}
                  />
                  {previousOverheadsState.kind === "error" ? (
                    <QueryStateFailure
                      error={previousOverheadsState.error}
                      retry={previousOverheadsState.retry}
                      of="last month's overheads"
                    />
                  ) : null}
                </div>
              </Card>
            ) : null}

            {partnerState.kind === "error" ? (
              <QueryStateFailure
                error={partnerState.error}
                retry={partnerState.retry}
                of="what you're owed"
              />
            ) : partnerState.kind === "ready" ? (
              <button type="button" onClick={onSelectMyMoney} className="w-full text-left">
                <Card className="flex items-center justify-between">
                  <span className="text-body text-ink-primary">What I'm owed</span>
                  <Money value={parse(partnerState.data.balanceMinor)} className="font-medium" />
                </Card>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </Screen>
  );
}
