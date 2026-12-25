import { toWire, type Minor } from "@fleetsettle/shared";
import type { RouteHandler } from "@hono/zod-openapi";
import { requireBusinessId, requireCapability, requireDriverId } from "../auth/context.js";
import { computeObligationStatus } from "../domain/obligation-status.js";
import { getDriverOwnView, type DriverOwnView } from "../domain/driver-view.js";
import type { DepositMovementHistoryRow } from "../queries/driver-money.js";
import type { getDriverViewRoute } from "../route-defs/driver-view.js";
import type { Env } from "../types.js";

/** One deposit movement on the wire — the driver's view and (GAP-231) the customer's deposit read share it, so the two screens can never describe the same movement differently. */
export function toDepositMovementResponse(m: DepositMovementHistoryRow) {
  return {
    id: m.id,
    movementType: m.movementType,
    amountMinor: toWire(m.amountMinor as Minor),
    occurredOn: m.occurredOn,
    reason: m.reason,
    belongsToPeriodStart: m.belongsToPeriodStart,
    voidedAt: m.voidedAt,
    voidedReason: m.voidedReason,
  };
}

/** Shared with A5's staff-facing twin (`getDriverHistoryHandler` in `handlers/driver.ts`) — one wire shape for one domain view, never mirrored by hand. */
export function toDriverViewResponse(view: DriverOwnView) {
  return {
    owedToUsMinor: toWire(view.owedToUsMinor as Minor),
    owedByUsMinor: toWire(view.owedByUsMinor as Minor),
    days: view.days.map((d) => ({
      businessDate: d.businessDate,
      state: d.state,
      earnedMinor: toWire(d.earnedMinor as Minor),
      receivedMinor: toWire(d.receivedMinor as Minor),
      lostReason: d.lostReason,
    })),
    trips: view.trips.map((t) => ({
      id: t.id,
      vehicleId: t.vehicleId,
      closingDate: t.closingDate,
      agreedAmountMinor: toWire(t.agreedAmountMinor as Minor),
      driverFeeMinor: toWire(t.driverFeeMinor as Minor),
    })),
    advances: view.advances.map((a) => ({
      id: a.id,
      amountMinor: toWire(a.amountMinor as Minor),
      issuedOn: a.issuedOn,
      status: a.status,
    })),
    offsets: view.offsets.map((o) => ({
      id: o.id,
      amountMinor: toWire(o.amountMinor as Minor),
      occurredOn: o.occurredOn,
      voidedAt: o.voidedAt,
      voidedReason: o.voidedReason,
    })),
    deposit: view.deposit
      ? {
          id: view.deposit.id,
          status: view.deposit.status,
          heldMinor: toWire(view.deposit.heldMinor as Minor),
          movements: view.deposit.movements.map(toDepositMovementResponse),
        }
      : null,
    owedToUsObligations: view.owedToUsObligations.map((o) => ({
      id: o.id,
      kind: o.kind,
      dueOn: o.dueOn,
      effectiveDueOn: o.effectiveDueOn,
      amountMinor: toWire(o.amountMinor as Minor),
      settledMinor: toWire(o.settledMinor as Minor),
      waivedMinor: toWire(o.waivedMinor as Minor),
      writtenOffMinor: toWire(o.writtenOffMinor as Minor),
      status: computeObligationStatus(
        o.amountMinor,
        o.settledMinor,
        o.waivedMinor,
        o.writtenOffMinor,
      ),
    })),
  };
}

/** F-6.8/UC-59/W-13. `viewOwnData` (linked driver only) — the entire security boundary is `requireDriverId` resolving the caller's own row; there is no path by which this could read another driver's data. */
export const getDriverViewHandler: RouteHandler<typeof getDriverViewRoute, Env> = async (c) => {
  requireCapability(c, "viewOwnData");

  const businessId = requireBusinessId(c);
  const driverId = requireDriverId(c);
  const { from, to } = c.req.valid("query");

  const view = await getDriverOwnView(c.get("reader"), businessId, driverId, from, to);

  return c.json(toDriverViewResponse(view), 200);
};
