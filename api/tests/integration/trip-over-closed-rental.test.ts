import type { BusinessDate } from "@fleetsettle/shared";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { obligation, trip, vehicleDayAllocation } from "../../src/db/schema.js";
import { mintUser, signAccessToken } from "../support/auth.js";
import { post } from "../support/client.js";
import { day, idOf, SLOW } from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";
import { rentals, type RentalSetup } from "../support/rentals.js";

/**
 * GAP-334: a closed rental's rent stands, so a trip over its days bills them
 * twice. Its last day is the handover day, which the next thing takes (W-46),
 * unless it is its only day.
 *
 * `setup` opens the month on day(-20). A rental started before that has no days
 * on the calendar for the earlier month, so only its own dates can refuse there.
 */
const db = writer(TEST_DATABASE_URL);
const ctx = new TestContext(db);
afterAll(async () => {
  await ctx.cleanup();
  await db.$client.end();
}, 120_000);

const { bookTrip, closeOn, daysOf, holderOn, refused, rentalOf, setup, tryStart } = rentals(
  db,
  ctx,
);

/** Billed from its own first day, so its first month covers every closing date used here. */
async function startRental(f: RentalSetup, from: BusinessDate, to?: BusinessDate) {
  const res = await post("/api/lease", f.token, {
    ...rentalOf(f, f.nimal, to === undefined ? [from] : [from, to]),
    // eslint-disable-next-line no-restricted-syntax -- a day of the month, not money
    billingDay: Math.min(28, Number(from.slice(8))),
  });
  if (res.status !== 201) throw new Error(`the rental was refused: ${await res.text()}`);
  const id = await idOf(res);
  ctx.trackCreatedLease(id);
  return id;
}

async function closedRental(f: RentalSetup, from: BusinessDate, on: BusinessDate, to = on) {
  const id = await startRental(f, from, to);
  expect((await closeOn(f, id, on)).status).toBe(200);
  expect((await post(`/api/lease/${id}/close-out`, f.token)).status).toBe(200);
  return id;
}

const tryTrip = (f: RentalSetup, startDate: BusinessDate, endDate: BusinessDate) =>
  post("/api/trip", f.token, {
    vehicleId: f.vehicleId,
    customerId: f.kamala,
    startDate,
    endDate,
    agreedAmountMinor: "700000",
  });
const confirm = (f: RentalSetup, id: string) => post(`/api/trip/${id}/confirm`, f.token, {});

/** The trips this business has, and the fares due on them. */
async function tripsOf(f: RentalSetup) {
  const trips = await db
    .select({ status: trip.status })
    .from(trip)
    .where(eq(trip.businessId, f.businessId))
    .orderBy(asc(trip.startDate));
  const fares = await db
    .select({ amount: obligation.amountMinor })
    .from(obligation)
    .where(
      and(
        eq(obligation.businessId, f.businessId),
        eq(obligation.sourceType, "trip"),
        isNull(obligation.voidedAt),
      ),
    );
  return { trips: trips.map((t) => t.status), fares: fares.map((o) => o.amount) };
}

/** Closed on its last day, which is day(-10) or day(-25). */
const RENTALS = [
  ["in the open month", -15, -10],
  ["before the open month, so not on the calendar", -30, -25],
] as const;

describe("a trip over a closed rental's days", SLOW, () => {
  it.each(RENTALS)("is refused, %s, and nothing is recorded", async (name, from, last) => {
    const f = await setup();
    await closedRental(f, day(from), day(last));
    // Its first day, and the last one before the handover.
    for (const [a, b] of [
      [from - 1, from],
      [last - 1, last + 1],
    ] as const) {
      const body = await refused(await tryTrip(f, day(a), day(b)));
      expect(body.code).toBe("VEHICLE_DOUBLE_BOOKED");
      expect(body.details).toMatchObject({
        conflict: {
          sourceType: "lease",
          from: day(from),
          to: day(last),
          holderLabel: "Nimal Perera",
        },
        // The calendar says when it is next free; off it, no date is guessed.
        nextFreeFrom: name === "in the open month" ? day(last) : null,
      });
    }
    expect(await tripsOf(f)).toEqual({ trips: [], fares: [] });
  });

  it.each(RENTALS)("may start on the handover day, %s", async (_n, from, last) => {
    const f = await setup();
    const rental = await closedRental(f, day(from), day(last));
    const before = await daysOf(f, rental);

    const res = await tryTrip(f, day(last), day(last + 1));
    expect(res.status).toBe(201);
    const id = await idOf(res);
    ctx.trackCreatedTrip(id);
    expect(await daysOf(f, id)).toEqual([day(last), day(last + 1)]);
    expect(await holderOn(f, day(last))).toEqual([id]);
    expect(await daysOf(f, rental)).toEqual(before.filter((d) => d !== day(last)));
    const given = await db
      .select({ date: vehicleDayAllocation.businessDate, by: vehicleDayAllocation.voidedBy })
      .from(vehicleDayAllocation)
      .where(
        and(eq(vehicleDayAllocation.sourceId, rental), isNotNull(vehicleDayAllocation.voidedAt)),
      );
    expect(given).toEqual(
      before.includes(day(last)) ? [{ date: day(last), by: expect.any(String) as string }] : [],
    );
    expect(await tripsOf(f)).toEqual({ trips: ["booked"], fares: [7_000_00n] });
  });

  it.each(RENTALS)("a rental closed early frees what is after, %s", async (_n, from, last) => {
    const f = await setup();
    await closedRental(f, day(from), day(from + 2), day(last));
    await refused(await tryTrip(f, day(from + 1), day(from + 1)));
    await bookTrip(f, day(from + 2), day(last));
    expect((await tripsOf(f)).trips).toEqual(["booked"]);
  });

  // ⚑ That day is all the rent was for, so nothing is handed over.
  it.each([
    ["in the open month", -10, -10],
    ["in the open month, agreed for longer", -10, -7],
    ["before the open month", -25, -25],
    ["before the open month, agreed for longer", -25, -22],
  ])("a rental that ran for one day keeps it, %s", async (_n, on, agreed) => {
    const f = await setup();
    const rental = await closedRental(f, day(on), day(on), day(agreed));
    const before = await daysOf(f, rental);
    const isRefused = async (res: Response, nextFreeFrom: string | null) => {
      const body = await refused(res);
      expect(body.code).toBe("VEHICLE_DOUBLE_BOOKED");
      expect(body.details).toMatchObject({
        conflict: { sourceType: "lease", to: day(on), holderLabel: "Nimal Perera" },
        nextFreeFrom,
      });
    };

    const free = before.length > 0 ? day(on + 1) : null;
    await isRefused(await tryTrip(f, day(on), day(agreed)), free);
    await isRefused(await tryTrip(f, day(on - 1), day(on + 1)), free);
    const held = await bookTrip(f, day(on - 1), day(on), true);
    await isRefused(await confirm(f, held), null);
    expect(await tripsOf(f)).toEqual({ trips: ["hold"], fares: [] });
    expect(await daysOf(f, rental)).toEqual(before);
    // The day after it is free, and the next rental may still start on it (GAP-278).
    await bookTrip(f, day(on + 1), day(on + 1));
    const next = await tryStart(f, f.kamala, day(on), day(on));
    expect(next.status).toBe(201);
    ctx.trackCreatedLease(await idOf(next));
  });

  it("a trip takes only the handover day on its own dates and vehicle", async () => {
    const [f, stranger] = [await setup(), await setup()];
    const otherVehicle = await ctx.createVehicle(f.businessId, { registration: "OTHER-1" });
    await ctx.setVehicleArrangement(otherVehicle, "A", { effectiveFrom: "2025-01-01" });
    const others: [RentalSetup, string][] = [];
    const rentalOn = async (s: RentalSetup, from: number, to: number) => {
      const id = await closedRental(s, day(from), day(to));
      return [s, id] as [RentalSetup, string];
    };
    const [, taken] = await rentalOn(f, -15, -10);
    others.push(
      await rentalOn(f, -19, -17),
      await rentalOn(f, -8, -5),
      await rentalOn({ ...f, vehicleId: otherVehicle }, -15, -10),
      await rentalOn(stranger, -15, -10),
    );
    const days = () => Promise.all(others.map(([s, id]) => daysOf(s, id)));
    const before = await days();
    expect(before.map((d) => d.length)).toEqual([3, 4, 6, 6]);

    await bookTrip(f, day(-10), day(-9));
    expect(await daysOf(f, taken)).toHaveLength(5);
    expect(await days()).toEqual(before);
  });

  it.each([
    ["closed, before the open month", -30, -25, -31],
    ["running, past the days reserved ahead", 85, 200, 84],
  ])("no date is suggested on a rental's days, %s", async (name, from, last, asked) => {
    const f = await setup();
    if (name.startsWith("closed")) await closedRental(f, day(from), day(last));
    else {
      await ctx.createLease(f.businessId, f.vehicleId, f.nimal, {
        startDate: day(from),
        endDate: day(last),
        status: "active",
      });
    }
    await bookTrip(f, day(asked), day(asked));
    const body = await refused(await tryTrip(f, day(asked), day(asked)));
    expect(body.details).toMatchObject({
      conflict: { sourceType: "trip", from: day(asked) },
      nextFreeFrom: null,
    });
  });

  it("a refusal names what is in the way, not the rental whose handover day it shares", async () => {
    const f = await setup();
    await closedRental(f, day(-15), day(-10));
    await bookTrip(f, day(-9), day(-9));
    const body = await refused(await tryTrip(f, day(-10), day(-9)));
    expect(body.details).toMatchObject({
      conflict: { sourceType: "trip", from: day(-9), holderLabel: "Kamala Silva" },
      nextFreeFrom: day(-8),
    });
  });

  it.each(RENTALS)(
    "a rental running or being closed keeps its last day, %s",
    async (_n, from, last) => {
      const f = await setup();
      const rental = await startRental(f, day(from), day(last));
      await refused(await tryTrip(f, day(last), day(last + 1)));
      expect((await closeOn(f, rental, day(last))).status).toBe(200);
      await refused(await tryTrip(f, day(last), day(last + 1)));
      expect((await tripsOf(f)).trips).toEqual([]);
    },
  );

  it("what a rental being closed still has reserved is freed by its last step, not by a trip", async () => {
    const f = await setup();
    const rental = await startRental(f, day(-15));
    expect((await closeOn(f, rental, day(-10))).status).toBe(200);
    await refused(await tryTrip(f, day(-8), day(-7)));
    expect((await post(`/api/lease/${rental}/close-out`, f.token)).status).toBe(200);
    await bookTrip(f, day(-8), day(-7));
  });

  it("a rental cancelled before it started has no days", async () => {
    const f = await setup();
    const rental = await startRental(f, day(3), day(10));
    expect((await post(`/api/lease/${rental}/cancel`, f.token, {})).status).toBe(200);
    // Its first day, and the day before it, which is what its last day says.
    await bookTrip(f, day(2), day(4));
    const held = await bookTrip(f, day(5), day(6), true);
    expect((await confirm(f, held)).status).toBe(200);
  });
});

describe("a hold over a closed rental's days", SLOW, () => {
  it.each(RENTALS)(
    "is placed as before, %s, but not confirmed, and stays a hold",
    async (_n, from, last) => {
      const f = await setup();
      const rental = await closedRental(f, day(from), day(last));
      const before = await daysOf(f, rental);
      const id = await bookTrip(f, day(last - 1), day(last), true);

      const body = await refused(await confirm(f, id));
      expect(body.code).toBe("VEHICLE_DOUBLE_BOOKED");
      expect(body.error).toContain("on a rental to Nimal Perera");
      expect(await tripsOf(f)).toEqual({ trips: ["hold"], fares: [] });
      expect(await daysOf(f, rental)).toEqual(before);
    },
  );

  it.each(RENTALS)("is confirmed from the handover day on, %s", async (_n, from, last) => {
    const f = await setup();
    await closedRental(f, day(from), day(last));
    const id = await bookTrip(f, day(last), day(last + 1), true);
    expect((await confirm(f, id)).status).toBe(200);
    expect(await holderOn(f, day(last))).toEqual([id]);
    expect((await tripsOf(f)).trips).toEqual(["booked"]);
  });
});

it(
  "another business can neither book the vehicle nor confirm the hold, and is told nothing",
  SLOW,
  async () => {
    const f = await setup();
    await closedRental(f, day(-15), day(-10));
    const held = await bookTrip(f, day(-14), day(-13), true);
    const stranger = await ctx.createBusiness();
    const owner = await mintUser(db, ctx, stranger, "owner");
    const theirs = { ...f, token: await signAccessToken(owner.asgardeoSub) };
    for (const res of [await tryTrip(theirs, day(-14), day(-13)), await confirm(theirs, held)]) {
      expect(res.status).toBe(404);
      expect(await res.text()).not.toContain("Nimal");
    }
    expect(await tripsOf(f)).toEqual({ trips: ["hold"], fares: [] });
  },
);
