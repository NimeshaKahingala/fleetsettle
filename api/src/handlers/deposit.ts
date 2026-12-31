import { asBusinessDate, toWire, type Minor } from "@fleetsettle/shared";
import type { RouteHandler } from "@hono/zod-openapi";
import { requireBusinessId, requireCapability, requireUserId } from "../auth/context.js";
import {
  recordDepositMovement,
  releaseHeldDeposit,
  statusesAcceptingMovement,
  takeDriverDeposit,
  voidDepositMovement,
} from "../domain/deposit.js";
import { depositParty } from "../domain/deposit-party.js";
import { NotFoundError } from "../errors/app-error.js";
import { findDriverForBusiness } from "../queries/driver.js";
import type { DepositRow } from "../queries/driver-money.js";
import type {
  recordDepositMovementRoute,
  releaseDepositRoute,
  takeDriverDepositRoute,
  voidDepositMovementRoute,
} from "../route-defs/deposit.js";
import type { Env } from "../types.js";
import { assertNotFutureBusinessDate } from "../validation.js";

function toResponse(
  row: DepositRow,
  heldMinor: bigint,
  movementId: string,
  movementReplacesId: string | null,
) {
  return {
    id: row.id,
    ...depositParty(row),
    status: row.status,
    heldMinor: toWire(heldMinor as Minor),
    movementId,
    movementReplacesId,
  };
}

/** F-6.7/UC-58/W-8. `dailyOperations` (STAFF). */
export const takeDriverDepositHandler: RouteHandler<typeof takeDriverDepositRoute, Env> = async (
  c,
) => {
  requireCapability(c, "dailyOperations");
  const businessId = requireBusinessId(c);
  const userId = requireUserId(c);
  const body = c.req.valid("json");
  const reader = c.get("reader");

  const driver = await findDriverForBusiness(reader, businessId, body.driverId);
  if (!driver) throw new NotFoundError("No such driver in this business");

  assertNotFutureBusinessDate(c, asBusinessDate(body.occurredOn), "occurredOn");

  const { depositId, movementId } = await takeDriverDeposit(c.get("writer"), {
    businessId,
    driverId: body.driverId,
    amountMinor: body.amountMinor,
    occurredOn: asBusinessDate(body.occurredOn),
    userId,
  });

  return c.json(
    toResponse(
      {
        id: depositId,
        businessId,
        partyType: "driver",
        partyCustomerId: null,
        partyDriverId: body.driverId,
        leaseId: null,
        status: "held",
        holdReleaseDate: null,
      },
      body.amountMinor,
      movementId,
      null,
    ),
    201,
  );
};

/** F-2.7/F-6.7. `dailyOperations`. A driver's deposit or a customer's (GAP-231) — the domain write never cared which. */
export const recordDepositMovementHandler: RouteHandler<
  typeof recordDepositMovementRoute,
  Env
> = async (c) => {
  requireCapability(c, "dailyOperations");
  const businessId = requireBusinessId(c);
  const userId = requireUserId(c);
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");

  assertNotFutureBusinessDate(c, asBusinessDate(body.occurredOn), "occurredOn");

  const result = await recordDepositMovement(
    c.get("writer"),
    {
      businessId,
      depositId: id,
      movementType: body.movementType,
      amountMinor: body.amountMinor,
      occurredOn: asBusinessDate(body.occurredOn),
      ...(body.reason !== undefined ? { reason: body.reason } : {}),
      ...(body.obligationId !== undefined ? { obligationId: body.obligationId } : {}),
      userId,
      ...(body.replacesId !== undefined ? { replacesId: body.replacesId } : {}),
      ...(body.requestKey !== undefined ? { requestKey: body.requestKey } : {}),
    },
    statusesAcceptingMovement(body.movementType),
  );

  return c.json(
    toResponse(result.deposit, result.heldMinor, result.movementId, body.replacesId ?? null),
    200,
  );
};

/**
 * GAP-230/F-2.7. `leaseAndTripLifecycle` — the same gate `settleLeaseDeposit`
 * uses, since this is that same money decision, only reached from
 * `DepositReleasesScreen` instead of the closure wizard.
 */
export const releaseDepositHandler: RouteHandler<typeof releaseDepositRoute, Env> = async (c) => {
  requireCapability(c, "leaseAndTripLifecycle");
  const businessId = requireBusinessId(c);
  const userId = requireUserId(c);
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");

  assertNotFutureBusinessDate(c, asBusinessDate(body.occurredOn), "occurredOn");

  const result = await releaseHeldDeposit(c.get("writer"), {
    businessId,
    depositId: id,
    action: body.action,
    ...(body.amountMinor !== undefined ? { amountMinor: body.amountMinor } : {}),
    ...(body.reason !== undefined ? { reason: body.reason } : {}),
    occurredOn: asBusinessDate(body.occurredOn),
    userId,
    ...(body.requestKey !== undefined ? { requestKey: body.requestKey } : {}),
  });

  return c.json(
    {
      depositId: result.depositId,
      status: result.status,
      heldMinor: toWire(result.heldMinor),
    },
    200,
  );
};

/** GAP-12/W-61/INV-36 §3.3/§3.4. `dailyOperations` — the same gate recording a movement uses. A driver's deposit or a customer's (GAP-231). */
export const voidDepositMovementHandler: RouteHandler<
  typeof voidDepositMovementRoute,
  Env
> = async (c) => {
  requireCapability(c, "dailyOperations");
  const businessId = requireBusinessId(c);
  const userId = requireUserId(c);
  const { id, movementId } = c.req.valid("param");
  const body = c.req.valid("json");

  const result = await voidDepositMovement(c.get("writer"), {
    businessId,
    depositId: id,
    movementId,
    reason: body.reason,
    userId,
  });

  return c.json(
    {
      id: result.id,
      voidedAt: result.voidedAt,
      deposit: {
        id: result.deposit.id,
        ...depositParty(result.deposit),
        status: result.deposit.status,
        heldMinor: toWire(result.heldMinor),
      },
    },
    200,
  );
};
