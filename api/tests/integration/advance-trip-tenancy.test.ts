import { newId } from "@fleetsettle/shared";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writer } from "../../src/db/client.js";
import { advance, advanceSettlement, obligation, trip } from "../../src/db/schema.js";
import type * as DriverMoney from "../../src/queries/driver-money.js";
import { findUnsettledAdvancesForTrip } from "../../src/queries/driver-money.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { request } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/** While `on`, the close's own read of the trip's advances finds none. Everything else is real. */
const readMisses = vi.hoisted(() => ({ on: false }));
vi.mock("../../src/queries/driver-money.js", async (importOriginal) => {
  const real = await importOriginal<typeof DriverMoney>();
  return {
    ...real,
    findUnsettledAdvancesForTrip: (
      ...args: Parameters<typeof real.findUnsettledAdvancesForTrip>
    ) => (readMisses.on ? Promise.resolve([]) : real.findUnsettledAdvancesForTrip(...args)),
  };
});

/**
 * GAP-353. Business A could issue an advance on business B's trip: B could then
 * not close it, and cancelling it settled A's money. The API refuses it now, and
 * so does migration 0051's key, which does not look at rows older than itself.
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
    readMisses.on = false;
    await ctx.cleanup();
  });
  afterAll(async () => {
    await db.$client.end();
  });

  const issue = async (token: string, driverId: string, tripId: string, requestKey?: string) => {
    const reply = await post("/api/advance", token, {
      driverId,
      tripId,
      amountMinor: "77777",
      issuedOn: "2026-07-10",
      ...(requestKey !== undefined ? { requestKey } : {}),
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

  // GAP-279: the key is looked up before the trip is, so the two rules meet here.
  describe("sent twice with one key", () => {
    it("404 both times on another business's trip, and the key is still free", async () => {
      const key = newId();
      const first = await issue(a.token, a.driverId, tripOfB, key);
      const again = await issue(a.token, a.driverId, tripOfB, key);

      expect(visible(first)).toEqual({
        status: 404,
        body: { error: "No such trip in this business", code: "NOT_FOUND" },
      });
      expect(visible(again)).toEqual(visible(first));
      expect(await advancesOf(a.businessId)).toHaveLength(0);

      const tripOfA = await bookTrip(ctx, a);
      const saved = await issue(a.token, a.driverId, tripOfA, key);
      expect(saved).toMatchObject({ status: 201, body: { tripId: tripOfA } });
      const rows = await advancesOf(a.businessId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ tripId: tripOfA, requestKey: key });
    });

    it("201 both times on its own trip, with the first answer and one row", async () => {
      const key = newId();
      const first = await issue(b.token, b.driverId, tripOfB, key);
      const again = await issue(b.token, b.driverId, tripOfB, key);

      expect(first).toMatchObject({ status: 201, body: { tripId: tripOfB } });
      expect(again).toEqual(first);
      expect(await advancesOf(b.businessId)).toHaveLength(1);
    });

    it("409 — a saved advance sent again naming another business's trip, exactly as for one that does not exist", async () => {
      const key = newId();
      const tripOfA = await bookTrip(ctx, a);
      const first = await issue(a.token, a.driverId, tripOfA, key);
      const foreign = await issue(a.token, a.driverId, tripOfB, key);
      const unknown = await issue(a.token, a.driverId, UNKNOWN_ID, key);

      expect(first.status).toBe(201);
      expect(foreign).toMatchObject({ status: 409, body: { code: "REQUEST_KEY_REUSED" } });
      expect(visible(unknown)).toEqual(visible(foreign));
      expect(await advancesOf(a.businessId)).toHaveLength(1);
    });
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
      planted = newId();
      ctx.trackCreatedAdvance(planted);
      // The key is off only inside this transaction, and the lock ALTER TABLE
      // takes keeps every other write to `advance` waiting until it is back.
      await db.transaction(async (tx) => {
        const key = await tx.execute<{ definition: string }>(
          sql`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
               WHERE conname = 'advance_trip_business_fkey'`,
        );
        await tx.execute(sql`ALTER TABLE advance DROP CONSTRAINT advance_trip_business_fkey`);
        await tx.insert(advance).values({
          id: planted,
          businessId: a.businessId,
          driverId: a.driverId,
          tripId: tripOfB,
          amountMinor: 77_777n,
          issuedOn: "2026-07-10",
          postedPeriodId: a.periodId,
        });
        // Put back as the migration wrote it, so no test here can hide a wrong one.
        const definition = (key.rows[0]?.definition ?? "").replace(/ NOT VALID$/, "");
        const putBack = `ALTER TABLE advance ADD CONSTRAINT advance_trip_business_fkey ${definition} NOT VALID`;
        await tx.execute(sql.raw(putBack)); // allow: the text is the database's own definition, read above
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

    it("closing goes through with the trip's own figures, and leaves it alone", async () => {
      const closed = await post(`/api/trip/${tripOfB}/close`, b.token, {
        closingDate: "2026-07-11",
      });
      expect(closed).toMatchObject({
        status: 200,
        body: { status: "closed", driverFeeMinor: "90000", profitMinor: "910000" },
      });

      expect(await tripRow(tripOfB)).toMatchObject({
        status: "closed",
        closingDate: "2026-07-11",
      });
      const fees = await db
        .select()
        .from(obligation)
        .where(and(eq(obligation.sourceId, tripOfB), eq(obligation.kind, "driver_fee")));
      expect(fees).toHaveLength(1);
      expect(fees[0]).toMatchObject({ businessId: b.businessId, amountMinor: 90_000n });
      await expectPlantedUntouched();
    });

    it("can still be settled and voided by its own business", async () => {
      const settled = await post(`/api/advance/${planted}/settle`, a.token, {
        kind: "returned",
        amountMinor: "77777",
        occurredOn: "2026-07-11",
      });
      expect(settled).toMatchObject({
        status: 200,
        body: { status: "settled", settledMinor: "77777" },
      });
      const settlementId = settled.body["settlementId"] as string;
      const undone = await post(
        `/api/advance/${planted}/settlement/${settlementId}/void`,
        a.token,
        { reason: "Not returned" },
      );
      expect(undone.status).toBe(200);
      const voided = await post(`/api/advance/${planted}/void`, a.token, { reason: "Wrong trip" });
      expect(voided.status).toBe(200);
      expect((await advancesOf(a.businessId))[0]).toMatchObject({
        tripId: tripOfB,
        status: "open",
        voidedAt: expect.any(String) as string,
      });
    });
  });

  it("the database refuses a new one too, and takes an advance on the business's own trip or on none", async () => {
    const refused = await ctx
      .createAdvance(a.businessId, a.periodId, a.driverId, { tripId: tripOfB })
      .then(
        () => undefined,
        (err: unknown) => (err as Error).cause,
      );
    expect(refused).toMatchObject({ code: "23503", constraint: "advance_trip_business_fkey" });
    expect(await advancesOf(a.businessId)).toHaveLength(0);

    await ctx.createAdvance(b.businessId, b.periodId, b.driverId, { tripId: tripOfB });
    await ctx.createAdvance(b.businessId, b.periodId, b.driverId);
    const taken = await advancesOf(b.businessId);
    expect(taken).toHaveLength(2);
    expect(new Set(taken.map((row) => row.tripId))).toEqual(new Set([tripOfB, null]));
  });

  // The close reads the trip's advances first and the database checks again as
  // the trip is saved. Both ask the same thing, so only an advance issued in
  // between reaches the second; hiding it from the read stands in for that.
  it("409 — an open advance the close did not see is still refused by the database", async () => {
    await issue(b.token, b.driverId, tripOfB);
    readMisses.on = true;
    const closed = await post(`/api/trip/${tripOfB}/close`, b.token, { closingDate: "2026-07-11" });
    // Word for word what the close says when it sees the advance itself.
    readMisses.on = false;
    const usual = await post(`/api/trip/${tripOfB}/close`, b.token, { closingDate: "2026-07-11" });
    expect(visible(closed)).toEqual(visible(usual));
    expect(closed).toMatchObject({ status: 409, body: { code: "TRIP_ADVANCE_UNSETTLED" } });
    expect(await tripRow(tripOfB)).toMatchObject({ status: "booked", closingDate: null });
    const owed = await db.select().from(obligation).where(eq(obligation.sourceId, tripOfB));
    expect(owed.filter((row) => row.kind === "driver_fee")).toHaveLength(0);
  });

  // One business, no foreign row: a voided advance cannot be settled, so while
  // it counted, its trip could never be closed (INV-17, F-5.4, F-5.5).
  describe("a voided advance", () => {
    let voided: string;
    const close = () => post(`/api/trip/${tripOfB}/close`, b.token, { closingDate: "2026-07-11" });
    const expectVoidedLeftAlone = async () => {
      const rows = await db.select().from(advance).where(eq(advance.id, voided));
      expect(rows[0]).toMatchObject({ status: "open", voidedAt: expect.any(String) as string });
      expect(await settlementsOf(voided)).toHaveLength(0);
    };

    beforeEach(async () => {
      voided = (await issue(b.token, b.driverId, tripOfB)).body.id;
      const res = await post(`/api/advance/${voided}/void`, b.token, { reason: "Wrong amount" });
      expect(res.status).toBe(200);
    });

    it("does not stop the trip closing, with its full profit and fee", async () => {
      expect(await close()).toMatchObject({
        status: 200,
        body: {
          status: "closed",
          incomeMinor: "1000000",
          costsMinor: "0",
          driverFeeMinor: "90000",
          profitMinor: "910000",
        },
      });
      await expectVoidedLeftAlone();
    });

    it("the one recorded in its place does, until it is settled", async () => {
      const replacement = await post("/api/advance", b.token, {
        driverId: b.driverId,
        tripId: tripOfB,
        amountMinor: "50000",
        issuedOn: "2026-07-10",
        replacesId: voided,
      });
      expect(replacement.status).toBe(201);
      ctx.trackCreatedAdvance(replacement.body.id);
      expect(await close()).toMatchObject({
        status: 409,
        body: { code: "TRIP_ADVANCE_UNSETTLED" },
      });

      const settled = await post(`/api/advance/${replacement.body.id}/settle`, b.token, {
        kind: "returned",
        amountMinor: "50000",
        occurredOn: "2026-07-11",
      });
      expect(settled).toMatchObject({ status: 200, body: { status: "settled" } });
      expect(await close()).toMatchObject({
        status: 200,
        body: { driverFeeMinor: "90000", profitMinor: "910000" },
      });
      await expectVoidedLeftAlone();
    });

    it.each([undefined, "refunded", "retained"] as const)(
      "is not settled by cancelling the trip (decision: %s)",
      async (advanceDisposition) => {
        const cancelled = await post(`/api/trip/${tripOfB}/cancel`, b.token, {
          ...(advanceDisposition !== undefined ? { advanceDisposition } : {}),
        });
        expect(cancelled).toMatchObject({
          status: 200,
          body: { status: "cancelled", advanceDisposition: advanceDisposition ?? null },
        });
        await expectVoidedLeftAlone();
      },
    );
  });
});
