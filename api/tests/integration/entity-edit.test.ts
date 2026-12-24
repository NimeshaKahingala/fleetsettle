import { and, eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer, type Writer } from "../../src/db/client.js";
import {
  auditLog,
  customer as customerTable,
  driver as driverTable,
  obligation,
  vehicle as vehicleTable,
} from "../../src/db/schema.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { bearer, get, post, request } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

function patch(path: string, token: string, body: unknown) {
  return request(path, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...bearer(token).headers },
    body: JSON.stringify(body),
  });
}

interface AuditEntry {
  action: "insert" | "update" | "void";
  changedBy: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

async function auditEntries(token: string, table: string, id: string): Promise<AuditEntry[]> {
  const res = await get(`/api/audit-log/${table}/${id}`, token);
  expect(res.status).toBe(200);
  const body: { entries: AuditEntry[] } = await res.json();
  return body.entries;
}

/** Every audit_log row this business has, by table — the proof that an edit wrote to nothing but its own entity table. */
async function auditTablesFor(db: Writer, businessId: string): Promise<string[]> {
  const rows = await db
    .select({ tableName: auditLog.tableName })
    .from(auditLog)
    .where(eq(auditLog.businessId, businessId));
  return rows.map((r) => r.tableName);
}

async function ownerToken(db: Writer, ctx: TestContext, businessId: string) {
  const owner = await mintUser(db, ctx, businessId, "owner");
  return { owner, token: await signAccessToken(owner.asgardeoSub) };
}

/**
 * GAP-239/F-1.12 test matrix — PATCH /api/driver/{id}. F-8.5: "non-money
 * fields may be edited with the change captured in the audit trail."
 */
describe("PATCH /api/driver/{id} (GAP-239, F-1.12)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  it("happy path — changes only what was sent, clears with null, and GET reflects it", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const driverId = await ctx.createDriver(businessId, { name: "Sunil Pereara" });
    await db.update(driverTable).set({ mobile: "0771234567" }).where(eq(driverTable.id, driverId));
    const { token } = await ownerToken(db, ctx, businessId);

    const res = await patch(`/api/driver/${driverId}`, token, {
      name: "Sunil Perera",
      licenceExpiry: "2028-01-31",
      driverTripFeeMinor: "250000",
      mobile: null,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      id: driverId,
      name: "Sunil Perera",
      mobile: null,
      licenceExpiry: "2028-01-31",
      driverTripFeeMinor: "250000",
      // Untouched: the factory's own default day fee.
      driverDayFeeMinor: "10000",
      settlementRhythm: "daily",
    });

    const getRes = await get(`/api/driver/${driverId}`, token);
    expect(await getRes.json()).toMatchObject({ name: "Sunil Perera", mobile: null });

    await ctx.cleanup();
  });

  it("a manager can edit too — the same STAFF gate as adding a driver", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const driverId = await ctx.createDriver(businessId);
    const manager = await mintUser(db, ctx, businessId, "manager");
    const token = await signAccessToken(manager.asgardeoSub);

    const res = await patch(`/api/driver/${driverId}`, token, { name: "Renamed by manager" });
    expect(res.status).toBe(200);

    await ctx.cleanup();
  });

  it("audit trail — one update entry naming the actor, the old value and the new one", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const driverId = await ctx.createDriver(businessId, { name: "Kamal Slva" });
    const { owner, token } = await ownerToken(db, ctx, businessId);

    const res = await patch(`/api/driver/${driverId}`, token, { name: "Kamal Silva" });
    expect(res.status).toBe(200);

    const entries = await auditEntries(token, "driver", driverId);
    const updates = entries.filter((e) => e.action === "update");
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ changedBy: owner.userId });
    expect(updates[0]?.before).toMatchObject({ name: "Kamal Slva" });
    expect(updates[0]?.after).toMatchObject({ name: "Kamal Silva" });

    await ctx.cleanup();
  });

  /**
   * The client's history sheet (EntityHistorySheet) reads these snapshots
   * as the trigger wrote them: snake_case keys, a `bigint` as a JSON number,
   * a `date` as `YYYY-MM-DD`. Pinned here so a change to `to_jsonb`'s
   * output, or to the route, fails where it happens rather than as a
   * history line that silently reads "Other details updated".
   */
  it("audit snapshots carry money as a JSON number and dates as YYYY-MM-DD — what the history sheet reads", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const driverId = await ctx.createDriver(businessId, { dailyFeeMinor: 150000n });
    const { token } = await ownerToken(db, ctx, businessId);

    const res = await patch(`/api/driver/${driverId}`, token, {
      driverDayFeeMinor: "200000",
      licenceExpiry: "2028-01-31",
    });
    expect(res.status).toBe(200);

    const [update] = (await auditEntries(token, "driver", driverId)).filter(
      (e) => e.action === "update",
    );
    expect(update?.before?.["driver_day_fee_minor"]).toBe(150000);
    expect(update?.after?.["driver_day_fee_minor"]).toBe(200000);
    expect(update?.after?.["licence_expiry"]).toBe("2028-01-31");

    await ctx.cleanup();
  });

  it("an unchanged value writes nothing — no empty 'update' entry in the trail", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const driverId = await ctx.createDriver(businessId, { name: "Same Name" });
    const { token } = await ownerToken(db, ctx, businessId);

    const res = await patch(`/api/driver/${driverId}`, token, { name: "Same Name" });
    expect(res.status).toBe(200);

    const entries = await auditEntries(token, "driver", driverId);
    expect(entries.filter((e) => e.action === "update")).toHaveLength(0);

    await ctx.cleanup();
  });

  it("A-39 — a changed mobile clears number_verified_at; an unchanged one keeps it", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const driverId = await ctx.createDriver(businessId);
    await db
      .update(driverTable)
      .set({ mobile: "0771111111", numberVerifiedAt: "2026-07-01T00:00:00Z" })
      .where(eq(driverTable.id, driverId));
    const { token } = await ownerToken(db, ctx, businessId);

    await patch(`/api/driver/${driverId}`, token, { mobile: "0771111111", name: "Renamed" });
    let [row] = await db
      .select({ v: driverTable.numberVerifiedAt })
      .from(driverTable)
      .where(eq(driverTable.id, driverId));
    expect(row?.v).not.toBeNull();

    await patch(`/api/driver/${driverId}`, token, { mobile: "0772222222" });
    [row] = await db
      .select({ v: driverTable.numberVerifiedAt })
      .from(driverTable)
      .where(eq(driverTable.id, driverId));
    expect(row?.v).toBeNull();

    await ctx.cleanup();
  });

  it("editing the default fees moves no money — every obligation and both balances are byte-identical", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId);
    const driverId = await ctx.createDriver(businessId, { dailyFeeMinor: 1_500_00n });
    await ctx.createObligation(businessId, periodId, {
      direction: "owed_by_us",
      kind: "driver_fee",
      driverId,
      amountMinor: 1_500_00n,
    });
    await ctx.createObligation(businessId, periodId, {
      direction: "owed_to_us",
      kind: "daily_amount",
      driverId,
      amountMinor: 5_000_00n,
      settledMinor: 2_000_00n,
      status: "part_paid",
    });
    const { token } = await ownerToken(db, ctx, businessId);

    const obligationsOf = () =>
      db.select().from(obligation).where(eq(obligation.businessId, businessId));
    const beforeObligations = await obligationsOf();
    const beforeBalances: unknown = await (
      await get(`/api/driver/${driverId}/balances`, token)
    ).json();
    const beforeAudit = await auditTablesFor(db, businessId);

    const res = await patch(`/api/driver/${driverId}`, token, {
      driverDayFeeMinor: "2000000",
      driverTripFeeMinor: "900000",
    });
    expect(res.status).toBe(200);

    expect(await obligationsOf()).toEqual(beforeObligations);
    expect(await (await get(`/api/driver/${driverId}/balances`, token)).json()).toEqual(
      beforeBalances,
    );
    // Exactly one new audit row, and it is the driver's own — no money table was written.
    const afterAudit = await auditTablesFor(db, businessId);
    expect(afterAudit.length - beforeAudit.length).toBe(1);
    expect(afterAudit.filter((t) => t !== "driver").sort()).toEqual(
      beforeAudit.filter((t) => t !== "driver").sort(),
    );

    await ctx.cleanup();
  });

  it("400 — a field this route does not edit (settlement rhythm has its own rules)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const driverId = await ctx.createDriver(businessId);
    const { token } = await ownerToken(db, ctx, businessId);

    for (const body of [
      { settlementRhythm: "weekly", settlementWeekday: 5 },
      { linkedUserId: crypto.randomUUID() },
      {},
      { name: "   " },
      { driverDayFeeMinor: "-100" },
      { driverDayFeeMinor: 1500 },
      { licenceExpiry: "31/01/2028" },
    ]) {
      const res = await patch(`/api/driver/${driverId}`, token, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }

    await ctx.cleanup();
  });

  it("401 — missing Authorization header", async () => {
    const res = await request(`/api/driver/${crypto.randomUUID()}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "No Token" }),
    });
    expect(res.status).toBe(401);
  });

  it("404 — a driver belonging to another business, and that row is untouched", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    const otherDriverId = await ctx.createDriver(otherBusinessId, { name: "Not Yours" });
    const { token } = await ownerToken(db, ctx, businessId);

    const res = await patch(`/api/driver/${otherDriverId}`, token, { name: "Hijacked" });
    expect(res.status).toBe(404);
    const [row] = await db
      .select({ name: driverTable.name })
      .from(driverTable)
      .where(eq(driverTable.id, otherDriverId));
    expect(row?.name).toBe("Not Yours");

    await ctx.cleanup();
  });

  it("409 — an archived driver is not edited; unarchive first", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const driverId = await ctx.createDriver(businessId, { name: "Gone" });
    const { token } = await ownerToken(db, ctx, businessId);
    const archiveRes = await post(`/api/driver/${driverId}/archive`, token, { reason: "left" });
    expect(archiveRes.status).toBe(200);

    const res = await patch(`/api/driver/${driverId}`, token, { name: "Back?" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "PARTY_ARCHIVED" });

    await post(`/api/driver/${driverId}/unarchive`, token);
    const retry = await patch(`/api/driver/${driverId}`, token, { name: "Back" });
    expect(retry.status).toBe(200);

    await ctx.cleanup();
  });
});

/**
 * W-49's linked-driver class for the three new routes: a linked driver
 * enters nothing (W-3) — not another driver's record, not his own, not a
 * customer or a vehicle — and cannot read the trail those edits leave.
 */
describe("a linked driver cannot edit anything (GAP-239, W-3/W-49)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  it("403 on his own record, another driver's, a customer and a vehicle — and nothing moves", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const ownDriverId = await ctx.createDriver(businessId, { name: "Himself" });
    const otherDriverId = await ctx.createDriver(businessId, { name: "Colleague" });
    const customerId = await ctx.createCustomer(businessId, { name: "A Customer" });
    const vehicleId = await ctx.createVehicle(businessId, { registration: "LINKED-1" });
    const linked = await mintLinkedDriver(db, ctx, ownDriverId);
    const token = await signAccessToken(linked.asgardeoSub);

    for (const [path, body] of [
      [`/api/driver/${ownDriverId}`, { name: "Self-renamed", driverDayFeeMinor: "99999999" }],
      [`/api/driver/${otherDriverId}`, { name: "Renamed by colleague" }],
      [`/api/customer/${customerId}`, { name: "Renamed" }],
      [`/api/vehicle/${vehicleId}`, { registration: "STOLEN-1" }],
    ] as const) {
      const res = await patch(path, token, body);
      expect(res.status, path).toBe(403);
      expect(await res.json()).toMatchObject({ code: "FORBIDDEN_CAPABILITY" });
    }

    const drivers = await db
      .select({ id: driverTable.id, name: driverTable.name, fee: driverTable.driverDayFeeMinor })
      .from(driverTable)
      .where(inArray(driverTable.id, [ownDriverId, otherDriverId]));
    expect(drivers.find((d) => d.id === ownDriverId)).toMatchObject({
      name: "Himself",
      fee: 100_00n,
    });
    expect(drivers.find((d) => d.id === otherDriverId)?.name).toBe("Colleague");
    const [c] = await db
      .select({ name: customerTable.name })
      .from(customerTable)
      .where(eq(customerTable.id, customerId));
    expect(c?.name).toBe("A Customer");
    const [v] = await db
      .select({ registration: vehicleTable.registration })
      .from(vehicleTable)
      .where(eq(vehicleTable.id, vehicleId));
    expect(v?.registration).toBe("LINKED-1");

    // The trail those edits would leave is not his to read either.
    const trail = await get(`/api/audit-log/driver/${otherDriverId}`, token);
    expect(trail.status).toBe(403);

    await ctx.cleanup();
  });
});

describe("PATCH /api/customer/{id} (GAP-239, F-1.12)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  async function createCustomerViaApi(ctx: TestContext, token: string, body: unknown) {
    const res = await post("/api/customer", token, body);
    expect(res.status).toBe(201);
    const created: { id: string } = await res.json();
    ctx.trackCreatedCustomer(created.id);
    return created.id;
  }

  it("happy path — a person's name, NIC and address, with an audit entry from → to", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const { owner, token } = await ownerToken(db, ctx, businessId);
    const customerId = await createCustomerViaApi(ctx, token, {
      customerType: "person",
      name: "Nimal Fernado",
      nic: "851234567V",
    });

    const res = await patch(`/api/customer/${customerId}`, token, {
      name: "Nimal Fernando",
      nic: "851234568V",
      address: "12 Galle Road, Colombo 3",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      id: customerId,
      customerType: "person",
      name: "Nimal Fernando",
      nic: "851234568V",
      address: "12 Galle Road, Colombo 3",
      mobile: null,
    });

    const entries = await auditEntries(token, "customer", customerId);
    expect(entries.map((e) => e.action)).toEqual(["update", "insert"]);
    expect(entries[0]).toMatchObject({ changedBy: owner.userId });
    expect(entries[0]?.before).toMatchObject({ name: "Nimal Fernado", nic: "851234567V" });
    expect(entries[0]?.after).toMatchObject({ name: "Nimal Fernando", nic: "851234568V" });

    await ctx.cleanup();
  });

  it("happy path — an organisation's registration number and contact person", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const { token } = await ownerToken(db, ctx, businessId);
    const customerId = await createCustomerViaApi(ctx, token, {
      customerType: "organisation",
      name: "Lanka Tours",
      registrationNo: "PV-0001",
    });

    const res = await patch(`/api/customer/${customerId}`, token, {
      registrationNo: "PV-1000",
      contactPerson: "Ruwan",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ registrationNo: "PV-1000", contactPerson: "Ruwan" });

    await ctx.cleanup();
  });

  it("400 in words — a person left with neither NIC nor mobile, never a raw CHECK failure", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const { token } = await ownerToken(db, ctx, businessId);
    const customerId = await createCustomerViaApi(ctx, token, {
      customerType: "person",
      name: "Only Mobile",
      mobile: "0770000001",
    });

    const res = await patch(`/api/customer/${customerId}`, token, { mobile: null });
    expect(res.status).toBe(400);
    const body: { code: string; error: string } = await res.json();
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.error).toMatch(/NIC or a mobile/);

    // Swapping one for the other in the same edit is fine.
    const swap = await patch(`/api/customer/${customerId}`, token, {
      mobile: null,
      nic: "901234567V",
    });
    expect(swap.status).toBe(200);

    await ctx.cleanup();
  });

  it("A-39 — a customer's changed mobile clears number_verified_at; an unchanged one keeps it", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const customerId = await ctx.createCustomer(businessId);
    await db
      .update(customerTable)
      .set({ mobile: "0773333333", numberVerifiedAt: "2026-07-01T00:00:00Z" })
      .where(eq(customerTable.id, customerId));
    const { token } = await ownerToken(db, ctx, businessId);
    const verifiedAt = async () =>
      (
        await db
          .select({ v: customerTable.numberVerifiedAt })
          .from(customerTable)
          .where(eq(customerTable.id, customerId))
      )[0]?.v;

    expect(
      (await patch(`/api/customer/${customerId}`, token, { mobile: "0773333333", name: "R" }))
        .status,
    ).toBe(200);
    expect(await verifiedAt()).not.toBeNull();

    expect(
      (await patch(`/api/customer/${customerId}`, token, { mobile: "0774444444" })).status,
    ).toBe(200);
    expect(await verifiedAt()).toBeNull();

    await ctx.cleanup();
  });

  it("400 — a field that belongs to the other customer type, or one this route does not edit", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const { token } = await ownerToken(db, ctx, businessId);
    const personId = await createCustomerViaApi(ctx, token, {
      customerType: "person",
      name: "A Person",
      mobile: "0770000002",
    });
    const orgId = await createCustomerViaApi(ctx, token, {
      customerType: "organisation",
      name: "An Org",
      registrationNo: "PV-2",
    });

    for (const [id, body] of [
      [personId, { registrationNo: "PV-9" }],
      [personId, { contactPerson: "Someone" }],
      [orgId, { nic: "123456789V" }],
      [orgId, { registrationNo: null }],
      [personId, { customerType: "organisation" }],
      [personId, { language: "si" }],
      [personId, {}],
    ] as const) {
      const res = await patch(`/api/customer/${id}`, token, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }

    await ctx.cleanup();
  });

  it("401 — missing Authorization header", async () => {
    const res = await request(`/api/customer/${crypto.randomUUID()}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "No Token" }),
    });
    expect(res.status).toBe(401);
  });

  it("404 — a customer belonging to another business", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    const otherCustomerId = await ctx.createCustomer(otherBusinessId);
    const { token } = await ownerToken(db, ctx, businessId);

    const res = await patch(`/api/customer/${otherCustomerId}`, token, { name: "Hijacked" });
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  it("409 — an archived customer is not edited", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const customerId = await ctx.createCustomer(businessId);
    const { token } = await ownerToken(db, ctx, businessId);
    expect((await post(`/api/customer/${customerId}/archive`, token, { reason: "x" })).status).toBe(
      200,
    );

    const res = await patch(`/api/customer/${customerId}`, token, { name: "Edited" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "PARTY_ARCHIVED" });

    await ctx.cleanup();
  });
});

describe("PATCH /api/vehicle/{id} (GAP-239, F-1.12)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  it("happy path — registration and type, the arrangement untouched, an audit entry from → to", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const vehicleId = await ctx.createVehicle(businessId, {
      registration: "NB-1243",
      vehicleType: "Car",
    });
    await ctx.setVehicleArrangement(vehicleId, "A");
    const { owner, token } = await ownerToken(db, ctx, businessId);

    const res = await patch(`/api/vehicle/${vehicleId}`, token, {
      registration: "NB-1234",
      vehicleType: "Van",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      id: vehicleId,
      registration: "NB-1234",
      vehicleType: "Van",
      arrangement: "A",
      lifecycle: "active",
    });

    const entries = await auditEntries(token, "vehicle", vehicleId);
    const updates = entries.filter((e) => e.action === "update");
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({ changedBy: owner.userId });
    expect(updates[0]?.before).toMatchObject({ registration: "NB-1243", vehicle_type: "Car" });
    expect(updates[0]?.after).toMatchObject({ registration: "NB-1234", vehicle_type: "Van" });

    await ctx.cleanup();
  });

  it("409 — a registration another vehicle in this business already has, in plain words", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createVehicle(businessId, { registration: "TAKEN-1" });
    const vehicleId = await ctx.createVehicle(businessId, { registration: "MINE-1" });
    const { token } = await ownerToken(db, ctx, businessId);

    const res = await patch(`/api/vehicle/${vehicleId}`, token, { registration: "TAKEN-1" });
    expect(res.status).toBe(409);
    const body: { code: string; error: string } = await res.json();
    expect(body.code).toBe("VEHICLE_ALREADY_EXISTS");
    expect(body.error).toMatch(/already has that registration/);

    await ctx.cleanup();
  });

  /**
   * GAP-239 review item 4: `UNIQUE (business_id, registration)` compares
   * bytes, so `nb-9999` and `NB 9999` were two vehicles. One plate is one
   * vehicle however it was typed — refused on create and on edit alike.
   */
  it("409 — the same plate typed in another case, or with a space for the hyphen, on edit and on create", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createVehicle(businessId, { registration: "nb-9999" });
    const vehicleId = await ctx.createVehicle(businessId, { registration: "MINE-2" });
    const { token } = await ownerToken(db, ctx, businessId);

    for (const registration of ["NB-9999", "NB 9999", "nb9999"]) {
      const res = await patch(`/api/vehicle/${vehicleId}`, token, { registration });
      expect(res.status, registration).toBe(409);
      expect(await res.json()).toMatchObject({ code: "VEHICLE_ALREADY_EXISTS" });
    }

    const created = await post("/api/vehicle", token, {
      registration: "NB-9999",
      vehicleType: "Car",
      defaultArrangement: "A",
    });
    expect(created.status).toBe(409);
    expect(await created.json()).toMatchObject({ code: "VEHICLE_ALREADY_EXISTS" });

    const [row] = await db
      .select({ registration: vehicleTable.registration })
      .from(vehicleTable)
      .where(eq(vehicleTable.id, vehicleId));
    expect(row?.registration).toBe("MINE-2");

    await ctx.cleanup();
  });

  /** GAP-239 second review: a registration that normalises to nothing is not a plate. */
  it("400 — a registration of only hyphens, dashes or spaces, on edit and on create, in words", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const vehicleId = await ctx.createVehicle(businessId, { registration: "MINE-3" });
    const { token } = await ownerToken(db, ctx, businessId);

    for (const registration of ["-", " – ", "—-"]) {
      const edited = await patch(`/api/vehicle/${vehicleId}`, token, { registration });
      expect(edited.status, registration).toBe(400);
      expect(JSON.stringify(await edited.json())).toMatch(/needs at least one letter or number/);

      const created = await post("/api/vehicle", token, {
        registration,
        vehicleType: "Car",
        defaultArrangement: "A",
      });
      expect(created.status, registration).toBe(400);
    }

    const [row] = await db
      .select({ registration: vehicleTable.registration })
      .from(vehicleTable)
      .where(eq(vehicleTable.id, vehicleId));
    expect(row?.registration).toBe("MINE-3");
    await ctx.cleanup();
  });

  it("409 — an en dash or em dash counts as a hyphen", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createVehicle(businessId, { registration: "nb-7777" });
    const vehicleId = await ctx.createVehicle(businessId, { registration: "MINE-4" });
    const { token } = await ownerToken(db, ctx, businessId);

    for (const registration of ["NB–7777", "NB—7777"]) {
      const res = await patch(`/api/vehicle/${vehicleId}`, token, { registration });
      expect(res.status, registration).toBe(409);
    }
    const created = await post("/api/vehicle", token, {
      registration: "NB–7777",
      vehicleType: "Car",
      defaultArrangement: "A",
    });
    expect(created.status).toBe(409);

    await ctx.cleanup();
  });

  it("a vehicle's own registration may change case — it is not a duplicate of itself", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const vehicleId = await ctx.createVehicle(businessId, { registration: "cab-1234" });
    const { token } = await ownerToken(db, ctx, businessId);

    const res = await patch(`/api/vehicle/${vehicleId}`, token, { registration: "CAB-1234" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ registration: "CAB-1234" });

    await ctx.cleanup();
  });

  it("the same registration in another business is not a conflict", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    const shared = `SHARED-${crypto.randomUUID().slice(0, 6)}`;
    await ctx.createVehicle(otherBusinessId, { registration: shared });
    const vehicleId = await ctx.createVehicle(businessId);
    const { token } = await ownerToken(db, ctx, businessId);

    const res = await patch(`/api/vehicle/${vehicleId}`, token, { registration: shared });
    expect(res.status).toBe(200);

    await ctx.cleanup();
  });

  it("400 — fields with their own flows, an unknown type, an empty body", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const vehicleId = await ctx.createVehicle(businessId);
    const { token } = await ownerToken(db, ctx, businessId);

    for (const body of [
      { arrangement: "B" },
      { lifecycle: "archived" },
      { serviceIntervalKm: 5000 },
      { purchaseCostMinor: "100" },
      { vehicleType: "Lorry" },
      { registration: "" },
      {},
    ]) {
      const res = await patch(`/api/vehicle/${vehicleId}`, token, body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }

    await ctx.cleanup();
  });

  it("401 — missing Authorization header", async () => {
    const res = await request(`/api/vehicle/${crypto.randomUUID()}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ registration: "X" }),
    });
    expect(res.status).toBe(401);
  });

  it("404 — a vehicle belonging to another business, and that row is untouched", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    const otherVehicleId = await ctx.createVehicle(otherBusinessId, { registration: "THEIRS-1" });
    const { token } = await ownerToken(db, ctx, businessId);

    const res = await patch(`/api/vehicle/${otherVehicleId}`, token, { registration: "MINE-2" });
    expect(res.status).toBe(404);
    const [row] = await db
      .select({ registration: vehicleTable.registration })
      .from(vehicleTable)
      .where(and(eq(vehicleTable.id, otherVehicleId)));
    expect(row?.registration).toBe("THEIRS-1");

    await ctx.cleanup();
  });

  it("409 — a disposed vehicle is refused in its own words, not told to 'unarchive'", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const vehicleId = await ctx.createVehicle(businessId);
    const { token } = await ownerToken(db, ctx, businessId);
    // No flow sets `disposed` yet (ST-1) — written directly, as the state exists in the schema.
    await db
      .update(vehicleTable)
      .set({ lifecycle: "disposed" })
      .where(eq(vehicleTable.id, vehicleId));

    const res = await patch(`/api/vehicle/${vehicleId}`, token, { registration: "NEW-2" });
    expect(res.status).toBe(409);
    const body: { code: string; error: string } = await res.json();
    expect(body.code).toBe("VEHICLE_ARCHIVED");
    expect(body.error).toMatch(/disposed of/);
    expect(body.error).not.toMatch(/unarchive/);

    await ctx.cleanup();
  });

  it("409 — an archived vehicle is not edited", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const vehicleId = await ctx.createVehicle(businessId);
    const { token } = await ownerToken(db, ctx, businessId);
    expect((await post(`/api/vehicle/${vehicleId}/archive`, token)).status).toBe(200);

    const res = await patch(`/api/vehicle/${vehicleId}`, token, { registration: "NEW-1" });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "VEHICLE_ARCHIVED" });

    await ctx.cleanup();
  });
});

/**
 * GAP-239 review item 1. Migration 0041's triggers fire on INSERT too, and
 * `audit_actor()` reads the transaction-local `fleetsettle.actor_id` that
 * `withActor` sets only inside `writer.transaction`. A create or an unlink
 * written outside a transaction recorded the row with `changed_by = NULL`
 * — "the system" — which is not who created it.
 */
describe("audit trail names the actor on create and unlink (GAP-239)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  it("creating a driver records who created it", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const { owner, token } = await ownerToken(db, ctx, businessId);

    const res = await post("/api/driver", token, { name: "New Driver" });
    expect(res.status).toBe(201);
    const { id }: { id: string } = await res.json();
    ctx.trackCreatedDriver(id);

    const inserts = (await auditEntries(token, "driver", id)).filter((e) => e.action === "insert");
    expect(inserts).toHaveLength(1);
    expect(inserts[0]?.changedBy).toBe(owner.userId);

    await ctx.cleanup();
  });

  it("creating a customer records who created it", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const { owner, token } = await ownerToken(db, ctx, businessId);

    const res = await post("/api/customer", token, {
      customerType: "person",
      name: "New Customer",
      mobile: "0771112223",
    });
    expect(res.status).toBe(201);
    const { id }: { id: string } = await res.json();
    ctx.trackCreatedCustomer(id);

    const inserts = (await auditEntries(token, "customer", id)).filter(
      (e) => e.action === "insert",
    );
    expect(inserts).toHaveLength(1);
    expect(inserts[0]?.changedBy).toBe(owner.userId);

    await ctx.cleanup();
  });

  it("creating a vehicle records who created it (already in a transaction — a regression guard)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const { owner, token } = await ownerToken(db, ctx, businessId);

    const res = await post("/api/vehicle", token, {
      registration: `ACT-${businessId.slice(0, 6)}`,
      vehicleType: "Car",
      defaultArrangement: "A",
    });
    expect(res.status).toBe(201);
    const { id }: { id: string } = await res.json();
    ctx.trackCreatedVehicle(id);

    const inserts = (await auditEntries(token, "vehicle", id)).filter((e) => e.action === "insert");
    expect(inserts).toHaveLength(1);
    expect(inserts[0]?.changedBy).toBe(owner.userId);

    await ctx.cleanup();
  });

  it("unlinking a driver's account records who unlinked it", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const driverId = await ctx.createDriver(businessId);
    await mintLinkedDriver(db, ctx, driverId);
    const { owner, token } = await ownerToken(db, ctx, businessId);

    const res = await post(`/api/driver/${driverId}/unlink`, token);
    expect(res.status).toBe(200);

    const unlinks = (await auditEntries(token, "driver", driverId)).filter(
      (e) =>
        e.action === "update" &&
        e.before?.["linked_user_id"] !== null &&
        e.after?.["linked_user_id"] === null,
    );
    expect(unlinks).toHaveLength(1);
    expect(unlinks[0]?.changedBy).toBe(owner.userId);

    await ctx.cleanup();
  });
});

/**
 * GAP-239 review items 5 and 6: awkward input this feature makes easy to
 * send must be a clean 400 in words, never a 500 and never a silent 200.
 */
describe("awkward input is a clean 400 (GAP-239)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  async function driverRow(driverId: string) {
    const [row] = await db.select().from(driverTable).where(eq(driverTable.id, driverId));
    return row;
  }

  it("a money value beyond what the column can hold — on edit and on create", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const driverId = await ctx.createDriver(businessId);
    const { token } = await ownerToken(db, ctx, businessId);
    const before = await driverRow(driverId);

    const res = await patch(`/api/driver/${driverId}`, token, {
      driverDayFeeMinor: "99999999999999999999",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION_ERROR" });

    const created = await post("/api/driver", token, {
      name: "Big Fee",
      driverTripFeeMinor: "9223372036854775808",
    });
    expect(created.status).toBe(400);

    expect(await driverRow(driverId)).toEqual(before);
    await ctx.cleanup();
  });

  it("a NUL character in a text field — mapped globally, so a create route is covered too", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const driverId = await ctx.createDriver(businessId);
    const { token } = await ownerToken(db, ctx, businessId);

    const res = await patch(`/api/driver/${driverId}`, token, { name: "Sunil\u0000Perera" });
    expect(res.status).toBe(400);
    const body: { code: string; error: string } = await res.json();
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(body.error).toMatch(/character that cannot be saved/);

    const created = await post("/api/customer", token, {
      customerType: "person",
      name: "Nul\u0000Customer",
      mobile: "0771112224",
    });
    expect(created.status).toBe(400);

    await ctx.cleanup();
  });

  it("a malformed JSON body", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const vehicleId = await ctx.createVehicle(businessId);
    const { token } = await ownerToken(db, ctx, businessId);

    const res = await request(`/api/vehicle/${vehicleId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", ...bearer(token).headers },
      body: '{"registration": "NB-1',
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION_ERROR" });

    await ctx.cleanup();
  });

  it("a PATCH with no Content-Type is the same 'Nothing to change' 400 as an empty body — and changes nothing", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const driverId = await ctx.createDriver(businessId, { name: "Unchanged" });
    const customerId = await ctx.createCustomer(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const { token } = await ownerToken(db, ctx, businessId);

    for (const [path, body] of [
      [`/api/driver/${driverId}`, { name: "Changed" }],
      [`/api/customer/${customerId}`, { name: "Changed" }],
      [`/api/vehicle/${vehicleId}`, { registration: "CHANGED-1" }],
    ] as const) {
      const res = await request(path, {
        method: "PATCH",
        headers: bearer(token).headers,
        body: JSON.stringify(body),
      });
      expect(res.status, path).toBe(400);
      const err: { code: string; error: string; details?: { formErrors?: string[] } } =
        await res.json();
      expect(err.code).toBe("VALIDATION_ERROR");
      expect(err.details?.formErrors).toContain("Nothing to change");

      // The same answer, word for word, as an empty JSON body.
      const empty = await patch(path, token, {});
      const emptyErr: typeof err = await empty.json();
      expect(empty.status).toBe(400);
      expect({ ...err, requestId: undefined }).toEqual({ ...emptyErr, requestId: undefined });
    }

    expect((await driverRow(driverId))?.name).toBe("Unchanged");
    await ctx.cleanup();
  });
});
