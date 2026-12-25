import { newId, toWire, type Minor } from "@fleetsettle/shared";
import type { RouteHandler } from "@hono/zod-openapi";
import { requireBusinessId, requireCapability, requireUserId } from "../auth/context.js";
import { computeObligationStatus } from "../domain/obligation-status.js";
import { editCustomerDetails } from "../domain/entity-edit.js";
import { archiveCustomer, unarchiveCustomer } from "../domain/party-archive.js";
import { NotFoundError } from "../errors/app-error.js";
import {
  findCustomerForBusiness,
  insertCustomer,
  listCustomersForBusiness,
  type CustomerRow,
} from "../queries/customer.js";
import {
  listDepositMovementsForDeposits,
  listDepositsForCustomer,
  sumDepositMovementsBulk,
} from "../queries/driver-money.js";
import { findOutstandingObligationsForParty } from "../queries/obligation.js";
import { listPaymentsForBusiness } from "../queries/payment.js";
import type {
  archiveCustomerRoute,
  createCustomerRoute,
  getCustomerRoute,
  listCustomerDepositsRoute,
  listCustomerObligationsRoute,
  listCustomerPaymentsRoute,
  listCustomersRoute,
  unarchiveCustomerRoute,
  updateCustomerRoute,
} from "../route-defs/customer.js";
import type { Env } from "../types.js";
import { toDepositMovementResponse } from "./driver-view.js";
import { toListRow as paymentListRowToResponse } from "./payment.js";

function toResponse(row: CustomerRow) {
  return {
    id: row.id,
    customerType: row.customerType,
    name: row.name,
    nic: row.nic,
    registrationNo: row.registrationNo,
    contactPerson: row.contactPerson,
    mobile: row.mobile,
    address: row.address,
    archivedAt: row.voidedAt,
  };
}

/** F-2.1 / UC-10 / W-55. STAFF only (W-3: a driver enters nothing). */
export const createCustomerHandler: RouteHandler<typeof createCustomerRoute, Env> = async (c) => {
  requireCapability(c, "manageEntities");

  const businessId = requireBusinessId(c);
  const body = c.req.valid("json");
  const id = newId();

  const row: CustomerRow =
    body.customerType === "person"
      ? {
          id,
          customerType: "person",
          name: body.name,
          nic: body.nic ?? null,
          registrationNo: null,
          contactPerson: null,
          mobile: body.mobile ?? null,
          address: body.address ?? null,
          voidedAt: null,
        }
      : {
          id,
          customerType: "organisation",
          name: body.name,
          nic: null,
          registrationNo: body.registrationNo,
          contactPerson: body.contactPerson ?? null,
          mobile: body.mobile ?? null,
          address: body.address ?? null,
          voidedAt: null,
        };

  // GAP-239: inside a transaction so the INSERT audit row names its actor.
  await c.get("writer").transaction((tx) =>
    insertCustomer(tx, {
      id,
      businessId,
      customerType: row.customerType,
      name: row.name,
      ...(row.nic !== null ? { nic: row.nic } : {}),
      ...(row.registrationNo !== null ? { registrationNo: row.registrationNo } : {}),
      ...(row.contactPerson !== null ? { contactPerson: row.contactPerson } : {}),
      ...(row.mobile !== null ? { mobile: row.mobile } : {}),
      ...(row.address !== null ? { address: row.address } : {}),
    }),
  );

  return c.json(toResponse(row), 201);
};

export const getCustomerHandler: RouteHandler<typeof getCustomerRoute, Env> = async (c) => {
  requireCapability(c, "manageEntities");

  const businessId = requireBusinessId(c);
  const { id } = c.req.valid("param");

  const row = await findCustomerForBusiness(c.get("reader"), businessId, id);
  if (!row) throw new NotFoundError();

  return c.json(toResponse(row), 200);
};

export const listCustomersHandler: RouteHandler<typeof listCustomersRoute, Env> = async (c) => {
  requireCapability(c, "manageEntities");

  const businessId = requireBusinessId(c);
  const rows = await listCustomersForBusiness(c.get("reader"), businessId);

  return c.json(rows.map(toResponse), 200);
};

/**
 * A4/GAP-22. `dailyOperations` — the same capability the lease obligation hub
 * uses. Reuses `findOutstandingObligationsForParty` rather than a second
 * party-scoped obligation query, so this screen can never disagree with what
 * `recordPayment` actually allocates against.
 */
export const listCustomerObligationsHandler: RouteHandler<
  typeof listCustomerObligationsRoute,
  Env
> = async (c) => {
  requireCapability(c, "dailyOperations");

  const businessId = requireBusinessId(c);
  const { id } = c.req.valid("param");

  const customer = await findCustomerForBusiness(c.get("reader"), businessId, id);
  if (!customer) throw new NotFoundError();

  const rows = await findOutstandingObligationsForParty(
    c.get("reader"),
    businessId,
    "customer",
    id,
    "owed_to_us",
  );

  return c.json(
    rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      dueOn: row.dueOn,
      effectiveDueOn: row.effectiveDueOn,
      amountMinor: toWire(row.amountMinor as Minor),
      settledMinor: toWire(row.settledMinor as Minor),
      waivedMinor: toWire(row.waivedMinor as Minor),
      writtenOffMinor: toWire(row.writtenOffMinor as Minor),
      status: computeObligationStatus(
        row.amountMinor,
        row.settledMinor,
        row.waivedMinor,
        row.writtenOffMinor,
      ),
    })),
    200,
  );
};

/** A4/GAP-22. `dailyOperations` — the same capability as recording one; reuses `listPaymentsForBusiness` scoped by party rather than a customer-specific query. */
export const listCustomerPaymentsHandler: RouteHandler<
  typeof listCustomerPaymentsRoute,
  Env
> = async (c) => {
  requireCapability(c, "dailyOperations");

  const businessId = requireBusinessId(c);
  const { id } = c.req.valid("param");

  const customer = await findCustomerForBusiness(c.get("reader"), businessId, id);
  if (!customer) throw new NotFoundError();

  const rows = await listPaymentsForBusiness(c.get("reader"), businessId, {
    partyType: "customer",
    partyCustomerId: id,
  });

  return c.json(rows.map(paymentListRowToResponse), 200);
};

/**
 * GAP-231. `dailyOperations` — the gate the void endpoint itself uses. Three
 * reads whatever the number of deposits (the deposits, their balances in one
 * `sumDepositMovementsBulk`, their movements in one query) — never one per
 * deposit (L-3/GAP-145). The held figure is the SUM of live movements
 * (DM §10.4), the same one every other deposit read reports.
 */
export const listCustomerDepositsHandler: RouteHandler<
  typeof listCustomerDepositsRoute,
  Env
> = async (c) => {
  requireCapability(c, "dailyOperations");

  const businessId = requireBusinessId(c);
  const { id } = c.req.valid("param");
  const reader = c.get("reader");

  const customer = await findCustomerForBusiness(reader, businessId, id);
  if (!customer) throw new NotFoundError();

  const deposits = await listDepositsForCustomer(reader, businessId, id);
  const ids = deposits.map((d) => d.id);
  const [held, movements] = await Promise.all([
    sumDepositMovementsBulk(reader, ids),
    listDepositMovementsForDeposits(reader, businessId, ids),
  ]);

  return c.json(
    deposits.map((d) => ({
      id: d.id,
      leaseId: d.leaseId,
      status: d.status,
      // `sumDepositMovementsBulk` seeds 0n for every id it is given, and every deposit id here was.
      heldMinor: toWire((held.get(d.id) ?? 0n) as Minor),
      holdReleaseDate: d.holdReleaseDate,
      lease: d.lease,
      movements: movements.filter((m) => m.depositId === d.id).map(toDepositMovementResponse),
    })),
    200,
  );
};

/** F-1.11/UC-100/W-60/GAP-36. `manageEntities` — same gate as F-2.1 (add a customer). */
export const archiveCustomerHandler: RouteHandler<typeof archiveCustomerRoute, Env> = async (c) => {
  requireCapability(c, "manageEntities");

  const businessId = requireBusinessId(c);
  const userId = requireUserId(c);
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");

  const row = await archiveCustomer(c.get("reader"), c.get("writer"), {
    businessId,
    partyId: id,
    reason: body.reason,
    userId,
  });

  return c.json(toResponse(row), 200);
};

/** F-1.11's "Unarchive" alternate — same `manageEntities` gate. */
export const unarchiveCustomerHandler: RouteHandler<typeof unarchiveCustomerRoute, Env> = async (
  c,
) => {
  requireCapability(c, "manageEntities");

  const businessId = requireBusinessId(c);
  const { id } = c.req.valid("param");

  const row = await unarchiveCustomer(c.get("reader"), c.get("writer"), businessId, id);
  return c.json(toResponse(row), 200);
};

/** GAP-239/F-1.12. `manageEntities` — the same gate as `createCustomerHandler`. */
export const updateCustomerHandler: RouteHandler<typeof updateCustomerRoute, Env> = async (c) => {
  requireCapability(c, "manageEntities");

  const businessId = requireBusinessId(c);
  const { id } = c.req.valid("param");
  const body = c.req.valid("json");

  const row = await editCustomerDetails(c.get("writer"), businessId, id, {
    ...(body.name !== undefined ? { name: body.name } : {}),
    ...(body.mobile !== undefined ? { mobile: body.mobile } : {}),
    ...(body.address !== undefined ? { address: body.address } : {}),
    ...(body.nic !== undefined ? { nic: body.nic } : {}),
    ...(body.registrationNo !== undefined ? { registrationNo: body.registrationNo } : {}),
    ...(body.contactPerson !== undefined ? { contactPerson: body.contactPerson } : {}),
  });

  return c.json(toResponse(row), 200);
};
