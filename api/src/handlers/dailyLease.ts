import { businessToday, toWire, type Minor } from "@fleetsettle/shared";
import type { RouteHandler } from "@hono/zod-openapi";
import {
  requireBusinessId,
  requireBusinessTimezone,
  requireCapability,
  requireUserId,
} from "../auth/context.js";
import {
  changeDailyLeaseDriver,
  changeDailyLeaseRate,
  createLeaseDayException,
  endDailyLease,
  startDailyLease,
  voidLeaseDayException,
} from "../domain/dailyLease.js";
import { isPatternDay } from "../domain/day-card-plan.js";
import { NotFoundError, VehicleArrangementMismatchError } from "../errors/app-error.js";
import {
  findDailyLeaseAmountInForce,
  findDailyLeaseForBusiness,
  listActiveDailyLeasesForBusiness,
  listLeaseDayExceptionsForLease,
  type DailyLeaseRow,
  type LeaseDayExceptionRow,
} from "../queries/dailyLease.js";
import { findDriverForBusiness } from "../queries/driver.js";
import { findVehicleForBusiness } from "../queries/vehicle.js";
import type {
  changeDailyLeaseDriverRoute,
  changeDailyLeaseRateRoute,
  createLeaseDayExceptionRoute,
  endDailyLeaseRoute,
  getDailyLeaseRoute,
  listActiveDailyLeasesRoute,
  listLeaseDayExceptionsRoute,
  startDailyLeaseRoute,
  voidLeaseDayExceptionRoute,
} from "../route-defs/dailyLease.js";
import type { Env } from "../types.js";

function toResponse(row: DailyLeaseRow, dailyLeaseAmountMinor: bigint) {
  return {
    id: row.id,
    vehicleId: row.vehicleId,
    driverId: row.driverId,
    patternType: row.patternType,
    patternWeekdays: row.patternWeekdays,
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    dailyLeaseAmountMinor: toWire(dailyLeaseAmountMinor as Minor),
  };
}

/** F-1.7 / UC-05. `leaseAndTripLifecycle` (STAFF). */
export const startDailyLeaseHandler: RouteHandler<typeof startDailyLeaseRoute, Env> = async (c) => {
  requireCapability(c, "leaseAndTripLifecycle");

  const businessId = requireBusinessId(c);
  const body = c.req.valid("json");
  const reader = c.get("reader");

  const vehicle = await findVehicleForBusiness(reader, businessId, body.vehicleId);
  if (!vehicle) throw new NotFoundError("No such vehicle in this business");
  // GAP-84/F1: a daily lease is arrangement B, or a vehicle with no current
  // arrangement yet (VehicleOverviewScreen's own `canStartDailyLease` reads
  // exactly this pair) — never A or C.
  if (vehicle.arrangement !== "B" && vehicle.arrangement !== null) {
    throw new VehicleArrangementMismatchError(
      `This vehicle is configured for arrangement ${vehicle.arrangement}, not a daily lease`,
    );
  }
  const driver = await findDriverForBusiness(reader, businessId, body.driverId);
  if (!driver) throw new NotFoundError("No such driver in this business");

  const { dailyLeaseId } = await startDailyLease(c.get("writer"), {
    businessId,
    vehicleId: body.vehicleId,
    driverId: body.driverId,
    patternType: body.patternType,
    ...(body.patternWeekdays !== undefined ? { patternWeekdays: body.patternWeekdays } : {}),
    effectiveFrom: body.effectiveFrom,
    ...(body.effectiveTo !== undefined ? { effectiveTo: body.effectiveTo } : {}),
    dailyLeaseAmountMinor: body.dailyLeaseAmountMinor,
    today: businessToday(requireBusinessTimezone(c)),
    userId: requireUserId(c),
  });

  return c.json(
    toResponse(
      {
        id: dailyLeaseId,
        vehicleId: body.vehicleId,
        driverId: body.driverId,
        patternType: body.patternType,
        patternWeekdays: body.patternWeekdays ?? null,
        effectiveFrom: body.effectiveFrom,
        effectiveTo: body.effectiveTo ?? null,
      },
      body.dailyLeaseAmountMinor,
    ),
    201,
  );
};

export const getDailyLeaseHandler: RouteHandler<typeof getDailyLeaseRoute, Env> = async (c) => {
  requireCapability(c, "leaseAndTripLifecycle");

  const businessId = requireBusinessId(c);
  const { id } = c.req.valid("param");

  const row = await findDailyLeaseForBusiness(c.get("reader"), businessId, id);
  if (!row) throw new NotFoundError();
  const today = businessToday(requireBusinessTimezone(c));
  const amountMinor = await findDailyLeaseAmountInForce(c.get("reader"), id, today);
  if (amountMinor === undefined) throw new NotFoundError();

  return c.json(toResponse(row, amountMinor), 200);
};

/** F-4.7/UC-36/GAP-62. `leaseAndTripLifecycle` — the same gate as starting one. */
export const changeDailyLeaseDriverHandler: RouteHandler<
  typeof changeDailyLeaseDriverRoute,
  Env
> = async (c) => {
  requireCapability(c, "leaseAndTripLifecycle");

  const businessId = requireBusinessId(c);
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");
  const reader = c.get("reader");

  const driver = await findDriverForBusiness(reader, businessId, body.driverId);
  if (!driver) throw new NotFoundError("No such driver in this business");

  const result = await changeDailyLeaseDriver(c.get("writer"), {
    businessId,
    dailyLeaseId: id,
    newDriverId: body.driverId,
    effectiveFrom: body.effectiveFrom,
    today: businessToday(requireBusinessTimezone(c)),
    userId: requireUserId(c),
  });

  return c.json(toResponse(result, result.dailyLeaseAmountMinor), 201);
};

/** F-4.8/UC-101/GAP-25. `leaseAndTripLifecycle` — the same gate as every other daily-lease write. */
export const endDailyLeaseHandler: RouteHandler<typeof endDailyLeaseRoute, Env> = async (c) => {
  requireCapability(c, "leaseAndTripLifecycle");

  const businessId = requireBusinessId(c);
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");

  const result = await endDailyLease(c.get("writer"), {
    businessId,
    dailyLeaseId: id,
    effectiveTo: body.effectiveTo,
    today: businessToday(requireBusinessTimezone(c)),
    userId: requireUserId(c),
  });

  return c.json(toResponse(result, result.dailyLeaseAmountMinor), 200);
};

/** F-4.3/UC-32/GAP-2. `leaseAndTripLifecycle` — the same gate as every other daily-lease write. */
export const changeDailyLeaseRateHandler: RouteHandler<
  typeof changeDailyLeaseRateRoute,
  Env
> = async (c) => {
  requireCapability(c, "leaseAndTripLifecycle");

  const businessId = requireBusinessId(c);
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");

  const result = await changeDailyLeaseRate(c.get("writer"), {
    businessId,
    dailyLeaseId: id,
    dailyLeaseAmountMinor: body.dailyLeaseAmountMinor,
    effectiveFrom: body.effectiveFrom,
    today: businessToday(requireBusinessTimezone(c)),
  });

  return c.json(
    {
      dailyLeaseId: result.dailyLeaseId,
      dailyLeaseAmountMinor: toWire(result.dailyLeaseAmountMinor as Minor),
      effectiveFrom: result.effectiveFrom,
    },
    201,
  );
};

function toExceptionResponse(row: LeaseDayExceptionRow) {
  return {
    id: row.id,
    dailyLeaseId: row.dailyLeaseId,
    exceptionDate: row.exceptionDate,
    reason: row.reason,
  };
}

/** F-1.7/GAP-20. `leaseAndTripLifecycle` — the same gate as every other daily-lease write. */
export const createLeaseDayExceptionHandler: RouteHandler<
  typeof createLeaseDayExceptionRoute,
  Env
> = async (c) => {
  requireCapability(c, "leaseAndTripLifecycle");

  const businessId = requireBusinessId(c);
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");

  const row = await createLeaseDayException(c.get("writer"), {
    businessId,
    dailyLeaseId: id,
    exceptionDate: body.exceptionDate,
    ...(body.reason !== undefined ? { reason: body.reason } : {}),
    userId: requireUserId(c),
  });

  return c.json(toExceptionResponse(row), 201);
};

/** F-1.7/GAP-20's own "what's currently skipped" list. Same gate as reading the lease itself. */
export const listLeaseDayExceptionsHandler: RouteHandler<
  typeof listLeaseDayExceptionsRoute,
  Env
> = async (c) => {
  requireCapability(c, "leaseAndTripLifecycle");

  const businessId = requireBusinessId(c);
  const { id } = c.req.valid("param");
  const reader = c.get("reader");

  const lease = await findDailyLeaseForBusiness(reader, businessId, id);
  if (!lease) throw new NotFoundError("No such daily lease in this business");

  const rows = await listLeaseDayExceptionsForLease(reader, id);
  return c.json(rows.map(toExceptionResponse), 200);
};

/** F-1.7/GAP-20: un-skip. Same gate as creating one. */
export const voidLeaseDayExceptionHandler: RouteHandler<
  typeof voidLeaseDayExceptionRoute,
  Env
> = async (c) => {
  requireCapability(c, "leaseAndTripLifecycle");

  const businessId = requireBusinessId(c);
  const { id, exceptionId } = c.req.valid("param");
  const body = c.req.valid("json");

  const voided = await voidLeaseDayException(c.get("writer"), {
    businessId,
    dailyLeaseId: id,
    exceptionId,
    reason: body.reason,
    userId: requireUserId(c),
  });

  return c.json({ id: exceptionId, voidedAt: voided.voidedAt }, 200);
};

/** Home item 3 (UI §3.2): the days a confirm would accept, its pattern check included (GAP-340). Same `leaseAndTripLifecycle` gate as this resource's other endpoints. */
export const listActiveDailyLeasesHandler: RouteHandler<
  typeof listActiveDailyLeasesRoute,
  Env
> = async (c) => {
  requireCapability(c, "leaseAndTripLifecycle");
  const businessId = requireBusinessId(c);
  const today = businessToday(requireBusinessTimezone(c));

  const rows = await listActiveDailyLeasesForBusiness(c.get("reader"), businessId, today);

  return c.json(
    rows
      .filter((r) => isPatternDay(today, r))
      .map((r) => ({
        id: r.id,
        vehicleId: r.vehicleId,
        vehicleRegistration: r.vehicleRegistration,
        vehicleType: r.vehicleType,
        driverId: r.driverId,
        driverName: r.driverName,
        dailyLeaseAmountMinor: toWire(r.dailyLeaseAmountMinor as Minor),
      })),
    200,
  );
};
