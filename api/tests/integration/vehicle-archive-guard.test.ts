import { addDays, businessToday, newId } from "@fleetsettle/shared";
import { readFileSync } from "node:fs";
import { and, eq, isNull, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { isDatedAfterVehicleArchivedViolation } from "../../src/db/pg-error.js";
import {
  dailyLease,
  dayRecord,
  expense,
  trip,
  vehicle,
  vehicleDayAllocation,
} from "../../src/db/schema.js";
import { generateDayCards } from "../../src/domain/day-card-generation.js";
import { releaseAllExpiredHolds } from "../../src/domain/trip.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { request } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-264, migration 0044. Owner's decision: block new work on an archived
 * vehicle, allow late entries. Three halves to prove — what is refused, what
 * a late entry may still do, and that everything already recorded keeps
 * working (collecting, voiding, correcting, closing, cancelling).
 */

const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});

/** Every test's open period is July 2026, and every archived vehicle was archived on the 10th. */
const ARCHIVED_ON = "2026-07-10";
const DAY_AFTER = "2026-07-11";

function send(method: "POST" | "PATCH", token: string, path: string, body: unknown = {}) {
  return request(path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}
const post = (token: string, path: string, body?: unknown) => send("POST", token, path, body);

/** Written directly so the day is the test's own; `POST /archive` always stamps today. */
async function archiveOn(vehicleId: string, archivedOn: string): Promise<void> {
  await db
    .update(vehicle)
    .set({ lifecycle: "archived", archivedOn })
    .where(eq(vehicle.id, vehicleId));
}

async function setup() {
  const ctx = new TestContext(db);
  const businessId = await ctx.createBusiness();
  const periodId = await ctx.createOpenPeriod(businessId);
  const vehicleId = await ctx.createVehicle(businessId);
  const owner = await mintUser(db, ctx, businessId, "owner_manager");
  const token = await signAccessToken(owner.asgardeoSub);
  return { ctx, businessId, periodId, vehicleId, token, userId: owner.userId };
}

async function expectRefused(res: Response, code: string): Promise<void> {
  const body: { code: string } = await res.json();
  expect({ status: res.status, code: body.code }).toEqual({ status: 409, code });
}

async function idOf(res: Response, status = 201): Promise<string> {
  expect(res.status).toBe(status);
  const body: { id: string } = await res.json();
  return body.id;
}

const fuel = (vehicleId: string, spentOn: string) => ({
  vehicleId,
  category: "fuel",
  amountMinor: "50000",
  spentOn,
  borneBy: "us",
});

const rental = (vehicleId: string, customerId: string) => ({
  vehicleId,
  customerId,
  startDate: "2026-07-05",
  billingDay: 5,
  rentAmountMinor: "7000000",
});

/** Recorded through the endpoint, and tracked for cleanup. */
async function recorded(
  ctx: TestContext,
  token: string,
  body: Record<string, unknown>,
): Promise<string> {
  const id = await idOf(await post(token, "/api/expense", body));
  ctx.trackCreatedExpense(id);
  return id;
}

async function bookTrip(
  ctx: TestContext,
  token: string,
  vehicleId: string,
  startDate: string,
  endDate: string,
  asHold = false,
): Promise<string> {
  const id = await idOf(await post(token, "/api/trip", { vehicleId, startDate, endDate, asHold }));
  ctx.trackCreatedTrip(id);
  return id;
}

describe("new work on an archived vehicle is refused", () => {
  it("409 VEHICLE_ARCHIVED — a rental, even one dated before the archive", async () => {
    const { ctx, businessId, vehicleId, token } = await setup();
    await ctx.setVehicleArrangement(vehicleId, "A");
    const customerId = await ctx.createCustomer(businessId);
    await archiveOn(vehicleId, ARCHIVED_ON);

    await expectRefused(
      await post(token, "/api/lease", rental(vehicleId, customerId)),
      "VEHICLE_ARCHIVED",
    );
    await ctx.cleanup();
  });

  it("409 VEHICLE_ARCHIVED — a daily lease", async () => {
    const { ctx, businessId, vehicleId, token } = await setup();
    const driverId = await ctx.createDriver(businessId);
    await archiveOn(vehicleId, ARCHIVED_ON);

    await expectRefused(
      await post(token, "/api/daily-lease", {
        vehicleId,
        driverId,
        patternType: "every_day",
        effectiveFrom: "2026-07-05",
        dailyLeaseAmountMinor: "500000",
      }),
      "VEHICLE_ARCHIVED",
    );
    await ctx.cleanup();
  });

  it.each([false, true])("409 VEHICLE_ARCHIVED — a trip (asHold: %s)", async (asHold) => {
    const { ctx, vehicleId, token } = await setup();
    await archiveOn(vehicleId, ARCHIVED_ON);

    await expectRefused(
      await post(token, "/api/trip", {
        vehicleId,
        startDate: "2026-07-05",
        endDate: "2026-07-06",
        asHold,
      }),
      "VEHICLE_ARCHIVED",
    );
    const rows = await db.select().from(trip).where(eq(trip.vehicleId, vehicleId));
    expect(rows).toHaveLength(0);
    await ctx.cleanup();
  });

  it("409 VEHICLE_ARCHIVED — confirming a hold taken before the archive; cancelling it still works", async () => {
    const { ctx, vehicleId, token } = await setup();
    const today = businessToday();
    const tripId = await bookTrip(
      ctx,
      token,
      vehicleId,
      addDays(today, 5),
      addDays(today, 6),
      true,
    );
    await archiveOn(vehicleId, today);

    await expectRefused(await post(token, `/api/trip/${tripId}/confirm`), "VEHICLE_ARCHIVED");
    const cancelled = await post(token, `/api/trip/${tripId}/cancel`, {});
    expect(cancelled.status).toBe(200);
    await ctx.cleanup();
  });

  it("409 VEHICLE_ARCHIVED — a new driver, which would start a new daily lease; the old one is left running", async () => {
    const { ctx, businessId, vehicleId, token } = await setup();
    const dailyLeaseId = await ctx.createDailyLease(
      businessId,
      vehicleId,
      await ctx.createDriver(businessId),
    );
    const driverId = await ctx.createDriver(businessId, { name: "Kamal" });
    await archiveOn(vehicleId, ARCHIVED_ON);

    await expectRefused(
      await post(token, `/api/daily-lease/${dailyLeaseId}/change-driver`, {
        driverId,
        effectiveFrom: "2026-07-08",
      }),
      "VEHICLE_ARCHIVED",
    );
    const [row] = await db.select().from(dailyLease).where(eq(dailyLease.id, dailyLeaseId));
    expect(row?.effectiveTo).toBeNull();
    await ctx.cleanup();
  });

  it("unarchiving is the remedy the message names", async () => {
    const { ctx, vehicleId, token } = await setup();
    await archiveOn(vehicleId, ARCHIVED_ON);
    expect((await post(token, `/api/vehicle/${vehicleId}/unarchive`)).status).toBe(200);

    const [row] = await db.select().from(vehicle).where(eq(vehicle.id, vehicleId));
    expect(row).toMatchObject({ lifecycle: "active", archivedOn: null });

    await bookTrip(ctx, token, vehicleId, "2026-07-20", "2026-07-21");
    await ctx.cleanup();
  });
});

describe("a late entry is allowed up to the day it was archived", () => {
  it("an expense: the archive day is in, the day after is out", async () => {
    const { ctx, vehicleId, token } = await setup();
    await archiveOn(vehicleId, ARCHIVED_ON);

    await recorded(ctx, token, fuel(vehicleId, ARCHIVED_ON));
    await expectRefused(
      await post(token, "/api/expense", fuel(vehicleId, DAY_AFTER)),
      "DATED_AFTER_VEHICLE_ARCHIVED",
    );
    // An overhead cost names no vehicle, so the rule has nothing to say.
    const { vehicleId: _none, ...overhead } = fuel(vehicleId, DAY_AFTER);
    await recorded(ctx, token, overhead);
    await ctx.cleanup();
  });

  it("an incident: the archive day is in, the day after is out", async () => {
    const { ctx, vehicleId, token } = await setup();
    await archiveOn(vehicleId, ARCHIVED_ON);

    const incidentId = await idOf(
      await post(token, "/api/incident", { vehicleId, occurredOn: ARCHIVED_ON }),
    );
    ctx.trackCreatedIncident(incidentId);
    await expectRefused(
      await post(token, "/api/incident", { vehicleId, occurredOn: DAY_AFTER }),
      "DATED_AFTER_VEHICLE_ARCHIVED",
    );
    await ctx.cleanup();
  });

  it("a daily-lease day with no card yet: before the archive confirms, after it does not", async () => {
    const { ctx, businessId, vehicleId, token } = await setup();
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId);
    await archiveOn(vehicleId, ARCHIVED_ON);

    const confirm = (businessDate: string) =>
      post(token, "/api/day-record/confirm", {
        dailyLeaseId,
        businessDate,
        action: "did_not_run",
        lostReason: "breakdown",
      });
    const late = await confirm("2026-07-09");
    expect(late.ok).toBe(true);
    const { id }: { id: string } = await late.json();
    ctx.trackCreatedDayRecord(id);
    await expectRefused(await confirm(DAY_AFTER), "DATED_AFTER_VEHICLE_ARCHIVED");
    await ctx.cleanup();
  });

  it("a vehicle with no recorded archive day takes no late entry at all", async () => {
    const { ctx, vehicleId, token } = await setup();
    await db.update(vehicle).set({ lifecycle: "archived" }).where(eq(vehicle.id, vehicleId));
    await expectRefused(
      await post(token, "/api/expense", fuel(vehicleId, "2026-07-01")),
      "DATED_AFTER_VEHICLE_ARCHIVED",
    );
    await ctx.cleanup();
  });
});

describe("the bills of an incident already on the record", () => {
  async function withIncident(occurredOn: string) {
    const s = await setup();
    const incidentId = await idOf(
      await post(s.token, "/api/incident", { vehicleId: s.vehicleId, occurredOn }),
    );
    s.ctx.trackCreatedIncident(incidentId);
    return { ...s, incidentId };
  }

  it("a repair bill dated after the archive is taken, and corrected later still", async () => {
    const { ctx, vehicleId, token, incidentId } = await withIncident(ARCHIVED_ON);
    await archiveOn(vehicleId, ARCHIVED_ON);

    const bill = { ...fuel(vehicleId, "2026-07-20"), category: "repairs", incidentId };
    const id = await recorded(ctx, token, bill);
    const replacement = await idOf(
      await send("PATCH", token, `/api/expense/${id}`, {
        ...bill,
        spentOn: "2026-07-21",
        reason: "Wrong date",
      }),
    );
    ctx.trackCreatedExpense(replacement);
    await ctx.cleanup();
  });

  it("does not open the door to anything else on the vehicle", async () => {
    const { ctx, vehicleId, token } = await withIncident(ARCHIVED_ON);
    await archiveOn(vehicleId, ARCHIVED_ON);
    await expectRefused(
      await post(token, "/api/expense", fuel(vehicleId, DAY_AFTER)),
      "DATED_AFTER_VEHICLE_ARCHIVED",
    );
    await ctx.cleanup();
  });

  it("an incident dated after the archive lends nothing, even one recorded before it", async () => {
    const { ctx, vehicleId, token, incidentId } = await withIncident(DAY_AFTER);
    await archiveOn(vehicleId, ARCHIVED_ON);
    await expectRefused(
      await post(token, "/api/expense", { ...fuel(vehicleId, DAY_AFTER), incidentId }),
      "DATED_AFTER_VEHICLE_ARCHIVED",
    );
    await ctx.cleanup();
  });

  it("another vehicle's incident lends nothing, at the endpoint or in the database", async () => {
    const { ctx, businessId, periodId, token, incidentId } = await withIncident("2026-07-01");
    const archivedVehicle = await ctx.createVehicle(businessId, { registration: "OTHER-1" });
    await archiveOn(archivedVehicle, ARCHIVED_ON);

    const res = await post(token, "/api/expense", {
      ...fuel(archivedVehicle, DAY_AFTER),
      incidentId,
    });
    expect(res.status).toBeGreaterThanOrEqual(400);
    // Straight at the table, past every check a handler makes: the guard's own
    // refusal, not the foreign key that would have come after it.
    await expect(
      db.insert(expense).values({
        id: newId(),
        businessId,
        vehicleId: archivedVehicle,
        incidentId,
        category: "repairs",
        amountMinor: 1000n,
        spentOn: DAY_AFTER,
        borneBy: "us",
        postedPeriodId: periodId,
      }),
    ).rejects.toSatisfy(isDatedAfterVehicleArchivedViolation);
    await ctx.cleanup();
  });
});

describe("what was already recorded keeps working", () => {
  it("money owed on an old rental is still collected", async () => {
    const { ctx, businessId, periodId, vehicleId, token } = await setup();
    const customerId = await ctx.createCustomer(businessId);
    const obligationId = await ctx.createObligation(businessId, periodId, {
      partyType: "customer",
      customerId,
      vehicleId,
      kind: "rent",
      amountMinor: 70_000n,
    });
    await archiveOn(vehicleId, ARCHIVED_ON);

    const res = await post(token, "/api/payment", {
      partyType: "customer",
      partyId: customerId,
      amountMinor: "70000",
      occurredOn: "2026-07-20",
    });
    expect(res.status).toBe(201);
    const body: { id: string; allocations: unknown[] } = await res.json();
    ctx.trackCreatedPayment(body.id);
    expect(body.allocations).toEqual([
      { obligationId, amountMinor: "70000", kind: "rent", dueOn: "2026-07-15", status: "paid" },
    ]);
    await ctx.cleanup();
  });

  it("a cost dated after the archive is corrected and voided, but not moved later still", async () => {
    const { ctx, vehicleId, token } = await setup();
    const original = await recorded(ctx, token, fuel(vehicleId, "2026-07-15"));
    await archiveOn(vehicleId, ARCHIVED_ON);

    const correction = { ...fuel(vehicleId, "2026-07-15"), amountMinor: "55000", reason: "Typo" };
    await expectRefused(
      await send("PATCH", token, `/api/expense/${original}`, {
        ...correction,
        spentOn: "2026-07-16",
      }),
      "DATED_AFTER_VEHICLE_ARCHIVED",
    );
    // The refusal took the void half with it: the original still stands.
    const [untouched] = await db.select().from(expense).where(eq(expense.id, original));
    expect(untouched?.voidedAt).toBeNull();

    const replacement = await idOf(
      await send("PATCH", token, `/api/expense/${original}`, correction),
    );
    ctx.trackCreatedExpense(replacement);
    const voided = await post(token, `/api/expense/${replacement}/void`, { reason: "Duplicate" });
    expect(voided.status).toBe(200);
    await ctx.cleanup();
  });

  it("void, then record again with replacesId: same date passes, a later one does not", async () => {
    const { ctx, vehicleId, token } = await setup();
    const original = await recorded(ctx, token, fuel(vehicleId, "2026-07-15"));
    await archiveOn(vehicleId, ARCHIVED_ON);
    await post(token, `/api/expense/${original}/void`, { reason: "Wrong amount" });

    await expectRefused(
      await post(token, "/api/expense", {
        ...fuel(vehicleId, "2026-07-16"),
        replacesId: original,
      }),
      "DATED_AFTER_VEHICLE_ARCHIVED",
    );
    await recorded(ctx, token, { ...fuel(vehicleId, "2026-07-15"), replacesId: original });
    await ctx.cleanup();
  });

  it("moving a cost onto an archived vehicle follows the date rule, whatever date it had", async () => {
    const { ctx, businessId, vehicleId, token } = await setup();
    const archivedVehicle = await ctx.createVehicle(businessId, { registration: "OTHER-2" });
    await archiveOn(archivedVehicle, ARCHIVED_ON);
    const original = await recorded(ctx, token, fuel(vehicleId, "2026-07-15"));
    const move = (spentOn: string) =>
      send("PATCH", token, `/api/expense/${original}`, {
        ...fuel(archivedVehicle, spentOn),
        reason: "Wrong vehicle",
      });

    await expectRefused(await move("2026-07-15"), "DATED_AFTER_VEHICLE_ARCHIVED");
    ctx.trackCreatedExpense(await idOf(await move(ARCHIVED_ON)));
    await ctx.cleanup();
  });

  it("a retry of a cost that was saved before the archive gets that cost back, not a refusal", async () => {
    const { ctx, vehicleId, token } = await setup();
    const body = { ...fuel(vehicleId, "2026-07-15"), requestKey: crypto.randomUUID() };
    const first = await recorded(ctx, token, body);
    await archiveOn(vehicleId, ARCHIVED_ON);

    expect(await idOf(await post(token, "/api/expense", body))).toBe(first);
    // A key nobody used before is a new cost, and refused like one.
    await expectRefused(
      await post(token, "/api/expense", { ...body, requestKey: crypto.randomUUID() }),
      "DATED_AFTER_VEHICLE_ARCHIVED",
    );
    await ctx.cleanup();
  });

  it("a retry whose first record was voided since is never answered as saved", async () => {
    const { ctx, vehicleId, token } = await setup();
    const body = { ...fuel(vehicleId, "2026-07-15"), requestKey: crypto.randomUUID() };
    const first = await recorded(ctx, token, body);
    await post(token, `/api/expense/${first}/void`, { reason: "Entered twice" });
    await archiveOn(vehicleId, ARCHIVED_ON);
    await expectRefused(await post(token, "/api/expense", body), "REQUEST_KEY_REUSED");
    await ctx.cleanup();
  });

  it("the interest half of a loan payment is not a new cost", async () => {
    const { ctx, businessId, periodId, vehicleId } = await setup();
    await archiveOn(vehicleId, ARCHIVED_ON);
    const id = newId();
    ctx.trackCreatedExpense(id);
    await db.execute(sql`
      INSERT INTO expense (id, business_id, vehicle_id, category, amount_minor, spent_on,
                           borne_by, posted_period_id)
      VALUES (${id}, ${businessId}, ${vehicleId}, 'finance', 1000, ${DAY_AFTER}, 'us', ${periodId})`);
    const rows = await db.select().from(expense).where(eq(expense.id, id));
    expect(rows).toHaveLength(1);
    await ctx.cleanup();
  });

  it("a day card made before the archive is confirmed even when it is dated after", async () => {
    const { ctx, businessId, periodId, vehicleId, token } = await setup();
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId);
    const cardId = await ctx.createDayRecord(
      businessId,
      periodId,
      dailyLeaseId,
      vehicleId,
      driverId,
      DAY_AFTER,
    );
    await archiveOn(vehicleId, ARCHIVED_ON);
    const res = await post(token, "/api/day-record/confirm", {
      dailyLeaseId,
      businessDate: DAY_AFTER,
      action: "did_not_run",
      lostReason: "breakdown",
    });
    expect(res.ok).toBe(true);
    const body: { id: string } = await res.json();
    expect(body.id).toBe(cardId);
    await ctx.cleanup();
  });

  it("a trip booked before the archive can still be closed", async () => {
    const { ctx, vehicleId, token } = await setup();
    const tripId = await bookTrip(ctx, token, vehicleId, "2026-07-08", "2026-07-12");
    await archiveOn(vehicleId, ARCHIVED_ON);
    const res = await post(token, `/api/trip/${tripId}/close`, { closingDate: "2026-07-12" });
    expect(res.status).toBe(200);
    await ctx.cleanup();
  });
});

describe("archiving a vehicle that is still out", () => {
  const today = businessToday();

  it.each(["active", "closing"] as const)(
    "409 VEHICLE_HAS_RUNNING_LEASE — a rental that is %s, naming what to do; 200 once closed",
    async (status) => {
      const { ctx, businessId, vehicleId, token } = await setup();
      const customerId = await ctx.createCustomer(businessId);
      const leaseId = await ctx.createLease(businessId, vehicleId, customerId, { status });

      const res = await post(token, `/api/vehicle/${vehicleId}/archive`);
      expect(res.status).toBe(409);
      const body: { code: string; error: string } = await res.json();
      expect(body.code).toBe("VEHICLE_HAS_RUNNING_LEASE");
      expect(body.error).toMatch(/close the rental first/);

      await db.execute(sql`UPDATE lease SET status = 'closed' WHERE id = ${leaseId}`);
      expect((await post(token, `/api/vehicle/${vehicleId}/archive`)).status).toBe(200);
      await ctx.cleanup();
    },
  );

  it("409 — a daily lease with no end, then one ending tomorrow; 200 once its last day is today", async () => {
    const { ctx, businessId, vehicleId, token } = await setup();
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId);
    const endOn = (effectiveTo: string) =>
      db.update(dailyLease).set({ effectiveTo }).where(eq(dailyLease.id, dailyLeaseId));

    await expectRefused(
      await post(token, `/api/vehicle/${vehicleId}/archive`),
      "VEHICLE_HAS_RUNNING_LEASE",
    );
    await endOn(addDays(today, 1));
    await expectRefused(
      await post(token, `/api/vehicle/${vehicleId}/archive`),
      "VEHICLE_HAS_RUNNING_LEASE",
    );
    await endOn(today);
    expect((await post(token, `/api/vehicle/${vehicleId}/archive`)).status).toBe(200);
    await ctx.cleanup();
  });

  it("a daily lease agreed to run for months is ended sooner, and then the vehicle can be archived", async () => {
    const { ctx, businessId, vehicleId, token } = await setup();
    const dailyLeaseId = await ctx.createDailyLease(
      businessId,
      vehicleId,
      await ctx.createDriver(businessId),
      { effectiveTo: addDays(today, 120) },
    );
    const refused = await post(token, `/api/vehicle/${vehicleId}/archive`);
    const body: { error: string } = await refused.json();
    expect(body.error).toMatch(/end the daily lease first/);

    const ended = await post(token, `/api/daily-lease/${dailyLeaseId}/end`, { effectiveTo: today });
    expect(ended.status).toBe(200);
    expect((await post(token, `/api/vehicle/${vehicleId}/archive`)).status).toBe(200);
    await ctx.cleanup();
  });

  it("a daily lease that has not started says so; one running today is named first", async () => {
    const { ctx, businessId, vehicleId, token } = await setup();
    const driverId = await ctx.createDriver(businessId);
    const refusal = async () => {
      const res = await post(token, `/api/vehicle/${vehicleId}/archive`);
      expect(res.status).toBe(409);
      const body: { error: string } = await res.json();
      return body.error;
    };
    await ctx.createDailyLease(businessId, vehicleId, driverId, {
      effectiveFrom: addDays(today, 3),
    });
    expect(await refusal()).toMatch(/has not started yet/);
    await ctx.createDailyLease(businessId, vehicleId, driverId, {
      effectiveFrom: addDays(today, -5),
      effectiveTo: addDays(today, 2),
    });
    expect(await refusal()).toMatch(/end the daily lease first/);
    await ctx.cleanup();
  });

  it("409 VEHICLE_HAS_OPEN_TRIP — a booked trip, even one whose dates are past; 200 once cancelled", async () => {
    const { ctx, vehicleId, token } = await setup();
    const tripId = await bookTrip(ctx, token, vehicleId, "2026-07-08", "2026-07-12");

    const refused = await post(token, `/api/vehicle/${vehicleId}/archive`);
    expect(refused.status).toBe(409);
    const body: { code: string; error: string } = await refused.json();
    expect(body.code).toBe("VEHICLE_HAS_OPEN_TRIP");
    expect(body.error).toMatch(/close or cancel the trip first/);

    expect((await post(token, `/api/trip/${tripId}/cancel`, {})).status).toBe(200);
    expect((await post(token, `/api/vehicle/${vehicleId}/archive`)).status).toBe(200);
    await ctx.cleanup();
  });

  it("an open hold does not stand in the way", async () => {
    const { ctx, vehicleId, token } = await setup();
    await bookTrip(ctx, token, vehicleId, addDays(today, 5), addDays(today, 6), true);
    expect((await post(token, `/api/vehicle/${vehicleId}/archive`)).status).toBe(200);
    await ctx.cleanup();
  });

  it("stamps the business date, and archiving again does not move it", async () => {
    const { ctx, vehicleId, token } = await setup();
    const archivedOn = async () =>
      (await db.select().from(vehicle).where(eq(vehicle.id, vehicleId)))[0]?.archivedOn;

    await post(token, `/api/vehicle/${vehicleId}/archive`);
    expect(await archivedOn()).toBe(today);

    await archiveOn(vehicleId, ARCHIVED_ON);
    expect((await post(token, `/api/vehicle/${vehicleId}/archive`)).status).toBe(200);
    expect(await archivedOn()).toBe(ARCHIVED_ON);
    await ctx.cleanup();
  });

  it("an archive and a rental started at the same moment never both succeed", async () => {
    const { ctx, businessId, vehicleId, token } = await setup();
    await ctx.setVehicleArrangement(vehicleId, "A");
    const customerId = await ctx.createCustomer(businessId);

    const [archived, started] = await Promise.all([
      post(token, `/api/vehicle/${vehicleId}/archive`),
      post(token, "/api/lease", rental(vehicleId, customerId)),
    ]);
    if (started.status === 201) {
      ctx.trackCreatedLease(await idOf(started));
      await expectRefused(archived, "VEHICLE_HAS_RUNNING_LEASE");
    } else {
      expect(archived.status).toBe(200);
      await expectRefused(started, "VEHICLE_ARCHIVED");
    }
    await ctx.cleanup();
  });
});

describe("a vehicle archived before 0044 with its daily lease still running", () => {
  const today = businessToday();

  async function legacy() {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId, {
      periodStart: addDays(today, -10),
      periodEnd: addDays(today, 25),
    });
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner_manager");
    const token = await signAccessToken(owner.asgardeoSub);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      effectiveFrom: addDays(today, -10),
    });
    ctx.trackGeneratedDailyLeaseCards(dailyLeaseId);
    const cardDates = async () => {
      const rows = await db
        .select({ businessDate: dayRecord.businessDate })
        .from(dayRecord)
        .where(and(eq(dayRecord.dailyLeaseId, dailyLeaseId), isNull(dayRecord.voidedAt)));
      return rows.map((r) => r.businessDate).sort();
    };
    return { ctx, businessId, vehicleId, token, dailyLeaseId, cardDates };
  }

  it("gets no new day cards from the nightly run", async () => {
    const { ctx, vehicleId, dailyLeaseId, cardDates } = await legacy();
    await archiveOn(vehicleId, addDays(today, -1));
    const { errors } = await generateDayCards(db, today, 10);
    expect(errors.filter((e) => e.sourceId === dailyLeaseId)).toEqual([]);
    expect(await cardDates()).toEqual([]);
    await ctx.cleanup();
  });

  it("a trip across the archive can be cancelled, and gives back only the days up to it", async () => {
    const { ctx, vehicleId, token, cardDates } = await legacy();
    const tripId = await bookTrip(ctx, token, vehicleId, addDays(today, -3), addDays(today, 3));
    await archiveOn(vehicleId, addDays(today, -2));
    expect((await post(token, `/api/trip/${tripId}/cancel`, {})).status).toBe(200);
    expect(await cardDates()).toEqual([addDays(today, -3), addDays(today, -2)]);
    await ctx.cleanup();
  });

  it("the nightly release of an expired hold goes through, and starts no new day", async () => {
    const { ctx, businessId, vehicleId, cardDates } = await legacy();
    const holdId = newId();
    await db.insert(trip).values({
      id: holdId,
      businessId,
      vehicleId,
      status: "hold",
      startDate: addDays(today, 2),
      endDate: addDays(today, 3),
      holdExpiresOn: addDays(today, -1),
    });
    ctx.trackCreatedTrip(holdId);
    await db.insert(vehicleDayAllocation).values({
      id: newId(),
      businessId,
      vehicleId,
      businessDate: addDays(today, 2),
      arrangement: "C",
      sourceType: "trip",
      sourceId: holdId,
      isHold: true,
    });
    await archiveOn(vehicleId, addDays(today, -1));

    await releaseAllExpiredHolds(db, today);
    const [row] = await db.select().from(trip).where(eq(trip.id, holdId));
    expect(row?.status).toBe("cancelled");
    expect(await cardDates()).toEqual([]);
    await ctx.cleanup();
  });
});

/**
 * 0044's own backfill, read out of the migration and run again for one
 * vehicle: by the time any test runs, the real run is long past.
 */
it("the backfill takes the day from the audit trail, in the business's timezone", async () => {
  const migration = readFileSync(
    new URL("../../migrations/0044_vehicle_archive_guard.sql", import.meta.url).pathname,
    "utf8",
  );
  const backfill = /^UPDATE vehicle v\b[\s\S]*?;/m.exec(migration)?.[0].replace(/;$/, "");
  if (backfill === undefined) throw new Error("0044 has no backfill statement");

  const { ctx, businessId, vehicleId } = await setup();
  await db.update(vehicle).set({ lifecycle: "archived" }).where(eq(vehicle.id, vehicleId));
  // 20:00 in London is already tomorrow in Colombo. Dated ahead so that it, and
  // not the row the trigger has just written, is the latest.
  await db.execute(sql`
    INSERT INTO audit_log (business_id, table_name, record_id, action, before_json, after_json, changed_at)
    VALUES (${businessId}, 'vehicle', ${vehicleId}, 'update',
            '{"lifecycle":"active"}', '{"lifecycle":"archived"}', '2030-01-01T20:00:00Z')`);
  await db.$client.query(`${backfill} AND v.id = $1`, [vehicleId]);

  const [row] = await db.select().from(vehicle).where(eq(vehicle.id, vehicleId));
  expect(row?.archivedOn).toBe("2030-01-02");
  await ctx.cleanup();
});

describe("access rules come first", () => {
  it("another business's archived vehicle is 404, never a 409 that confirms it exists", async () => {
    const { ctx, token } = await setup();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    const theirs = await ctx.createVehicle(otherBusinessId);
    await archiveOn(theirs, ARCHIVED_ON);

    const attempts = [
      post(token, "/api/expense", fuel(theirs, DAY_AFTER)),
      post(token, "/api/incident", { vehicleId: theirs, occurredOn: DAY_AFTER }),
      post(token, "/api/trip", {
        vehicleId: theirs,
        startDate: "2026-07-20",
        endDate: "2026-07-21",
      }),
    ];
    for (const attempt of attempts) expect((await attempt).status).toBe(404);
    await ctx.cleanup();
  });

  it("a linked driver is still 403 on an archived vehicle", async () => {
    const { ctx, businessId, vehicleId } = await setup();
    const driverId = await ctx.createDriver(businessId);
    const linked = await mintLinkedDriver(db, ctx, driverId);
    const token = await signAccessToken(linked.asgardeoSub);
    await archiveOn(vehicleId, ARCHIVED_ON);

    const res = await post(token, "/api/expense", fuel(vehicleId, ARCHIVED_ON));
    expect(res.status).toBe(403);
    await ctx.cleanup();
  });
});

/** The set is a judgement written by hand in 0044, so it is pinned by name here. */
it("exactly the intended tables carry the guard", async () => {
  const rows = await db.execute<{ tgname: string }>(sql`
    SELECT t.tgname FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
     WHERE p.proname = 'assert_vehicle_not_archived' ORDER BY t.tgname`);
  expect(rows.rows.map((r) => r.tgname)).toEqual([
    "daily_lease_vehicle_archive_guard",
    "day_record_vehicle_archive_guard",
    "expense_vehicle_archive_guard",
    "incident_vehicle_archive_guard",
    "lease_vehicle_archive_guard",
    "trip_vehicle_archive_guard",
    "trip_vehicle_archive_guard_confirm",
  ]);
});
