import type { BusinessDate } from "@fleetsettle/shared";
import type { LostDaysResponse } from "@fleetsettle/shared/schemas";
import { Money } from "../../../components/Money.js";
import { Provisional } from "../../../components/Provisional.js";
import { formatPeriodLabel } from "../../../lib/formatPeriodLabel.js";
import type { QueryState } from "../../../lib/useQueryState.js";
import {
  toDriverTotals,
  toMonthChartData,
  toReasonChartData,
} from "../../reports/LostDaysReportScreen.js";
import { scaleOver } from "../compareMonths.js";
import { MonthColumns } from "./MonthColumns.js";
import { Lead, Panel, PanelBody } from "./Panel.js";
import { calendarMonths } from "./trend.js";

export interface LostDaysPanelProps {
  state: QueryState<LostDaysResponse>;
  from: BusinessDate;
  to: BusinessDate;
  openMonth: string | undefined;
  onOpen: () => void;
}

const days = (n: number) => `${n.toString()} ${n === 1 ? "day" : "days"}`;

/**
 * M-52: UC-76 over the span. Out of `ran + lost`, which the report already
 * works out. **By driver, because that is what the report counts by**: it does
 * not say which vehicle lost a day, so neither does this.
 */
export function LostDaysPanel({ state, from, to, openMonth, onOpen }: LostDaysPanelProps) {
  return (
    <Panel title="Lost days" report={{ name: "Lost days", open: onOpen }}>
      <PanelBody state={state} of="lost days">
        {(report) => <Figures report={report} from={from} to={to} openMonth={openMonth} />}
      </PanelBody>
    </Panel>
  );
}

function Figures({
  report,
  from,
  to,
  openMonth,
}: Omit<LostDaysPanelProps, "state" | "onOpen"> & { report: LostDaysResponse }) {
  const drivers = toDriverTotals(report.byWeekday).sort((a, b) => b.lost - a.lost);
  if (drivers.length === 0) {
    return (
      <p className="text-body-sm text-ink-secondary">
        No daily-lease days recorded as run or lost in these months.
      </p>
    );
  }
  const lost = drivers.reduce((sum, d) => sum + d.lost, 0);
  const eligible = drivers.reduce((sum, d) => sum + d.leaseEligible, 0);
  const byMonth = new Map(toMonthChartData(report.byMonth).map((m) => [m.id, m.value]));
  const months = calendarMonths(from, to).map((month) => {
    const count = byMonth.get(month);
    return {
      key: month,
      name: formatPeriodLabel(`${month}-01`),
      count,
      open: openMonth !== undefined && openMonth.slice(0, 7) === month,
    };
  });
  const reasons = toReasonChartData(report.byReason);
  const lead = `${lost.toString()} of ${days(eligible)}`;

  return (
    <>
      <Lead label="Lost, out of days that could have run">
        {openMonth !== undefined ? <Provisional>{lead}</Provisional> : lead}
      </Lead>
      <MonthColumns
        scale={scaleOver(months.flatMap((m) => (m.count === undefined ? [] : [BigInt(m.count)])))}
        months={months.map((m) => ({
          key: m.key,
          label: m.name.slice(0, 3),
          value: m.count === undefined ? undefined : BigInt(m.count),
          ...(m.count !== undefined ? { mark: m.count.toString() } : {}),
          open: m.open,
        }))}
      />
      <ul className="sr-only">
        {months.map((m) => (
          <li key={m.key}>
            {m.name}:{" "}
            {m.count === undefined
              ? "no daily-lease day recorded as run or lost"
              : `${days(m.count)} lost`}
          </li>
        ))}
      </ul>
      <p className="text-caption text-ink-secondary">
        A dash is a month with no daily-lease day recorded as run or lost.
        {openMonth !== undefined ? ` ${formatPeriodLabel(openMonth)} is still open.` : ""}
      </p>
      <table className="w-full border-collapse text-body-sm">
        <thead>
          <tr className="border-b border-line-strong text-label text-ink-secondary">
            <th scope="col" className="py-2 pr-3 text-left font-medium">
              Driver
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Lost / eligible
            </th>
            <th scope="col" className="py-2 pl-3 text-right font-medium">
              Value
            </th>
          </tr>
        </thead>
        <tbody>
          {drivers.map((d) => (
            <tr key={d.driverId} className="h-10 border-b border-line-hairline last:border-b-0">
              <th scope="row" className="pr-3 text-left font-normal text-ink-secondary">
                {d.driverName ?? "Unnamed driver"}
              </th>
              <td className="px-3 text-right whitespace-nowrap tabular-nums">
                {d.lost} / {d.leaseEligible}
              </td>
              <td className="pl-3 text-right whitespace-nowrap">
                <Money value={d.lostValueMinor} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {reasons.length > 0 ? (
        <p className="text-body-sm text-ink-secondary">
          Why: {reasons.map((r) => `${r.label} ${r.formattedValue}`).join(", ")}
        </p>
      ) : null}
    </>
  );
}
