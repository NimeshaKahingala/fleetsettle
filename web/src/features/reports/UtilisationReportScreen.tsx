import { parse } from "@fleetsettle/shared";
import type { UtilisationResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { Money } from "../../components/Money.js";
import { NotAvailable } from "../../components/NotAvailable.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { StatTile } from "../../design/primitives/StatTile.js";
import { useApi } from "../../lib/ApiContext.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { NOT_RECORDED, toFileTable } from "./reportCsv.js";
import { datesBetween, useRegistration } from "./reportOutput.js";
import { ReportScreen } from "./ReportScreen.js";
import {
  ReportTable,
  type ReportFileColumn,
  type ReportTableFigureColumn,
  type ReportTableMoneyColumn,
} from "./ReportTable.js";
import { VehicleReportControls, type VehicleReportParams } from "./VehicleReportControls.js";

export interface UtilisationReportScreenProps extends VehicleReportParams {
  onBack: () => void;
}

const REVENUE: ReportTableMoneyColumn<UtilisationResponse> = {
  key: "revenue",
  header: "Revenue per available day",
  align: "end",
  money: (row) =>
    row.revenuePerAvailableDayMinor === null ? null : parse(row.revenuePerAvailableDayMinor),
  unavailable: "no available day in this window",
};

function dayColumn(
  key: "earningDays" | "idleDays" | "offRoadDays",
  header: string,
): ReportTableFigureColumn<UtilisationResponse> {
  return {
    key,
    header,
    align: "end",
    // eslint-disable-next-line no-restricted-syntax -- a day count, not money
    figure: (row) => row[key].toString(),
    unavailable: NOT_RECORDED,
    unit: "days",
  };
}

const DAYS = [
  dayColumn("earningDays", "Earning"),
  dayColumn("idleDays", "Idle"),
  dayColumn("offRoadDays", "Off the road"),
];

/** Tiles on screen, one row on paper and in the file. */
const COLUMNS: ReportFileColumn<UtilisationResponse>[] = [REVENUE, ...DAYS];

/**
 * UC-79 / `GET /api/reports/utilisation` — "the comparison it exists to
 * enable: revenue per available day across arrangements" (UC-79's own
 * text), so that figure leads as a hero `StatTile`; the three day counts
 * sit beneath it as an ordinary row. `revenuePerAvailableDayMinor: null`
 * (GAP-19, W-56) renders `NotAvailable`, never a guessed `Rs 0` — the whole
 * window off the road is a real, if unlikely, case. Owner/owner-manager
 * only, the same `viewOwnerOnlyReports` gate the route itself enforces.
 */
export function UtilisationReportScreen({
  vehicleId,
  from,
  to,
  today,
  onParamsChange,
  onBack,
}: UtilisationReportScreenProps) {
  const api = useApi();

  const reportQuery = useQuery({
    queryKey: ["reports", "utilisation", vehicleId, from, to],
    queryFn: () => {
      if (vehicleId === undefined) throw new Error("no vehicle chosen yet");
      return api.get<UtilisationResponse>(
        `/api/reports/utilisation?vehicleId=${vehicleId}&from=${from}&to=${to}`,
      );
    },
    enabled: vehicleId !== undefined,
  });
  const reportState = useQueryState(reportQuery);
  const registration = useRegistration(vehicleId);

  const paramsForm = (
    <VehicleReportControls
      {...(vehicleId !== undefined ? { vehicleId } : {})}
      from={from}
      to={to}
      today={today}
      onParamsChange={onParamsChange}
    />
  );

  if (vehicleId === undefined) {
    return (
      <ReportScreen
        title="How hard is each vehicle working"
        onBack={onBack}
        controls={paramsForm}
        table={null}
      />
    );
  }

  if (reportState.kind === "error") {
    return (
      <ReportScreen
        title="How hard is each vehicle working"
        subtitle={`${from} – ${to}`}
        onBack={onBack}
        controls={paramsForm}
        table={
          <>
            <QueryStateFailure
              error={reportState.error}
              retry={reportState.retry}
              of="this vehicle's utilisation"
            />
          </>
        }
      />
    );
  }

  if (reportState.kind !== "ready") {
    return (
      <ReportScreen
        title="How hard is each vehicle working"
        subtitle={`${from} – ${to}`}
        onBack={onBack}
        controls={paramsForm}
        table={
          <>
            <p className="text-body text-ink-muted">Loading…</p>
          </>
        }
      />
    );
  }

  const report = reportState.data;
  const revenue = REVENUE.money(report);

  return (
    <ReportScreen
      title="How hard is each vehicle working"
      subtitle={`${from} – ${to}`}
      onBack={onBack}
      controls={paramsForm}
      table={
        <div className="flex flex-col gap-4 pt-1">
          <StatTile
            label={REVENUE.header}
            size="hero"
            value={
              revenue === null ? (
                <NotAvailable reason={REVENUE.unavailable ?? NOT_RECORDED} />
              ) : (
                <Money value={revenue} />
              )
            }
          />
          <div className="grid grid-cols-3 gap-3">
            {DAYS.map((column) => (
              <StatTile key={column.key} label={column.header} value={column.figure(report)} />
            ))}
          </div>
        </div>
      }
      output={
        registration === undefined
          ? undefined
          : {
              dates: datesBetween(from, to),
              vehicle: registration,
              file: () => toFileTable({ columns: COLUMNS, rows: [report] }),
              paper: (
                <ReportTable
                  columns={COLUMNS}
                  rows={[report]}
                  rowKey={(row) => row.vehicleId}
                  paper
                />
              ),
            }
      }
    />
  );
}
