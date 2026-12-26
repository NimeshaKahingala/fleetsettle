import { parse } from "@fleetsettle/shared";
import type { VehicleYearResponse } from "@fleetsettle/shared/schemas";
import { Money } from "../../../components/Money.js";
import { NotAvailable } from "../../../components/NotAvailable.js";
import { Provisional } from "../../../components/Provisional.js";
import { formatPeriodLabel } from "../../../lib/formatPeriodLabel.js";
import { formatShortDate } from "../../../lib/formatShortDate.js";
import type { QueryState } from "../../../lib/useQueryState.js";
import {
  NO_ENTRIES_YET,
  NO_VEHICLES,
  toKpiTotals,
} from "../../reports/VehicleMonthReportScreen.js";
import { AmountBar } from "../AmountBar.js";
import { AmountWithWord } from "../MonthComparison.js";
import { axisOver } from "../compareMonths.js";
import { Lead, Line, Panel, PanelBody } from "./Panel.js";

export interface VehicleProfitPanelProps {
  state: QueryState<VehicleYearResponse>;
  /** `period_start` of the month still open inside the span, if one is. */
  openMonth: string | undefined;
  /** That month's last day, once it has passed: what is dated later is still recorded in it. */
  endedOn: string | undefined;
  /** Late entries from before the span move the months' figures, and this report leaves them out. */
  lateFromBefore: boolean;
  onOpen: () => void;
}

/** M-52: which vehicle made it. "How was the year" over the dashboard's span, most profit first. */
export function VehicleProfitPanel({ state, onOpen, ...notes }: VehicleProfitPanelProps) {
  return (
    <Panel title="Profit by vehicle" report={{ name: "How was the year", open: onOpen }}>
      <PanelBody state={state} of="how the year went">
        {(report) => <Figures report={report} {...notes} />}
      </PanelBody>
    </Panel>
  );
}

function Figures({
  report,
  openMonth,
  endedOn,
  lateFromBefore,
}: { report: VehicleYearResponse } & Omit<VehicleProfitPanelProps, "state" | "onOpen">) {
  const recorded = report.vehicles
    .filter((v) => !v.noEntriesYet)
    .map((v) => ({ ...v, profit: parse(v.profitMinor) }))
    .sort((a, b) => (a.profit === b.profit ? 0 : a.profit < b.profit ? 1 : -1));
  const without = report.vehicles.filter((v) => v.noEntriesYet);
  const totals = toKpiTotals(report.vehicles);
  const axis = axisOver(recorded.map((v) => v.profit));
  const total = <AmountWithWord value={totals.profitMinor} />;

  return (
    <>
      <Lead label="All vehicles">
        {recorded.length === 0 ? (
          <NotAvailable
            reason={report.vehicles.length === 0 ? NO_VEHICLES : NO_ENTRIES_YET}
            className="font-normal"
          />
        ) : openMonth !== undefined ? (
          <Provisional className="items-baseline gap-1">{total}</Provisional>
        ) : (
          total
        )}
      </Lead>
      {recorded.length > 0 ? (
        <p className="text-body-sm text-ink-secondary">
          Earned <Money value={totals.earnedMinor} />, spent <Money value={totals.costsMinor} />
        </p>
      ) : null}
      <div>
        {recorded.map((v) => (
          <div
            key={v.vehicleId}
            className="flex min-h-10 items-center gap-3 border-b border-line-hairline text-body-sm"
          >
            <span className="w-24 shrink-0 text-ink-secondary">{v.registration}</span>
            <AmountBar value={v.profit} scale={axis.scale} className="min-w-0 flex-1" />
            <span className="shrink-0 text-right" style={{ minWidth: axis.amountWidth }}>
              <AmountWithWord value={v.profit} cents={axis.cents} />
            </span>
          </div>
        ))}
        {without.map((v) => (
          <Line key={v.vehicleId} label={v.registration}>
            <NotAvailable reason={NO_ENTRIES_YET} />
          </Line>
        ))}
        {/* W-32: beneath the vehicles, never taken off any of them. */}
        <Line label="Overheads (no vehicle)" note="Not taken off the profit above">
          <Money value={parse(report.overheadsMinor)} />
        </Line>
      </div>
      {openMonth !== undefined ? (
        <p className="text-caption text-ink-secondary">
          Includes {formatPeriodLabel(openMonth)}, still open.
        </p>
      ) : null}
      {/* Always said, and never that they do differ: some causes cannot be seen from here. Money
          from an insurer goes by the day it came in both, whichever month was open. */}
      <p className="text-caption text-ink-secondary">
        This counts each entry on its own date. Apart from money from an insurer, Profit by month
        counts each entry in the month that was open when it was recorded, so the two can add up to
        different amounts.
      </p>
      {openMonth !== undefined && endedOn !== undefined ? (
        <p className="text-caption text-ink-secondary">
          {formatPeriodLabel(openMonth)} has ended but is still open. Entries dated after{" "}
          {formatShortDate(endedOn)}, apart from money from an insurer, are counted in that month
          above, and not here.
        </p>
      ) : null}
      {lateFromBefore ? (
        <p className="text-caption text-ink-secondary">
          The months above also hold late entries from before {formatPeriodLabel(report.from)},
          which are not counted here.
        </p>
      ) : null}
    </>
  );
}
