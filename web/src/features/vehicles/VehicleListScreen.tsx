import type { BusinessDate } from "@fleetsettle/shared";
import type { VehicleResponse } from "@fleetsettle/shared/schemas";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { QueryStateFailure } from "../../components/QueryState.js";
import { Badge } from "../../design/primitives/Badge.js";
import { Card } from "../../design/primitives/Card.js";
import { EntityAvatar } from "../../design/primitives/EntityAvatar.js";
import { usePane } from "../../design/primitives/ListDetail.js";
import { Screen } from "../../design/primitives/Screen.js";
import { Sheet } from "../../design/primitives/Sheet.js";
import { useApi } from "../../lib/ApiContext.js";
import { ARRANGEMENT_BADGE_VARIANT, ARRANGEMENT_LABEL } from "../../lib/arrangementLabel.js";
import { cn } from "../../lib/cn.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { VEHICLE_LIFECYCLE_LABEL, VEHICLE_LIFECYCLE_VARIANT } from "../../lib/vehicleLifecycle.js";
import { CreateVehicleForm } from "./CreateVehicleForm.js";

export interface VehicleListScreenProps {
  today: BusinessDate;
  /** The vehicle the URL names; `null` or absent when it names none. */
  selectedId?: string | null;
  onSelectVehicle: (vehicle: VehicleResponse) => void;
}

/** F-1.1's list — the Vehicles tab (§3.1): list → vehicle → overview. */
export function VehicleListScreen({
  today,
  selectedId = null,
  onSelectVehicle,
}: VehicleListScreenProps) {
  const api = useApi();
  // The pane is narrower than a phone's row, and beside the arrangement every
  // registration was cut short of its number: there the two share the second line.
  const inPane = usePane() === "list";
  const [addOpen, setAddOpen] = useState(false);

  // Beside a detail this screen outlives a route change (Back in the browser),
  // which used to close its sheet by unmounting it.
  useEffect(() => {
    setAddOpen(false);
  }, [selectedId]);

  const vehiclesQuery = useQuery({
    queryKey: ["vehicles"],
    queryFn: () => api.get<VehicleResponse[]>("/api/vehicle"),
  });
  const state = useQueryState(vehiclesQuery);
  const vehicles = vehiclesQuery.data;

  // Opened from a link, or chosen while the window was narrow, the vehicle may
  // be further down than the pane shows. Not until the rows exist and the pane
  // is on screen: before either there is nothing to scroll.
  const selectedRow = useRef<HTMLButtonElement>(null);
  const listed = vehicles !== undefined;
  useEffect(() => {
    if (inPane && listed && selectedId !== null) {
      selectedRow.current?.scrollIntoView({ block: "nearest" });
    }
  }, [inPane, listed, selectedId]);

  return (
    <Screen
      title="Vehicles"
      action={{ label: "Add a vehicle", icon: Plus, onClick: () => setAddOpen(true) }}
    >
      {state.kind === "error" ? (
        <QueryStateFailure error={state.error} retry={state.retry} of="the vehicle list" />
      ) : state.kind !== "ready" ? (
        <p className="text-body-sm text-ink-muted">Loading…</p>
      ) : vehicles !== undefined && vehicles.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {vehicles.map((vehicle) => {
            const selected = vehicle.id === selectedId;
            const outOfUse = vehicle.lifecycle !== "active";
            // Two badges beside the registration would cut it short on a phone too.
            const badgesBelow = inPane || outOfUse;
            const arrangement =
              vehicle.arrangement !== undefined ? (
                <Badge
                  variant={ARRANGEMENT_BADGE_VARIANT[vehicle.arrangement]}
                  className={cn(badgesBelow && "shrink-0")}
                >
                  {ARRANGEMENT_LABEL[vehicle.arrangement] ?? vehicle.arrangement}
                </Badge>
              ) : null;
            const type = (
              // `ink-muted` is under 4.5:1 on the wash.
              <p
                className={cn(
                  "truncate text-body-sm",
                  selected ? "text-ink-secondary" : "text-ink-muted",
                )}
              >
                {vehicle.vehicleType}
              </p>
            );
            return (
              <li key={vehicle.id}>
                <button
                  type="button"
                  onClick={() => onSelectVehicle(vehicle)}
                  aria-current={selected ? "true" : undefined}
                  ref={selected ? selectedRow : undefined}
                  className="w-full text-left"
                >
                  <Card
                    accent={
                      vehicle.arrangement !== undefined
                        ? ARRANGEMENT_BADGE_VARIANT[vehicle.arrangement]
                        : undefined
                    }
                    className={cn(
                      "flex items-center justify-between gap-4",
                      // The edge marker, not the wash, carries it without colour (M-46). On the
                      // right, because the left edge already says the arrangement.
                      selected &&
                        "relative bg-brand-wash after:absolute after:inset-y-2 after:right-0 after:w-1 after:rounded-full after:bg-brand-ink",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <EntityAvatar kind="vehicle" vehicleType={vehicle.vehicleType} />
                      <div className="min-w-0">
                        <p className="truncate text-title text-ink-primary">
                          {vehicle.registration}
                        </p>
                        {badgesBelow ? (
                          <div
                            className={cn(
                              "flex items-center gap-2",
                              outOfUse && "flex-wrap gap-y-1",
                            )}
                          >
                            {type}
                            {arrangement}
                            {outOfUse ? (
                              // The tint over the wash is under 4.5:1; over the surface it is not.
                              <span className="flex shrink-0 rounded-full bg-surface">
                                <Badge variant={VEHICLE_LIFECYCLE_VARIANT[vehicle.lifecycle]}>
                                  {VEHICLE_LIFECYCLE_LABEL[vehicle.lifecycle]}
                                </Badge>
                              </span>
                            ) : null}
                          </div>
                        ) : (
                          type
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {badgesBelow ? null : arrangement}
                      <ChevronRight
                        className={cn("size-4", selected ? "text-ink-secondary" : "text-ink-muted")}
                        aria-hidden
                      />
                    </div>
                  </Card>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-body text-ink-secondary">No vehicles yet.</p>
      )}

      <Sheet
        onOldFigures="typed-only"
        open={addOpen}
        onOpenChange={setAddOpen}
        title="Add a vehicle"
      >
        <CreateVehicleForm
          today={today}
          onCreated={() => {
            setAddOpen(false);
          }}
        />
      </Sheet>
    </Screen>
  );
}
