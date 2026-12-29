import { parse, toDecimal, type BusinessDate } from "@fleetsettle/shared";
import type { VehicleYearResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { Money } from "../../components/Money.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { StatTile } from "../../design/primitives/StatTile.js";
import { useApi } from "../../lib/ApiContext.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { ReportDateRangeFields } from "./ReportDateRangeFields.js";
import { toFileTable, type FileTable } from "./reportCsv.js";
import { datesBetween } from "./reportOutput.js";
import { PaperFigure } from "./ReportPaper.js";
import { ReportScreen } from "./ReportScreen.js";
import {
  NO_VEHICLES,
  NO_VEHICLES_LISTED,
  VEHICLE_COLUMNS,
  VehicleKpiTiles,
  VehicleReportChart,
  VehicleReportTable,
  toDetailLines,
} from "./VehicleMonthReportScreen.js";

export interface VehicleYearReportScreenProps {
  from: BusinessDate;
  to: BusinessDate;
  today: BusinessDate;
  onParamsChange: (params: { from: BusinessDate; to: BusinessDate }) => void;
  onBack: () => void;
}

/** Overheads belong to no vehicle, so they are a row with none, in a column of their own: under "Spent" they would be spread into the vehicles' total. */
function toYearFile(report: VehicleYearResponse): FileTable {
  const { headers, rows } = toFileTable({
    columns: VEHICLE_COLUMNS,
    rows: report.vehicles,
    detail: toDetailLines,
    detailColumns: ["profit"],
  });
  const [, , ...figures] = headers;
  // Overheads with no vehicle beside them: said in the screen's own words, or the empty columns read as nothing earned.
  const none = ["", NO_VEHICLES_LISTED, NO_VEHICLES, NO_VEHICLES, NO_VEHICLES, "", ""];
  return {
    headers: [...headers, "Overheads (Rs)"],
    rows: [
      ...(rows.length === 0 ? [none] : rows.map((row) => [...row, ""])),
      [
        "",
        "Overheads",
        ...figures.map(() => ""),
        { number: toDecimal(parse(report.overheadsMinor)) },
      ],
    ],
  };
}

/**
 * GAP-18/UC-73 / `GET /api/reports/vehicle-year` — "as UC-70, with overheads
 * (UC-66) stated beneath vehicle profit, never spread across it": the same
 * per-vehicle earned/costs/profit/owner-share breakdown
 * `VehicleMonthReportScreen` renders (its own tiles, chart and table
 * reused here rather than re-copied — the row shape is
 * structurally identical between `vehicle-month` and `vehicle-year`), plus
 * the window's own overheads figure as a fourth, unmarked `StatTile`
 * beneath the per-vehicle KPI row — a fourth number placed after the three
 * vehicle ones, never folded into `profitMinor`. Vehicles are missing before
 * their first entry on the same basis as UC-70 (GAP-251). Owner/owner-manager only (`viewOwnerOnlyReports`) — UC-73's own
 * "Sees" line, narrower than UC-70's manager-inclusive audience, so there is
 * no manager-scoped branch here the way `VehicleMonthReportScreen` needs.
 */
export function VehicleYearReportScreen({
  from,
  to,
  today,
  onParamsChange,
  onBack,
}: VehicleYearReportScreenProps) {
  const api = useApi();
  const query = useQuery({
    queryKey: ["reports", "vehicle-year", from, to],
    queryFn: () => api.get<VehicleYearResponse>(`/api/reports/vehicle-year?from=${from}&to=${to}`),
  });
  const state = useQueryState(query);

  const paramsForm = (
    <ReportDateRangeFields from={from} to={to} today={today} onParamsChange={onParamsChange} />
  );

  if (state.kind === "error") {
    return (
      <ReportScreen
        title="How was the year"
        onBack={onBack}
        controls={paramsForm}
        table={
          <div className="pt-1">
            <QueryStateFailure error={state.error} retry={state.retry} of="how the year went" />
          </div>
        }
      />
    );
  }
  if (state.kind !== "ready") {
    return (
      <ReportScreen
        title="How was the year"
        onBack={onBack}
        controls={paramsForm}
        table={
          <div className="pt-1">
            <p className="text-body text-ink-muted">Loading…</p>
          </div>
        }
      />
    );
  }

  const report = state.data;
  const overheads = (
    <StatTile label="Overheads" value={<Money value={parse(report.overheadsMinor)} />} />
  );

  return (
    <ReportScreen
      arrangement="roomy"
      title="How was the year"
      subtitle={`${from} – ${to}`}
      onBack={onBack}
      controls={paramsForm}
      summary={
        <div className="flex flex-col gap-3">
          <VehicleKpiTiles vehicles={report.vehicles} />
          {overheads}
        </div>
      }
      chart={(wide) => <VehicleReportChart vehicles={report.vehicles} wide={wide} />}
      table={(wide) => (
        // The summary already carries overheads where both views show.
        <div className={wide ? undefined : "-mt-1 flex flex-col gap-2"}>
          {wide ? null : overheads}
          <VehicleReportTable vehicles={report.vehicles} />
        </div>
      )}
      output={
        report.vehicles.length === 0 && parse(report.overheadsMinor) === 0n
          ? undefined
          : {
              dates: datesBetween(from, to),
              readAt: query.dataUpdatedAt,
              file: () => toYearFile(report),
              paper: (
                <>
                  <VehicleReportTable vehicles={report.vehicles} paper />
                  <PaperFigure
                    label="Overheads"
                    value={<Money value={parse(report.overheadsMinor)} />}
                  />
                </>
              ),
            }
      }
    />
  );
}
