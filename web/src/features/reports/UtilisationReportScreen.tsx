import { parse } from "@fleetsettle/shared";
import type { UtilisationResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { Money } from "../../components/Money.js";
import { NotAvailable } from "../../components/NotAvailable.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { StatTile } from "../../design/primitives/StatTile.js";
import { useApi } from "../../lib/ApiContext.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { ReportScreen } from "./ReportScreen.js";
import { VehicleReportControls, type VehicleReportParams } from "./VehicleReportControls.js";

export interface UtilisationReportScreenProps extends VehicleReportParams {
  onBack: () => void;
}

function statFor(report: UtilisationResponse, key: "earningDays" | "idleDays" | "offRoadDays") {
  // eslint-disable-next-line no-restricted-syntax -- a day count, not money
  return report[key].toString();
}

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

  return (
    <ReportScreen
      title="How hard is each vehicle working"
      subtitle={`${from} – ${to}`}
      onBack={onBack}
      controls={paramsForm}
      table={
        <div className="flex flex-col gap-4 pt-1">
          <StatTile
            label="Revenue per available day"
            size="hero"
            value={
              report.revenuePerAvailableDayMinor === null ? (
                <NotAvailable reason="no available day in this window" />
              ) : (
                <Money value={parse(report.revenuePerAvailableDayMinor)} />
              )
            }
          />
          <div className="grid grid-cols-3 gap-3">
            <StatTile label="Earning" value={statFor(report, "earningDays")} />
            <StatTile label="Idle" value={statFor(report, "idleDays")} />
            <StatTile label="Off the road" value={statFor(report, "offRoadDays")} />
          </div>
        </div>
      }
    />
  );
}
