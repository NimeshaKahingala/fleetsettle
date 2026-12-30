import type { BusinessDate } from "@fleetsettle/shared";
import type { VehicleResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { EntityPicker, type EntityOption } from "../../components/EntityPicker.js";
import { QueryStateFailure } from "../../components/QueryState.js";
import { useApi } from "../../lib/ApiContext.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { ReportDateRangeFields } from "./ReportDateRangeFields.js";

export interface VehicleReportParams {
  vehicleId?: string;
  from: BusinessDate;
  to: BusinessDate;
  today: BusinessDate;
  onParamsChange: (params: { vehicleId: string; from: BusinessDate; to: BusinessDate }) => void;
}

/** The vehicle and date fields of a report about one vehicle over a window (UC-72, UC-79). */
export function VehicleReportControls({
  vehicleId,
  from,
  to,
  today,
  onParamsChange,
}: VehicleReportParams) {
  const api = useApi();
  const vehiclesQuery = useQuery({
    queryKey: ["vehicle"],
    queryFn: () => api.get<VehicleResponse[]>("/api/vehicle"),
  });
  const vehiclesState = useQueryState(vehiclesQuery);

  const options: EntityOption[] = (vehiclesQuery.data ?? []).map((v) => ({
    id: v.id,
    label: v.registration,
  }));

  return (
    <div className="flex flex-col gap-3" data-view-fields>
      {vehiclesState.kind === "error" ? (
        <QueryStateFailure
          error={vehiclesState.error}
          retry={vehiclesState.retry}
          of="the vehicle list"
        />
      ) : null}
      <EntityPicker
        label="Vehicle"
        options={options}
        value={options.find((v) => v.id === vehicleId) ?? null}
        onChange={(option) => onParamsChange({ vehicleId: option.id, from, to })}
      />
      <ReportDateRangeFields
        from={from}
        to={to}
        today={today}
        onParamsChange={(range) => {
          if (vehicleId !== undefined) onParamsChange({ vehicleId, ...range });
        }}
      />
    </div>
  );
}
