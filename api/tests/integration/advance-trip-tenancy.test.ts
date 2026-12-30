import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { advance, advanceSettlement, obligation, trip } from "../../src/db/schema.js";
import { findUnsettledAdvancesForTrip } from "../../src/queries/driver-money.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { request } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-353. `advance.trip_id` references `trip(id)` and nothing ties the trip to
 * the advance's own business, so business A could issue an advance on business
 * B's trip: B could then not close it, and cancelling it settled A's money.
 */
const db = writer(TEST_DATABASE_URL);
const UNKNOWN_ID = "11111111-1111-4111-8111-111111111111";

interface Reply {
  status: number;
  /** `id` is only there on a success, which each test checks first. */
  body: { id: string; [field: string]: unknown };
}

async function post(path: string, token: string, body: unknown): Promise<Reply> {
  const res = await request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

/** Everything a caller can see, bar the id that is new on every request. */
function visible(reply: Reply) {
  const { requestId, ...body } = reply.body;
  expect(requestId).toEqual(expect.any(String));
  return { status: reply.status, body };
}

async function setupBusiness(ctx: TestContext) {
  const businessId = await ctx.createBusiness();
  const periodId = await ctx.createOpenPeriod(businessId);
  const vehicleId = await ctx.createVehicle(businessId);
  await ctx.setVehicleArrangement(vehicleId, "C");
  const driverId = await ctx.createDriver(businessId);
  const owner = await mintUser(db, ctx, businessId, "owner");
  const token = await signAccessToken(owner.asgardeoSub);
  return { businessId, periodId, vehicleId, driverId, token };
}
type Business = Awaited<ReturnType<typeof setupBusiness>>;

async function bookTrip(ctx: TestContext, business: Business): Promise<string> {
  const booked = await post("/api/trip", business.token, {
    vehicleId: business.vehicleId,
    driverId: business.driverId,
    startDate: "2026-07-10",
    endDate: "2026-07-11",
    agreedAmountMinor: "1000000",
    driverFeeMinor: "90000",
  });
  expect(booked.status).toBe(201);
  const id = booked.body.id;
  ctx.trackCreatedTrip(id);
  return id;
}

const advancesOf = (businessId: string) =>
  db.select().from(advance).where(eq(advance.businessId, businessId));
const settlementsOf = (advanceId: string) =>
  db.select().from(advanceSettlement).where(eq(advanceSettlement.advanceId, advanceId));
const tripRow = async (id: string) => (await db.select().from(trip).where(eq(trip.id, id)))[0];

describe("an advance and a trip of another business (GAP-353)", () => {
  let ctx: TestContext;
  let a: Business;
  let b: Business;
  let tripOfB: string;

  beforeEach(async () => {
    ctx = new TestContext(db);
    a = await setupBusiness(ctx);
    b = await setupBusiness(ctx);
    tripOfB = await bookTrip(ctx, b);
  });
  afterEach(async () => {
    await ctx.cleanup();
  });
  afterAll(async () => {
    await db.$client.end();
  });

  const issue = async (token: string, driverId: string, tripId: string) => {
    const reply = await post("/api/advance", token, {
      driverId,
      tripId,
      amountMinor: "77777",
      issuedOn: "2026-07-10",
    });
    if (reply.status === 201) ctx.trackCreatedAdvance(reply.body.id);
    return reply;
  };

  it("404 — another business's trip, answered exactly as a trip that does not exist, and nothing is written", async () => {
    const foreign = await issue(a.token, a.driverId, tripOfB);
    const unknown = await issue(a.token, a.driverId, UNKNOWN_ID);

    expect(visible(foreign)).toEqual({
      status: 404,
      body: { error: "No such trip in this business", code: "NOT_FOUND" },
    });
    expect(visible(unknown)).toEqual(visible(foreign));
    expect(await advancesOf(a.businessId)).toHaveLength(0);

    // The owner of the trip is not affected: it closes, with its own figures.
    const closed = await post(`/api/trip/${tripOfB}/close`, b.token, { closingDate: "2026-07-11" });
    expect(closed).toMatchObject({
      status: 200,
      body: {
        status: "closed",
        incomeMinor: "1000000",
        driverFeeMinor: "90000",
        profitMinor: "910000",
      },
    });
  });

  it("201 — the business's own trip, with the same body as before and one row", async () => {
    const issued = await issue(b.token, b.driverId, tripOfB);
    expect(issued).toEqual({
      status: 201,
      body: {
        id: expect.any(String) as string,
        driverId: b.driverId,
        tripId: tripOfB,
        amountMinor: "77777",
        issuedOn: "2026-07-10",
        status: "open",
        settledMinor: "0",
        replacesId: null,
      },
    });
    const rows = await advancesOf(b.businessId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tripId: tripOfB, amountMinor: 77777n, status: "open" });
  });

  // `driver` is the only role without `dailyOperations` (auth/policy.ts).
  it("403 — a linked driver, whichever trip is named", async () => {
    const linked = await mintLinkedDriver(db, ctx, a.driverId);
    const driverToken = await signAccessToken(linked.asgardeoSub);

    const foreign = await issue(driverToken, a.driverId, tripOfB);
    const unknown = await issue(driverToken, a.driverId, UNKNOWN_ID);
    expect(foreign).toMatchObject({ status: 403, body: { code: "FORBIDDEN_CAPABILITY" } });
    expect(visible(unknown)).toEqual(visible(foreign));
    expect(await advancesOf(a.businessId)).toHaveLength(0);
  });

  describe("a row that was already there", () => {
    let planted: string;

    beforeEach(async () => {
      planted = await ctx.createAdvance(a.businessId, a.periodId, a.driverId, {
        tripId: tripOfB,
        amountMinor: 77_777n,
        issuedOn: "2026-07-10",
      });
    });

    const expectPlantedUntouched = async () => {
      const rows = await advancesOf(a.businessId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: planted,
        amountMinor: 77_777n,
        status: "open",
        voidedAt: null,
      });
      expect(await settlementsOf(planted)).toHaveLength(0);
    };

    it("is not one of the trip's advances for the business that owns the trip", async () => {
      const own = await issue(b.token, b.driverId, tripOfB);
      const found = await findUnsettledAdvancesForTrip(db, b.businessId, tripOfB);
      expect(found.map((row) => row.id)).toEqual([own.body.id]);
    });

    it("cancelling needs no decision about it, and leaves it alone", async () => {
      const cancelled = await post(`/api/trip/${tripOfB}/cancel`, b.token, {});
      expect(cancelled).toMatchObject({
        status: 200,
        body: { status: "cancelled", advanceDisposition: null },
      });
      await expectPlantedUntouched();
    });

    it("cancelling with a decision settles only the business's own advance", async () => {
      const own = await issue(b.token, b.driverId, tripOfB);
      const cancelled = await post(`/api/trip/${tripOfB}/cancel`, b.token, {
        advanceDisposition: "retained",
      });
      expect(cancelled.status).toBe(200);

      const settled = await settlementsOf(own.body.id);
      expect(settled).toHaveLength(1);
      expect(settled[0]).toMatchObject({
        businessId: b.businessId,
        kind: "kept_as_fee",
        amountMinor: 77_777n,
      });
      await expectPlantedUntouched();
    });

    // Not yet what it should be. `assert_advances_settled()` (migration 0001)
    // counts every advance naming the trip, whatever its business, so the
    // database still refuses this close. Once a migration scopes it, the
    // answer here becomes 200 and this test must say so.
    it("closing is still refused by the database's own check, as a 409 that changes nothing", async () => {
      const closed = await post(`/api/trip/${tripOfB}/close`, b.token, {
        closingDate: "2026-07-11",
      });
      expect(closed).toMatchObject({ status: 409, body: { code: "TRIP_ADVANCE_UNSETTLED" } });

      expect(await tripRow(tripOfB)).toMatchObject({ status: "booked", closingDate: null });
      const fees = await db
        .select()
        .from(obligation)
        .where(and(eq(obligation.sourceId, tripOfB), eq(obligation.kind, "driver_fee")));
      expect(fees).toHaveLength(0);
      await expectPlantedUntouched();
    });
  });
});
