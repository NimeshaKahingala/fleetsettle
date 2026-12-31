import type { BusinessDate } from "@fleetsettle/shared";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { trip } from "../../src/db/schema.js";
import { post } from "../support/client.js";
import { day, idOf, SLOW } from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";
import { rentals, type RentalSetup } from "../support/rentals.js";

/**
 * GAP-342: what a refused trip is told when there is a hold about. A hold has
 * never refused a trip, so it is not what the refusal names. The date offered
 * is free of live holds as well; whether a hold should stop a trip is GAP-324's.
 */
const db = writer(TEST_DATABASE_URL);
const ctx = new TestContext(db);
afterAll(async () => {
  await ctx.cleanup();
  await db.$client.end();
}, 120_000);

const { bookTrip, holderOn, refused, setup, start } = rentals(db, ctx);

const tryTrip = (f: RentalSetup, startDate: BusinessDate, endDate: BusinessDate) =>
  post("/api/trip", f.token, { vehicleId: f.vehicleId, startDate, endDate });

/** What the refusal says. */
async function answer(f: RentalSetup, from: number, to: number) {
  const body = await refused(await tryTrip(f, day(from), day(to)));
  expect(body.code).toBe("VEHICLE_DOUBLE_BOOKED");
  return body.details as { conflict: Record<string, unknown>; nextFreeFrom: string | null };
}
async function isAccepted(f: RentalSetup, from: number, to: number) {
  const res = await tryTrip(f, day(from), day(to));
  expect(res.status).toBe(201);
  const id = await idOf(res);
  ctx.trackCreatedTrip(id);
  return id;
}
const runOut = (id: string) =>
  db
    .update(trip)
    .set({ holdExpiresOn: day(-1) })
    .where(eq(trip.id, id));

describe("a trip refused with a hold on one of its days (GAP-342)", SLOW, () => {
  it.each([
    ["on the day before", 5, 5],
    ["on every day", 5, 6],
  ])("names the rental, not the hold %s", async (_n, a, b) => {
    const f = await setup();
    await bookTrip(f, day(a), day(b), true);
    await start(f, f.nimal, day(6), day(8));
    expect(await answer(f, 5, 6)).toEqual({
      conflict: {
        sourceType: "lease",
        from: day(6),
        to: day(8),
        holderLabel: "Nimal Perera",
        destination: null,
      },
      nextFreeFrom: day(9),
    });
    await isAccepted(f, 9, 10);
  });

  it("names the booked trip that shares a day with it", async () => {
    const f = await setup();
    await bookTrip(f, day(5), day(6), true);
    await bookTrip(f, day(6), day(7));
    expect(await answer(f, 4, 6)).toMatchObject({
      conflict: { sourceType: "trip", from: day(6), to: day(7) },
      nextFreeFrom: day(8),
    });
  });

  it("names the booked trip, not a daily lease whose day the trip would have taken", async () => {
    const f = await setup();
    const driverId = await ctx.createDriver(f.businessId);
    const leaseId = await ctx.createDailyLease(f.businessId, f.vehicleId, driverId, {
      effectiveFrom: day(4),
      effectiveTo: day(5),
    });
    for (const on of [4, 5])
      await ctx.createVehicleDayAllocation(f.businessId, f.vehicleId, day(on), "B", leaseId);
    await bookTrip(f, day(6), day(6));
    expect((await answer(f, 5, 6)).conflict).toMatchObject({ sourceType: "trip", from: day(6) });
    // Refused for the trip only: the daily lease's day alone is given up.
    const id = await isAccepted(f, 5, 5);
    expect(await holderOn(f, day(5))).toEqual([id]);
  });
});

describe("the date it is offered", SLOW, () => {
  it.each([
    ["passes over a live hold on its first day", 7, 9],
    ["passes over a live hold on its last day", 8, 9],
  ])("%s", async (_n, held, expected) => {
    const f = await setup();
    await bookTrip(f, day(5), day(6));
    await bookTrip(f, day(held), day(8), true);
    expect((await answer(f, 5, 6)).nextFreeFrom).toBe(day(expected));
  });

  it("does not pass over a hold that has run out (ST-5), and booking it releases that hold", async () => {
    const f = await setup();
    await bookTrip(f, day(5), day(6));
    const stale = await bookTrip(f, day(7), day(8), true);
    await runOut(stale);
    expect((await answer(f, 5, 6)).nextFreeFrom).toBe(day(7));
    const id = await isAccepted(f, 7, 8);
    expect(await holderOn(f, day(7))).toEqual([id]);
  });

  it("passes over a hold on its last day of holding, and another vehicle's run-out hold is left alone", async () => {
    const f = await setup();
    const other = await setup();
    const theirs = await bookTrip(other, day(7), day(8), true);
    await runOut(theirs);
    await bookTrip(f, day(5), day(6));
    expect(await holderOn(other, day(7))).toEqual([theirs]);
    const id = await bookTrip(f, day(7), day(8), true);
    await db
      .update(trip)
      .set({ holdExpiresOn: day(0) })
      .where(eq(trip.id, id));
    expect((await answer(f, 5, 6)).nextFreeFrom).toBe(day(9));
  });

  it("is after both rentals when one follows another, and a gap shorter than the trip is not offered", async () => {
    const f = await setup();
    await start(f, f.nimal, day(5), day(10));
    await start(f, f.kamala, day(10), day(12));
    await bookTrip(f, day(14), day(14));
    expect((await answer(f, 6, 7)).nextFreeFrom).toBe(day(15));
    await refused(await tryTrip(f, day(13), day(14)));
    await isAccepted(f, 15, 16);
  });
});
