import { addDays, asBusinessDate, businessToday, newId } from "@fleetsettle/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { dailyLease, dayRecord, expense, trip, vehicle } from "../../src/db/schema.js";
import { generateDayCards } from "../../src/domain/day-card-generation.js";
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

describe("new work on an archived vehicle is refused", () => {
  it("409 VEHICLE_ARCHIVED — a rental, even one dated before the archive", async () => {
    const { ctx, businessId, vehicleId, token } = await setup();
    await ctx.setVehicleArrangement(vehicleId, "A");
    const customerId = await ctx.createCustomer(businessId);
    await archiveOn(vehicleId, ARCHIVED_ON);

    await expectRefused(
      await post(token, "/api/lease", {
        vehicleId,
        customerId,
        startDate: "2026-07-05",
        billingDay: 5,
        rentAmountMinor: "7000000",
      }),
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
    const tripId = await idOf(
      await post(token, "/api/trip", {
        vehicleId,
        startDate: addDays(today, 5),
        endDate: addDays(today, 6),
        asHold: true,
      }),
    );
    ctx.trackCreatedTrip(tripId);
    await archiveOn(vehicleId, today);

    await expectRefused(await post(token, `/api/trip/${tripId}/confirm`), "VEHICLE_ARCHIVED");
    const cancelled = await post(token, `/api/trip/${tripId}/cancel`, {});
    expect(cancelled.status).toBe(200);
    await ctx.cleanup();
  });

  it("unarchiving is the remedy the message names", async () => {
    const { ctx, vehicleId, token } = await setup();
    await archiveOn(vehicleId, ARCHIVED_ON);
    expect((await post(token, `/api/vehicle/${vehicleId}/unarchive`)).status).toBe(200);

    const [row] = await db.select().from(vehicle).where(eq(vehicle.id, vehicleId));
    expect(row).toMatchObject({ lifecycle: "active", archivedOn: null });

    const tripId = await idOf(
      await post(token, "/api/trip", { vehicleId, startDate: "2026-07-20", endDate: "2026-07-21" }),
    );
    ctx.trackCreatedTrip(tripId);
    await ctx.cleanup();
  });
});

describe("a late entry is allowed up to the day it was archived", () => {
  it("an expense: the archive day is in, the day after is out", async () => {
    const { ctx, vehicleId, token } = await setup();
    await archiveOn(vehicleId, ARCHIVED_ON);

    ctx.trackCreatedExpense(
      await idOf(await post(token, "/api/expense", fuel(vehicleId, ARCHIVED_ON))),
    );
    await expectRefused(
      await post(token, "/api/expense", fuel(vehicleId, DAY_AFTER)),
      "DATED_AFTER_VEHICLE_ARCHIVED",
    );
    // An overhead cost names no vehicle, so the rule has nothing to say.
    const { vehicleId: _none, ...overhead } = fuel(vehicleId, DAY_AFTER);
    ctx.trackCreatedExpense(await idOf(await post(token, "/api/expense", overhead)));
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
    expect(body.allocations).toEqual([{ obligationId, amountMinor: "70000" }]);
    await ctx.cleanup();
  });

  it("a cost dated after the archive is corrected and voided, but not moved later still", async () => {
    const { ctx, vehicleId, token } = await setup();
    const original = await idOf(await post(token, "/api/expense", fuel(vehicleId, "2026-07-15")));
    ctx.trackCreatedExpense(original);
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
    const tripId = await idOf(
      await post(token, "/api/trip", { vehicleId, startDate: "2026-07-08", endDate: "2026-07-12" }),
    );
    ctx.trackCreatedTrip(tripId);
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
      post(token, "/api/lease", {
        vehicleId,
        customerId,
        startDate: "2026-07-05",
        billingDay: 5,
        rentAmountMinor: "7000000",
      }),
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
  it("gets no new day cards, and its trips can still be cancelled", async () => {
    const today = businessToday();
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId, {
      periodStart: addDays(today, -5),
      periodEnd: addDays(today, 25),
    });
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner_manager");
    const token = await signAccessToken(owner.asgardeoSub);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      effectiveFrom: addDays(today, -5),
    });
    ctx.trackGeneratedDailyLeaseCards(dailyLeaseId);
    const tripId = await idOf(
      await post(token, "/api/trip", {
        vehicleId,
        startDate: addDays(today, 2),
        endDate: addDays(today, 3),
      }),
    );
    ctx.trackCreatedTrip(tripId);
    await archiveOn(vehicleId, addDays(today, -1));

    const { errors } = await generateDayCards(db, asBusinessDate(today), 10);
    expect(errors.filter((e) => e.sourceId === dailyLeaseId)).toEqual([]);
    expect((await post(token, `/api/trip/${tripId}/cancel`, {})).status).toBe(200);
    const cards = await db.select().from(dayRecord).where(eq(dayRecord.dailyLeaseId, dailyLeaseId));
    expect(cards).toHaveLength(0);
    await ctx.cleanup();
  });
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
