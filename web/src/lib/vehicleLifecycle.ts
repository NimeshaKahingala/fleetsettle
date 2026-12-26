import type { VehicleResponse } from "@fleetsettle/shared/schemas";
import type { BadgeProps } from "../design/primitives/Badge.js";

/** Shared so a vehicle's list row and its own screen say the same word (GAP-258). */
export const VEHICLE_LIFECYCLE_LABEL: Record<VehicleResponse["lifecycle"], string> = {
  active: "Active",
  archived: "Archived",
  disposed: "Disposed",
};

export const VEHICLE_LIFECYCLE_VARIANT: Record<
  VehicleResponse["lifecycle"],
  BadgeProps["variant"]
> = {
  active: "good",
  archived: "warning",
  disposed: "critical",
};
