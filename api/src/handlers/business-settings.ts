import { toWire, type Minor } from "@fleetsettle/shared";
import type { RouteHandler } from "@hono/zod-openapi";
import { requireBusinessId, requireCapability } from "../auth/context.js";
import { changeBusinessSettings } from "../domain/business-settings.js";
import { NotFoundError, ValidationError } from "../errors/app-error.js";
import { findBusinessSettings, type BusinessSettingsRow } from "../queries/business.js";
import type {
  getBusinessSettingsRoute,
  updateBusinessSettingsRoute,
} from "../route-defs/business-settings.js";
import type { Env } from "../types.js";

function toResponse(row: BusinessSettingsRow) {
  return {
    autoWaiveThresholdMinor: toWire(row.autoWaiveThresholdMinor as Minor),
    depositHoldDays: row.depositHoldDays,
    paperworkWarnDays: row.paperworkWarnDays,
    holdExpiryDays: row.holdExpiryDays,
  };
}

/** F-1.12: owners only, the same as the write — the screen is hidden from a manager entirely (UI M-40), so there is no read-only view to serve him. */
export const getBusinessSettingsHandler: RouteHandler<
  typeof getBusinessSettingsRoute,
  Env
> = async (c) => {
  requireCapability(c, "manageBusinessSettings");
  const row = await findBusinessSettings(c.get("reader"), requireBusinessId(c));
  if (!row) throw new NotFoundError("No settings for this business");
  return c.json(toResponse(row), 200);
};

/** F-1.12/W-75: writes only the fields sent; a body naming none is "Nothing to change", not a silent 200. */
export const updateBusinessSettingsHandler: RouteHandler<
  typeof updateBusinessSettingsRoute,
  Env
> = async (c) => {
  requireCapability(c, "manageBusinessSettings");
  const businessId = requireBusinessId(c);
  const body = c.req.valid("json");

  const patch = Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== undefined),
  ) as Partial<BusinessSettingsRow>;
  if (Object.keys(patch).length === 0) throw new ValidationError("Nothing to change");

  const row = await changeBusinessSettings(c.get("writer"), businessId, patch);
  return c.json(toResponse(row), 200);
};
