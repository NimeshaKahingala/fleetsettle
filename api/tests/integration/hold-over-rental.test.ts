import { and, asc, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import type { BusinessDate } from "@fleetsettle/shared";
import { writer } from "../../src/db/client.js";
import { obligation, trip, vehicleDayAllocation } from "../../src/db/schema.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { post } from "../support/client.js";
import { AROUND_TODAY, day, idOf, SLOW } from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-309: a hold does not stop a rental being started over its days, so
 * confirming one has to look for a rental, as booking the trip outright does.
 *
 * **Not covered:** a rental being started at the same moment as the confirm.
 * It needs two people writing at once, and `bookTrip` has the same opening.
 */
const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});

async function setUp() {
  const ctx = new TestContext(db);
  const businessId = await ctx.createBusiness();
  await ctx.createOpenPeriod(businessId, AROUND_TODAY);
  const vehicleId = await ctx.createVehicle(businessId);
  await ctx.setVehicleArrangement(vehicleId, "A", { effectiveFrom: "2025-01-01" });
  const tripCustomerId = await ctx.createCustomer(businessId, { name: "Trip Customer" });
  const rentalCustomerId = await ctx.createCustomer(businessId, { name: "Rental Customer" });
  const owner = await mintUser(db, ctx, businessId, "owner");
  const token = await signAccessToken(owner.asgardeoSub);
  return { ctx, businessId, vehicleId, tripCustomerId, rentalCustomerId, token };
}
type SetUp = Awaited<ReturnType<typeof setUp>>;

async function hold(s: SetUp, from: BusinessDate, to: BusinessDate) {
  const res = await post("/api/trip", s.token, {
    vehicleId: s.vehicleId,
    customerId: s.tripCustomerId,
    startDate: from,
    endDate: to,
    agreedAmountMinor: "700000",
    asHold: true,
  });
  expect(res.status).toBe(201);
  const id = await idOf(res);
  s.ctx.trackCreatedTrip(id);
  return id;
}
const confirm = (token: string, id: string) => post(`/api/trip/${id}/confirm`, token, {});

async function startRental(s: SetUp, startDate: BusinessDate) {
  const res = await post("/api/lease", s.token, {
    vehicleId: s.vehicleId,
    customerId: s.rentalCustomerId,
    startDate,
    billingDay: 12,
    rentAmountMinor: "3100000",
    reminderDaysBefore: 3,
  });
  expect(res.status).toBe(201);
  const id = await idOf(res);
  s.ctx.trackCreatedLease(id);
  return id;
}

/** Everything a confirm writes: the trip, its reservations, and what its customer owes. */
async function written(tripId: string) {
  const trips = await db.select().from(trip).where(eq(trip.id, tripId));
  const reservations = await db
    .select()
    .from(vehicleDayAllocation)
    .where(eq(vehicleDayAllocation.sourceId, tripId))
    .orderBy(asc(vehicleDayAllocation.businessDate));
  const fares = await db
    .select({ amount: obligation.amountMinor })
    .from(obligation)
    .where(and(eq(obligation.sourceType, "trip"), eq(obligation.sourceId, tripId)));
  return { trips, reservations, fares };
}

describe.concurrent("GAP-309: confirming a hold looks for a rental", SLOW, () => {
  it.each([
    ["5 to 6", 5, 6],
    ["120 to 121, past the calendar's horizon", 120, 121],
  ])("is refused on days %s of an open-ended rental, and nothing is written", async (_, a, b) => {
    const s = await setUp();
    const id = await hold(s, day(a), day(b));
    await startRental(s, day(0));
    const before = await written(id);
    expect(before.trips).toMatchObject([{ status: "hold" }]);
    expect(before.fares).toEqual([]);

    const res = await confirm(s.token, id);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: "VEHICLE_DOUBLE_BOOKED",
      error: expect.stringContaining("Rental Customer") as string,
      details: {
        conflict: {
          sourceType: "lease",
          from: day(0),
          to: null,
          holderLabel: "Rental Customer",
        },
        nextFreeFrom: null,
      },
    });
    expect(await written(id)).toEqual(before);
    await s.ctx.cleanup();
  });

  it.each([
    ["ending on the hold's first day", 0, 5, "active", day(6)],
    ["starting on its last day", 6, 30, "active", day(31)],
    ["being closed, whose days are still its own", 0, 5, "closing", day(6)],
  ] as const)(
    "one shared day is enough: a rental %s",
    async (_, from, to, status, nextFreeFrom) => {
      const s = await setUp();
      const id = await hold(s, day(5), day(6));
      await s.ctx.createLease(s.businessId, s.vehicleId, s.rentalCustomerId, {
        startDate: day(from),
        endDate: day(to),
        status,
      });
      const res = await confirm(s.token, id);
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ details: { nextFreeFrom } });
      await s.ctx.cleanup();
    },
  );

  it("the rental is named when its days are on the calendar too", async () => {
    const s = await setUp();
    const id = await hold(s, day(5), day(6));
    const rentalId = await s.ctx.createLease(s.businessId, s.vehicleId, s.rentalCustomerId, {
      startDate: day(0),
      status: "active",
    });
    await s.ctx.createVehicleDayAllocation(s.businessId, s.vehicleId, day(5), "A", rentalId);
    const before = await written(id);

    // Looked for before the hold's days are claimed, or the calendar refuses them first.
    const res = await confirm(s.token, id);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: "VEHICLE_DOUBLE_BOOKED",
      error: expect.stringContaining("on a rental to Rental Customer") as string,
    });
    expect(await written(id)).toEqual(before);
    await s.ctx.cleanup();
  });

  it.each([
    ["no rental", undefined],
    ["a rental that ends the day before", { from: 0, to: 4, status: "active" }],
    ["a rental that starts the day after", { from: 7, to: undefined, status: "active" }],
    ["a rental closed before then", { from: -20, to: -1, status: "closed" }],
  ] as const)("is confirmed, and the fare is due, with %s", async (_, rental) => {
    const s = await setUp();
    const id = await hold(s, day(5), day(6));
    if (rental !== undefined) {
      await s.ctx.createLease(s.businessId, s.vehicleId, s.rentalCustomerId, {
        startDate: day(rental.from),
        ...(rental.to !== undefined ? { endDate: day(rental.to) } : {}),
        status: rental.status,
      });
    }
    expect((await confirm(s.token, id)).status).toBe(200);
    const after = await written(id);
    expect(after.trips).toMatchObject([{ status: "booked", holdExpiresOn: null }]);
    expect(after.reservations.map((r) => [r.businessDate, r.isHold])).toEqual([
      [day(5), false],
      [day(6), false],
    ]);
    expect(after.fares).toEqual([{ amount: 7_000_00n }]);
    await s.ctx.cleanup();
  });

  it("another business's rental neither stands in the way nor is named, and its owner cannot reach the hold", async () => {
    const [s, other] = [await setUp(), await setUp()];
    await startRental(other, day(0));
    const id = await hold(s, day(5), day(6));

    const theirs = await confirm(other.token, id);
    expect(theirs.status).toBe(404);
    const ours = await confirm(s.token, id);
    expect(ours.status).toBe(200);
    expect(await ours.text()).not.toContain("Rental Customer");
    await other.ctx.cleanup();
    await s.ctx.cleanup();
  });

  it("a linked driver gets the same refusal with a rental in the way as without one", async () => {
    const s = await setUp();
    const driverId = await s.ctx.createDriver(s.businessId);
    const { asgardeoSub } = await mintLinkedDriver(db, s.ctx, driverId);
    const driverToken = await signAccessToken(asgardeoSub);
    const id = await hold(s, day(5), day(6));

    const answer = async () => {
      const res = await confirm(driverToken, id);
      const { error, code }: { error: string; code: string } = await res.json();
      return { status: res.status, error, code };
    };
    const without = await answer();
    expect(without).toMatchObject({ status: 403, code: "FORBIDDEN_CAPABILITY" });
    await startRental(s, day(0));
    expect(await answer()).toEqual(without);
    await s.ctx.cleanup();
  });
});
