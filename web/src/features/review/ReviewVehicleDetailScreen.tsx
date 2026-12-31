import { format, parse } from "@fleetsettle/shared";
import type { AccountingPeriodListRow, VehicleMonthResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { EmptyState } from "../../components/EmptyState.js";
import { Card } from "../../design/primitives/Card.js";
import { Screen } from "../../design/primitives/Screen.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { StatTile } from "../../design/primitives/StatTile.js";
import { Money } from "../../components/Money.js";
import { NotAvailable } from "../../components/NotAvailable.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { useApi } from "../../lib/ApiContext.js";
import { cn } from "../../lib/cn.js";
import { rowButtonFocus } from "../../lib/rowButtonFocus.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { LateFacts } from "./LateFacts.js";
import { ReportTable, type ReportTableColumn } from "../reports/ReportTable.js";

export interface ReviewVehicleDetailScreenProps {
  vehicleId: string;
  /** Absent on an address without one: the open month is shown. */
  periodId?: string;
  /** The address carries the month, so a reload or a shared link shows the same one. */
  onPeriodChange: (periodId: string) => void;
  onBack: () => void;
}

const SHARE_COLUMNS: ReportTableColumn<
  VehicleMonthResponse["vehicles"][number]["ownerShares"][number]
>[] = [
  { key: "name", header: "Owner", render: (row) => row.displayName ?? "Unnamed owner" },
  {
    key: "share",
    header: "Share",
    align: "end",
    render: (row) => `${(row.shareBp / 100).toString()}%`,
  },
  {
    key: "profitShare",
    header: "Profit share",
    align: "end",
    render: (row) => <Money value={parse(row.profitShareMinor)} />,
  },
];

/** Three tiles side by side only where three amounts fit: "Rs 180,000" does on a 360px phone (stacked at 320px), anything longer needs a wide screen. */
function tileColumns(vehicle: VehicleMonthResponse["vehicles"][number]): string {
  const long = [vehicle.earnedMinor, vehicle.costsMinor, vehicle.profitMinor].some(
    (amount) => `Rs ${format(parse(amount))}`.length > 10,
  );
  return long ? "grid-cols-1 @min-[68rem]:grid-cols-3" : "grid-cols-1 @min-[20rem]:grid-cols-3";
}

/**
 * B4-REPORTS-DESIGN.md §5.5: "one vehicle × all periods" — the `Vehicles`
 * tab's own detail, distinct from `This month` which is one period × every
 * vehicle. **Read-only by construction** (§7.8's own rule): reuses
 * `GET /api/reports/vehicle-month`'s `vehicleId` filter rather than
 * `VehicleOverviewScreen`, which is built the other way round — actions
 * menu, cost entry, document upsert. Costs one fetch per period viewed, via
 * its own picker, rather than N up front.
 */
export function ReviewVehicleDetailScreen({
  vehicleId,
  periodId,
  onPeriodChange,
  onBack,
}: ReviewVehicleDetailScreenProps) {
  const api = useApi();
  const [pickerOpen, setPickerOpen] = useState(false);

  const periodsQuery = useQuery({
    queryKey: ["accounting-period"],
    queryFn: () => api.get<AccountingPeriodListRow[]>("/api/accounting-period"),
  });

  const openPeriodId = periodsQuery.data?.find((p) => p.status === "open")?.id;
  const currentPeriodId = periodId ?? openPeriodId ?? periodsQuery.data?.[0]?.id;

  const reportOptions = (forPeriodId: string | undefined) => ({
    queryKey: ["reports", "vehicle-month", forPeriodId, vehicleId],
    queryFn: () => {
      // `enabled` below never lets this run while undefined.
      if (forPeriodId === undefined) throw new Error("no period resolved yet");
      return api.get<VehicleMonthResponse>(
        `/api/reports/vehicle-month?periodId=${forPeriodId}&vehicleId=${vehicleId}`,
      );
    },
  });
  const reportQuery = useQuery({
    ...reportOptions(currentPeriodId),
    enabled: currentPeriodId !== undefined,
  });
  // GAP-251: a month before the vehicle's first entry does not list it. The
  // open month does, unless that entry is still to come, so that is where its
  // name comes from, on a reload or a shared link too. Read only when needed.
  // allow: only the title uses it; on a failure the title stays "Vehicle" and the month still says its own state
  const nameQuery = useQuery({
    ...reportOptions(openPeriodId),
    enabled: openPeriodId !== undefined && reportQuery.data?.vehicles.length === 0,
  });

  // GAP-101: the old guard was `vehicle === undefined ? (isPending ? "Loading…"
  // : "No figures…") : …` — a failed read has `isPending === false` too, so
  // it fell into "No figures for this vehicle in this period.", a false
  // claim about a read that never came back.
  const reportState = useQueryState(reportQuery);
  const periodsState = useQueryState(periodsQuery);
  const vehicle = reportState.kind === "ready" ? reportState.data.vehicles[0] : undefined;
  const noMonths = periodsState.kind === "ready" && currentPeriodId === undefined;
  const monthNotFound =
    reportState.kind === "error" &&
    periodsState.kind === "ready" &&
    !periodsState.data.some((p) => p.id === currentPeriodId);

  const registration =
    vehicle?.registration ?? nameQuery.data?.vehicles[0]?.registration ?? "Vehicle";

  return (
    <Screen title={registration} onBack={onBack} contentWidth="wide">
      <div className="@container">
        <div className="flex flex-col gap-3">
          {noMonths ? null : (
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="min-h-tap self-start rounded-sm border border-transparent bg-surface-sunken px-3 text-body text-ink-primary"
            >
              {monthNotFound ? (
                "Choose a month"
              ) : (
                <>
                  {reportState.kind === "ready" ? reportState.data.period.periodStart : "…"} –{" "}
                  {reportState.kind === "ready" ? reportState.data.period.periodEnd : "…"}
                </>
              )}{" "}
              ▾
            </button>
          )}

          {currentPeriodId === undefined && periodsState.kind === "error" ? (
            <QueryStateFailure
              error={periodsState.error}
              retry={periodsState.retry}
              of="the accounting periods"
            />
          ) : noMonths ? (
            <EmptyState message="There is no month to show yet." />
          ) : monthNotFound ? (
            <EmptyState message="That month isn't here any more." detail="Choose another month." />
          ) : reportState.kind === "error" ? (
            <QueryStateFailure
              error={reportState.error}
              retry={reportState.retry}
              of="this vehicle's figures"
            />
          ) : vehicle === undefined ? (
            <p className="text-body text-ink-muted">
              {reportState.kind !== "ready"
                ? "Loading…"
                : "Not in the fleet yet: this vehicle had no entries by the end of this month."}
            </p>
          ) : vehicle.noEntriesYet ? (
            <NotAvailable reason="no entries yet" />
          ) : (
            <div className="flex flex-col gap-3 @min-[54rem]:grid @min-[54rem]:grid-cols-2 @min-[54rem]:items-start @min-[54rem]:gap-4">
              <div className="flex min-w-0 flex-col gap-3">
                {/* §7.11/TwoBalances: earned (income, brand) and spent (a cost,
                direction-payable) each get the same 3px leading-border
                marker VehiclePerformanceCard uses; profit is a derived net,
                left unmarked the same way TwoBalances' own net line is. */}
                <div className={cn("grid gap-2", tileColumns(vehicle))}>
                  <StatTile
                    label="Earned"
                    value={<Money value={parse(vehicle.earnedMinor)} />}
                    className="border-l-[3px] border-l-brand"
                  />
                  <StatTile
                    label="Spent"
                    value={<Money value={parse(vehicle.costsMinor)} />}
                    className="border-l-[3px] border-l-direction-payable"
                  />
                  <StatTile label="Profit" value={<Money value={parse(vehicle.profitMinor)} />} />
                </div>
                {vehicle.lateFacts !== undefined && vehicle.lateFacts.length > 0 ? (
                  <Card>
                    <LateFacts facts={vehicle.lateFacts} className="border-t-0 pt-0" />
                  </Card>
                ) : null}
              </div>
              {vehicle.ownerShares.length > 0 ? (
                <ReportTable
                  columns={SHARE_COLUMNS}
                  rows={vehicle.ownerShares}
                  rowKey={(row) => row.userId}
                />
              ) : null}
            </div>
          )}
        </div>
      </div>

      <Sheet
        onOldFigures="typed-only"
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        title="Choose a month"
      >
        <div className="flex flex-col gap-1 pb-2">
          {periodsState.kind === "error" ? (
            <QueryStateFailure
              error={periodsState.error}
              retry={periodsState.retry}
              of="the accounting periods"
            />
          ) : null}
          {(periodsQuery.data ?? []).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                onPeriodChange(p.id);
                setPickerOpen(false);
              }}
              className={cn(
                "min-h-tap rounded-sm px-3 text-left text-body",
                rowButtonFocus,
                p.id === currentPeriodId
                  ? "bg-brand-wash text-brand-ink"
                  : "text-ink-primary active:bg-brand-wash",
              )}
            >
              {p.periodStart} – {p.periodEnd}
              {p.status === "open" ? " (open)" : ""}
            </button>
          ))}
        </div>
      </Sheet>
    </Screen>
  );
}
