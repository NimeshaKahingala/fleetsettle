import { format, parse, type Minor } from "@fleetsettle/shared";
import type { AccountingPeriodListRow, VehicleMonthResponse } from "@fleetsettle/shared/schemas";
import { replaceEqualDeep, useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronUp } from "lucide-react";
import { memo, useState } from "react";
import { Badge } from "../../design/primitives/Badge.js";
import { Card } from "../../design/primitives/Card.js";
import { Money } from "../../components/Money.js";
import { NotAvailable } from "../../components/NotAvailable.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { StatTile } from "../../design/primitives/StatTile.js";
import { useApi } from "../../lib/ApiContext.js";
import { toAxisValue } from "../../lib/chartAxis.js";
import { cn } from "../../lib/cn.js";
import { formatPeriodLabel } from "../../lib/formatPeriodLabel.js";
import { formatShortDate } from "../../lib/formatShortDate.js";
import { rowButtonFocus } from "../../lib/rowButtonFocus.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { HorizontalBarChart, type HorizontalBarDatum } from "./charts/HorizontalBarChart.js";
import { toFileTable, type FileTable } from "./reportCsv.js";
import { datesOfMonth } from "./reportOutput.js";
import { ReportScreen } from "./ReportScreen.js";
import {
  ReportTable,
  type ReportFileColumn,
  type ReportTableColumn,
  type ReportTableDetailLine,
} from "./ReportTable.js";

export interface VehicleMonthReportScreenProps {
  periodId?: string;
  onPeriodChange: (periodId: string) => void;
  onBack: () => void;
}

export interface KpiTotals {
  earnedMinor: Minor;
  costsMinor: Minor;
  profitMinor: Minor;
}

/** UC-70's KPI row: earned/spent/profit combined across every returned vehicle — bigint addition, never a `Number` intermediate. */
export function toKpiTotals(vehicles: VehicleMonthResponse["vehicles"]): KpiTotals {
  let earned = 0n;
  let costs = 0n;
  let profit = 0n;
  for (const v of vehicles) {
    earned += parse(v.earnedMinor);
    costs += parse(v.costsMinor);
    profit += parse(v.profitMinor);
  }
  return {
    earnedMinor: earned as Minor,
    costsMinor: costs as Minor,
    profitMinor: profit as Minor,
  };
}

/** GAP-251: why a vehicle with nothing recorded has no figures. The server says which one it is; a screen never infers it from zeros. */
export const NO_ENTRIES_YET = "no entries yet";
/** For a total when no vehicle is listed at all: none had joined, or none was shared with this manager. */
export const NO_VEHICLES = "no vehicles";

/** A bar of no length says "Rs 0", so a vehicle with no entries yet has none (`VehicleReportChart` names it instead). */
export function toChartData(vehicles: VehicleMonthResponse["vehicles"]): HorizontalBarDatum[] {
  return vehicles
    .filter((v) => !v.noEntriesYet)
    .map((v) => {
      const profit = parse(v.profitMinor);
      return {
        id: v.vehicleId,
        label: v.registration,
        value: toAxisValue(profit),
        formattedValue: `Rs ${format(profit)}`,
      };
    });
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
    money: (row) => parse(row.profitShareMinor),
  },
];

type VehicleReportRow = VehicleMonthResponse["vehicles"][number];

/**
 * Heads the late lines, for all of them together. Without it a late cost
 * under "Spent" reads as an amount still to be added. The lines add up to
 * what the figures above took (GAP-250): a waived charge is listed in full,
 * with the waiver below it as a minus.
 */
const LATE_FACTS_NOTE = "The figures above already allow for these";

/**
 * A real zero: the vehicle was in the fleet and these dates add nothing.
 * It says so in words about the figures, not about activity — a charge waived
 * in full on time also comes to Rs 0 (GAP-251).
 */
const NOTHING_EARNED_OR_SPENT = "Nothing earned or spent";

/**
 * GAP-162's own test: gated on earned/costs, never on a profit that can net to
 * zero. GAP-250: late lines, where there are any, explain the zeros better.
 */
function cameToNothing(vehicle: VehicleReportRow): boolean {
  const late = vehicle.lateFacts ?? [];
  return parse(vehicle.earnedMinor) === 0n && parse(vehicle.costsMinor) === 0n && late.length === 0;
}

/** Exported for `VehicleYearReportScreen` (GAP-18) — the row shape is structurally identical between `vehicle-month` and `vehicle-year`, so this renders both rather than being re-typed and re-copied. */
export function VehicleRow({ vehicle }: { vehicle: VehicleMonthResponse["vehicles"][number] }) {
  const [open, setOpen] = useState(false);
  if (vehicle.noEntriesYet) {
    return (
      <Card className="flex min-h-tap flex-wrap items-center justify-between gap-2">
        <span className="text-body font-medium text-ink-primary">{vehicle.registration}</span>
        <NotAvailable reason={NO_ENTRIES_YET} />
      </Card>
    );
  }
  return (
    <Card>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-h-tap w-full items-center justify-between gap-2 text-left"
      >
        <span className="text-body font-medium text-ink-primary">{vehicle.registration}</span>
        <span className="flex items-center gap-2">
          <Money value={parse(vehicle.profitMinor)} />
          {open ? (
            <ChevronUp className="size-4 text-ink-muted" aria-hidden />
          ) : (
            <ChevronDown className="size-4 text-ink-muted" aria-hidden />
          )}
        </span>
      </button>
      {/* GAP-162: gated on earned/costs, not profit — a vehicle with equal earned and costs has
          real activity and nets to a 0 profit, which is not the same fact as no activity at all.
          Copilot review (PR #103): this VehicleRow is shared with VehicleYearReportScreen's own
          arbitrary date range, so the copy stays period-neutral rather than naming "this month". */}
      {cameToNothing(vehicle) ? (
        <p className="text-caption text-ink-muted">{NOTHING_EARNED_OR_SPENT}</p>
      ) : null}
      {open ? (
        <div className="mt-3 flex flex-col gap-2 border-t border-line-hairline pt-3">
          {/* §7.11/TwoBalances: earned (brand) vs spent (direction-payable), same 3px leading-border marker. */}
          <div className="flex justify-between border-l-[3px] border-brand pl-2 text-body-sm text-ink-secondary">
            <span>Earned</span>
            <Money value={parse(vehicle.earnedMinor)} />
          </div>
          <div className="flex justify-between border-l-[3px] border-direction-payable pl-2 text-body-sm text-ink-secondary">
            <span>Spent</span>
            <Money value={parse(vehicle.costsMinor)} />
          </div>
          {vehicle.ownerShares.length > 0 ? (
            <ReportTable
              columns={SHARE_COLUMNS}
              rows={vehicle.ownerShares}
              rowKey={(row) => row.userId}
              bare
            />
          ) : null}
          {/* GAP-188/F-8.1: lines about the figures above, never a second way
              of adding them up (INV-10) — see LATE_FACTS_NOTE. Same
              brand/direction-payable marker as Earned/Spent above (Gitar
              review, PR #135), and the same word: colour never says it alone. */}
          {vehicle.lateFacts !== undefined && vehicle.lateFacts.length > 0 ? (
            <div className="flex flex-col gap-2 border-t border-line-hairline pt-3">
              <p className="text-caption text-ink-muted">{LATE_FACTS_NOTE}</p>
              {vehicle.lateFacts.map((fact) => (
                <div
                  key={`${fact.id}-${fact.line}`}
                  className={cn(
                    "flex items-start justify-between gap-2 border-l-[3px] pl-2",
                    fact.sign === "earned" ? "border-brand" : "border-direction-payable",
                  )}
                >
                  <div className="min-w-0">
                    <p className="text-body-sm text-ink-secondary">
                      {fact.sign === "earned" ? "Earned" : "Spent"} · {fact.label}
                    </p>
                    <Badge variant="neutral" className="mt-1">
                      Belongs to {formatPeriodLabel(fact.belongsToPeriodStart)}
                    </Badge>
                  </div>
                  <Money value={parse(fact.amountMinor)} className="shrink-0 text-body-sm" />
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

function amountColumn(
  key: string,
  header: string,
  amount: (row: VehicleReportRow) => Minor,
): ReportFileColumn<VehicleReportRow> {
  return {
    key,
    header,
    align: "end",
    money: (row) => (row.noEntriesYet ? null : amount(row)),
    unavailable: NO_ENTRIES_YET,
    addend: amount,
  };
}

/** Shared with the year, on screen, on paper and in the file. */
export const VEHICLE_COLUMNS: ReportFileColumn<VehicleReportRow>[] = [
  {
    key: "vehicle",
    header: "Vehicle",
    text: (row) => row.registration,
    sort: (row) => ({ kind: "text", value: row.registration }),
  },
  amountColumn("earned", "Earned", (row) => parse(row.earnedMinor)),
  amountColumn("spent", "Spent", (row) => parse(row.costsMinor)),
  amountColumn("profit", "Profit", (row) => parse(row.profitMinor)),
];

/**
 * What a card keeps behind its chevron, always open on a wide screen: there
 * is room, and a late fact behind a control is one a reader sorting by
 * profit would not know to look for.
 */
export function toDetailLines(vehicle: VehicleReportRow): ReportTableDetailLine[] {
  if (vehicle.noEntriesYet) return [];
  const lateFacts = vehicle.lateFacts ?? [];
  return [
    ...vehicle.ownerShares.map((share) => ({
      key: share.userId,
      text: `${share.displayName ?? "Unnamed owner"} · ${(share.shareBp / 100).toString()}% profit share`,
      amounts: { profit: parse(share.profitShareMinor) },
    })),
    ...(lateFacts.length > 0
      ? [{ key: "late-note", text: LATE_FACTS_NOTE, heading: true as const }]
      : []),
    ...lateFacts.map((fact) => ({
      key: `${fact.id}-${fact.line}`,
      text: fact.label,
      belongsTo: fact.belongsToPeriodStart,
      label: (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {fact.label}
          <Badge variant="neutral">Belongs to {formatPeriodLabel(fact.belongsToPeriodStart)}</Badge>
        </span>
      ),
      amounts: { [fact.sign === "earned" ? "earned" : "spent"]: parse(fact.amountMinor) },
    })),
    ...(cameToNothing(vehicle) ? [{ key: "nothing", text: NOTHING_EARNED_OR_SPENT }] : []),
  ];
}

export const NO_VEHICLES_LISTED = "No vehicles to show for these dates";

/** GAP-251: a month before any vehicle's first entry lists none. True for a manager with no vehicle shared that month too. */
function NoVehicles() {
  return <p className="text-body text-ink-muted">{NO_VEHICLES_LISTED}</p>;
}

/** The chart view of UC-70 and UC-73. On a phone it is the only view showing, so it also names the vehicles that have no bar. `memo`, because a chart drawn again plays its opening again. */
export const VehicleReportChart = memo(function VehicleReportChart({
  vehicles,
  wide,
}: {
  vehicles: VehicleReportRow[];
  wide: boolean;
}) {
  if (vehicles.length === 0) return wide ? null : <NoVehicles />;
  const data = toChartData(vehicles);
  const withoutBar = wide ? [] : vehicles.filter((v) => v.noEntriesYet);
  return (
    <>
      {data.length > 0 ? <HorizontalBarChart data={data} fitLabels={wide} /> : null}
      {withoutBar.map((v) => (
        <p key={v.vehicleId} className="flex flex-wrap justify-between gap-x-2 py-1 text-body-sm">
          <span className="text-ink-secondary">{v.registration}</span>
          <NotAvailable reason={NO_ENTRIES_YET} />
        </p>
      ))}
    </>
  );
});

/** The table view of UC-70 and UC-73: a card per vehicle on a phone, one table with its totals on a wide screen and on paper. */
export function VehicleReportTable({
  vehicles,
  paper = false,
}: {
  vehicles: VehicleReportRow[];
  paper?: boolean;
}) {
  if (vehicles.length === 0) return <NoVehicles />;
  return (
    <ReportTable
      columns={VEHICLE_COLUMNS}
      rows={vehicles}
      rowKey={(row) => row.vehicleId}
      card={(row) => <VehicleRow vehicle={row} />}
      detail={toDetailLines}
      totalLabel="All vehicles"
      sortable
      paper={paper}
    />
  );
}

/** §7.11/TwoBalances: same direction markers as VehicleRow's own Earned/Spent; profit is a derived net, left unmarked. */
export function VehicleKpiTiles({ vehicles }: { vehicles: VehicleReportRow[] }) {
  const totals = toKpiTotals(vehicles);
  // GAP-251: with entries for no vehicle at all, a total of Rs 0 is no more a
  // figure than the zeros it adds up.
  const known = vehicles.some((v) => !v.noEntriesYet);
  const figure = (value: Minor) =>
    known ? (
      <Money value={value} />
    ) : (
      <NotAvailable
        reason={vehicles.length === 0 ? NO_VEHICLES : NO_ENTRIES_YET}
        className="font-normal"
      />
    );
  return (
    <div className="grid grid-cols-3 gap-2">
      <StatTile
        label="Earned"
        value={figure(totals.earnedMinor)}
        className="border-l-[3px] border-l-brand"
      />
      <StatTile
        label="Spent"
        value={figure(totals.costsMinor)}
        className="border-l-[3px] border-l-direction-payable"
      />
      <StatTile label="Profit" value={figure(totals.profitMinor)} />
    </div>
  );
}

/**
 * The month, and whether it is still open, on every row: a column of words
 * is in no sum, and still says it once the file is renamed, sorted or added
 * to another month's.
 */
function withMonth({ headers, rows }: FileTable, month: string): FileTable {
  return { headers: [...headers, "Month"], rows: rows.map((row) => [...row, month]) };
}

function PeriodPickerSheet({
  periods,
  currentPeriodId,
  open,
  onOpenChange,
  onSelect,
}: {
  periods: AccountingPeriodListRow[];
  currentPeriodId: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (periodId: string) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Choose a month">
      <div className="flex flex-col gap-1 pb-2">
        {periods.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => {
              onSelect(p.id);
              onOpenChange(false);
            }}
            className={cn(
              "min-h-tap rounded-sm px-3 text-left text-body",
              rowButtonFocus,
              p.id === currentPeriodId
                ? "bg-brand-wash text-brand-ink"
                : "text-ink-primary active:bg-brand-wash",
            )}
          >
            {formatShortDate(p.periodStart)} – {formatShortDate(p.periodEnd)}
            {p.status === "open" ? " (open)" : ""}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

/**
 * UC-70 / `GET /api/reports/vehicle-month` — a listed vehicle's figures are
 * always computable; what can be missing is a vehicle, before its first entry
 * (GAP-251). `periodId` defaults to the
 * currently-open period once the period list resolves — the same list
 * feeds this screen's own picker, so it is one fetch for both (B4-REPORTS-
 * DESIGN.md §5.2).
 */
export function VehicleMonthReportScreen({
  periodId,
  onPeriodChange,
  onBack,
}: VehicleMonthReportScreenProps) {
  const api = useApi();
  const [pickerOpen, setPickerOpen] = useState(false);

  const periodsQuery = useQuery({
    queryKey: ["accounting-period"],
    queryFn: () => api.get<AccountingPeriodListRow[]>("/api/accounting-period"),
  });

  const resolvedPeriodId =
    periodId ??
    periodsQuery.data?.find((p) => p.status === "open")?.id ??
    periodsQuery.data?.[0]?.id;

  const readMonth = () => {
    // `enabled` below never lets this run while undefined — narrowed here
    // rather than asserted, so a future edit dropping `enabled` fails loud.
    if (resolvedPeriodId === undefined) throw new Error("no period resolved yet");
    return api.get<VehicleMonthResponse>(`/api/reports/vehicle-month?periodId=${resolvedPeriodId}`);
  };
  // Only a month the list says is closed is final, and it stays closed (W-35).
  const closed = periodsQuery.data?.find((p) => p.id === resolvedPeriodId)?.status === "closed";
  // Asked for beside the list, never after it, so nothing here makes the month show later.
  const sharedKey = ["reports", "vehicle-month", resolvedPeriodId];
  const sharedQuery = useQuery({
    queryKey: sharedKey,
    queryFn: readMonth,
    enabled: resolvedPeriodId !== undefined && !closed,
  });
  // Those may be from before the month closed, so a closed month is read once
  // more now that it is known to be. Until that lands they stay on screen, and
  // are not handed over.
  const closedQuery = useQuery({
    queryKey: [...sharedKey, "closed"],
    queryFn: readMonth,
    enabled: closed,
    placeholderData: () => sharedQuery.data,
    // The same figures stay the same object, so nothing on screen is drawn again for them.
    structuralSharing: (last, next) => replaceEqualDeep(last ?? sharedQuery.data, next),
  });
  // If it never lands, the figures already read are still worth showing.
  const showsClosed = closed && !(closedQuery.isLoadingError && sharedQuery.data !== undefined);
  const canHandOver = !closed || (showsClosed && !closedQuery.isPlaceholderData);
  const periodsState = useQueryState(periodsQuery);
  const sharedState = useQueryState(sharedQuery);
  const closedState = useQueryState(closedQuery);
  const reportState = showsClosed ? closedState : sharedState;

  // GAP-101: `periodsQuery` failing is the primary cause — without it
  // `resolvedPeriodId` never resolves, so `sharedQuery` stays `idle`
  // forever, not `pending`. Checked first so the real cause is what's shown.
  if (periodsState.kind === "error") {
    return (
      <ReportScreen
        title="How was this month"
        onBack={onBack}
        table={
          <QueryStateFailure
            error={periodsState.error}
            retry={periodsState.retry}
            of="the accounting periods"
          />
        }
      />
    );
  }
  if (reportState.kind === "error") {
    return (
      <ReportScreen
        title="How was this month"
        onBack={onBack}
        table={
          <QueryStateFailure
            error={reportState.error}
            retry={reportState.retry}
            of="how this month went"
          />
        }
      />
    );
  }
  if (reportState.kind !== "ready" || periodsState.kind !== "ready") {
    return (
      <ReportScreen
        title="How was this month"
        onBack={onBack}
        table={<p className="text-body text-ink-muted">Loading how this month went…</p>}
      />
    );
  }

  const report = reportState.data;
  const periods = periodsState.data;
  const { periodStart, periodEnd } = report.period;

  return (
    <>
      <ReportScreen
        arrangement="roomy"
        title="How was this month"
        subtitle={`${formatShortDate(report.period.periodStart)} – ${formatShortDate(report.period.periodEnd)}`}
        onBack={onBack}
        summary={
          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="min-h-tap self-start rounded-sm border border-transparent bg-surface-sunken px-3 text-body text-ink-primary"
            >
              {formatShortDate(report.period.periodStart)} –{" "}
              {formatShortDate(report.period.periodEnd)} ▾
            </button>
            <VehicleKpiTiles vehicles={report.vehicles} />
          </div>
        }
        chart={(wide) => <VehicleReportChart vehicles={report.vehicles} wide={wide} />}
        table={<VehicleReportTable vehicles={report.vehicles} />}
        output={
          report.vehicles.length === 0 || !canHandOver
            ? undefined
            : {
                dates: datesOfMonth(periodStart, periodEnd, !closed),
                readAt: (showsClosed ? closedQuery : sharedQuery).dataUpdatedAt,
                file: () =>
                  withMonth(
                    toFileTable({
                      columns: VEHICLE_COLUMNS,
                      rows: report.vehicles,
                      detail: toDetailLines,
                      detailColumns: ["earned", "spent", "profit"],
                      detailMonths: true,
                    }),
                    `${periodStart} to ${periodEnd}${closed ? "" : " (open)"}`,
                  ),
                paper: <VehicleReportTable vehicles={report.vehicles} paper />,
              }
        }
      />
      <PeriodPickerSheet
        periods={periods}
        currentPeriodId={resolvedPeriodId}
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onSelect={onPeriodChange}
      />
    </>
  );
}
