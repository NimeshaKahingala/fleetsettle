import type { BusinessDate } from "@fleetsettle/shared";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { writer } from "../../src/db/client.js";
import {
  dailyLease,
  dayRecord,
  driver,
  obligation,
  trip,
  vehicleArrangement,
  vehicleDayAllocation,
} from "../../src/db/schema.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { get, post } from "../support/client.js";
import {
  changeDriver,
  confirmPaid,
  day,
  daysBetween,
  earlierDays,
  fleet,
  idOf,
  leaseWithNoCards,
  liveCards,
  moneyOf,
  nothing,
  SLOW,
  startLease,
  type Fleet,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-292, GAP-293: a daily lease with an agreed last day is running until that
 * day has passed. Each test has a business of its own and they run side by
 * side, because a request takes seconds in CI; none runs the nightly job.
 *
 * **Not covered here:** that the move's lock on the daily leases really makes
 * another person wait. Only two people writing at the same moment would show
 * it: confirm-day-locks.test.ts. What the move does about a daily lease made
 * while it waited is in `day-cards-when-something-fails.test.ts`, where a hook
 * stands in for the wait.
 */
const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});

/** The open month reaches past today, so days to come have cards too. */
const MONTH = { periodStart: day(-15), periodEnd: day(20) };

const setUp = async () => {
  const ctx = new TestContext(db);
  const f = await fleet(db, ctx, MONTH);
  ctx.trackCreatedVehicle(f.vehicleId);
  return { ctx, f };
};
const moveToRental = (f: Fleet, effectiveFrom: BusinessDate, token = f.token) =>
  post(`/api/vehicle/${f.vehicleId}/arrangement`, token, { arrangement: "A", effectiveFrom });
const changeAmount = (f: Fleet, id: string, effectiveFrom: BusinessDate, token = f.token) =>
  post(`/api/daily-lease/${id}/rate`, token, { dailyLeaseAmountMinor: "600000", effectiveFrom });
const skip = (f: Fleet, id: string, exceptionDate: BusinessDate) =>
  post(`/api/daily-lease/${id}/exception`, f.token, { exceptionDate });

const lastDayOf = async (id: string) =>
  (await db.select().from(dailyLease).where(eq(dailyLease.id, id)))[0]?.effectiveTo;
const cardDays = async (id: string) => (await liveCards(db, id)).map((c) => c.businessDate);
async function reservedDays(sourceId: string) {
  const rows = await db
    .select({ date: vehicleDayAllocation.businessDate })
    .from(vehicleDayAllocation)
    .where(and(eq(vehicleDayAllocation.sourceId, sourceId), isNull(vehicleDayAllocation.voidedAt)))
    .orderBy(asc(vehicleDayAllocation.businessDate));
  return rows.map((r) => r.date);
}
const arrangementsOf = (vehicleId: string) =>
  db.select().from(vehicleArrangement).where(eq(vehicleArrangement.vehicleId, vehicleId));
async function homeToday(f: Fleet) {
  const res = await get("/api/daily-lease", f.token);
  expect(res.status).toBe(200);
  const rows: { id: string; dailyLeaseAmountMinor: string }[] = await res.json();
  return rows;
}
async function book(
  ctx: TestContext,
  f: Fleet,
  from: BusinessDate,
  to: BusinessDate,
  hold = false,
) {
  const res = await post("/api/trip", f.token, {
    vehicleId: f.vehicleId,
    startDate: from,
    endDate: to,
    agreedAmountMinor: "0",
    driverFeeMinor: "0",
    asHold: hold,
  });
  expect(res.status).toBe(201);
  const id = await idOf(res);
  ctx.trackCreatedTrip(id);
  return id;
}

describe.concurrent("GAP-292: a vehicle moved to rental ends its daily lease", SLOW, () => {
  it("one agreed to a last day still to come: only the rental bills today", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-5), day(0), day(9));
    expect(await cardDays(id)).toEqual(daysBetween(day(-5), day(9)));

    expect((await moveToRental(f, day(0))).status).toBe(201);
    const customerId = await ctx.createCustomer(f.businessId);
    const rental = await post("/api/lease", f.token, {
      vehicleId: f.vehicleId,
      customerId,
      startDate: day(0),
      billingDay: 12,
      rentAmountMinor: "9000000",
      reminderDaysBefore: 3,
    });
    expect(rental.status).toBe(201);
    ctx.trackCreatedLease(await idOf(rental));

    expect(await lastDayOf(id)).toBe(day(-1));
    const before = daysBetween(day(-5), day(-1));
    expect(await reservedDays(id)).toEqual(before);
    expect(await cardDays(id)).toEqual(before);
    const cancelled = await db
      .select({ date: dayRecord.businessDate, why: dayRecord.voidedReason, by: dayRecord.voidedBy })
      .from(dayRecord)
      .where(and(eq(dayRecord.dailyLeaseId, id), eq(dayRecord.businessDate, day(0))));
    expect(cancelled).toEqual([
      { date: day(0), why: "Vehicle moved off daily lease", by: f.userId },
    ]);

    expect(await homeToday(f)).toEqual([]);
    expect((await earlierDays(f)).map((r) => r.businessDate)).toEqual(before);
    expect((await confirmPaid(f, id, day(0))).status).toBe(400);
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);
    const billed = await db
      .select({ amount: obligation.amountMinor, source: obligation.sourceType })
      .from(obligation)
      .where(eq(obligation.businessId, f.businessId));
    expect(billed).toEqual([{ amount: 90_000_00n, source: "billing_period" }]);
    await ctx.cleanup();
  });

  it.each([
    ["with an agreed last day", 9],
    ["with none", undefined],
  ])("is refused when a day from then on is recorded, %s, and nothing changes", async (_, end) => {
    const { ctx, f } = await setUp();
    const lastDay = end === undefined ? undefined : day(end);
    const id = await startLease(db, ctx, f, day(-2), day(0), lastDay);
    const confirmed = await confirmPaid(f, id, day(0));
    expect(confirmed.status).toBe(201);
    for (const card of await liveCards(db, id)) ctx.trackCreatedDayRecord(card.id);
    const before = [await liveCards(db, id), await reservedDays(id)];

    const res = await moveToRental(f, day(0));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "VALIDATION_ERROR",
      error: expect.stringContaining("already recorded") as string,
    });
    expect(await lastDayOf(id)).toBe(lastDay ?? null);
    expect([await liveCards(db, id), await reservedDays(id)]).toEqual(before);
    expect(await arrangementsOf(f.vehicleId)).toMatchObject([
      { arrangement: "B", effectiveTo: null },
    ]);

    // The day after the recorded one is free to move.
    expect((await moveToRental(f, day(1))).status).toBe(201);
    expect(await lastDayOf(id)).toBe(day(0));
    await ctx.cleanup();
  });

  it("is refused when the recorded day stayed with the driver before, whose daily lease now ends sooner", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-5), day(0), day(5));
    expect((await confirmPaid(f, id, day(0))).status).toBe(201);
    for (const card of await liveCards(db, id)) ctx.trackCreatedDayRecord(card.id);
    const next = await changeDriver(ctx, f, id, day(-1));
    expect(await lastDayOf(id)).toBe(day(-2));

    expect((await moveToRental(f, day(0))).status).toBe(400);
    expect(await lastDayOf(next)).toBe(day(5));
    expect(await arrangementsOf(f.vehicleId)).toHaveLength(1);

    expect((await moveToRental(f, day(1))).status).toBe(201);
    expect(await lastDayOf(next)).toBe(day(0));
    expect(await moneyOf(db, f.businessId)).toEqual({ owed: [5_000_00n], paid: [5_000_00n] });
    await ctx.cleanup();
  });

  it("a daily lease with no last day cannot be ended before a recorded day; one that was ended so still refuses the move", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-5), day(0));
    expect((await confirmPaid(f, id, day(0))).status).toBe(201);
    for (const card of await liveCards(db, id)) ctx.trackCreatedDayRecord(card.id);
    const before = [await liveCards(db, id), await reservedDays(id)];

    const end = (effectiveTo: BusinessDate) =>
      post(`/api/daily-lease/${id}/end`, f.token, { effectiveTo });
    const refused = await end(day(-1));
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: expect.stringContaining("already recorded") as string,
    });
    expect(await lastDayOf(id)).toBeNull();
    expect([await liveCards(db, id), await reservedDays(id)]).toEqual(before);

    // As the old rule could leave it: no daily lease reaches the recorded day.
    await db
      .update(dailyLease)
      .set({ effectiveTo: day(-1) })
      .where(eq(dailyLease.id, id));
    expect((await moveToRental(f, day(0))).status).toBe(400);
    expect(await arrangementsOf(f.vehicleId)).toHaveLength(1);
    await ctx.cleanup();
  });

  it("is refused on the daily lease's own first day, and accepted the day after", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(0), day(0), day(5));
    expect((await moveToRental(f, day(0))).status).toBe(400);
    expect(await lastDayOf(id)).toBe(day(5));
    expect((await moveToRental(f, day(1))).status).toBe(201);
    expect(await lastDayOf(id)).toBe(day(0));
    await ctx.cleanup();
  });

  it("is refused while another daily lease is agreed to start later, and the running one is untouched", async () => {
    const { ctx, f } = await setUp();
    const running = await startLease(db, ctx, f, day(-2), day(0), day(3));
    const next = await startLease(db, ctx, f, day(5), day(0), day(9));

    expect((await moveToRental(f, day(1))).status).toBe(400);
    expect(await lastDayOf(running)).toBe(day(3));
    expect(await lastDayOf(next)).toBe(day(9));
    expect(await cardDays(running)).toEqual(daysBetween(day(-2), day(3)));
    expect(await arrangementsOf(f.vehicleId)).toHaveLength(1);
    await ctx.cleanup();
  });

  it("dated back to before a last day that has passed: those days are not left on the daily lease", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-8), day(0), day(-1));
    expect((await moveToRental(f, day(-3))).status).toBe(201);
    expect(await lastDayOf(id)).toBe(day(-4));
    expect(await cardDays(id)).toEqual(daysBetween(day(-8), day(-4)));
    await ctx.cleanup();
  });
});

describe.concurrent("GAP-293: Home asks about the daily leases running today", SLOW, () => {
  it("one on its last day is listed; one ended yesterday and one starting tomorrow are not", async () => {
    const { ctx, f } = await setUp();
    const on = async (from: number, to?: number) => {
      const registration = `DL ${from.toString()} ${String(to)}`;
      const vehicleId = await ctx.createVehicle(f.businessId, { registration });
      return leaseWithNoCards(ctx, { ...f, vehicleId }, day(from), to === undefined ? to : day(to));
    };
    const running = [await on(-3, 0), await on(0, 0), await on(-3, 9), await on(-3)];
    await on(-3, -1);
    await on(1);
    await on(1, 9);
    expect((await homeToday(f)).map((r) => r.id).sort()).toEqual(running.sort());
    await ctx.cleanup();
  });

  it("at the amount in force today, not one agreed from a later day", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0), day(9));
    expect((await changeAmount(f, id, day(2))).status).toBe(201);
    expect(await homeToday(f)).toMatchObject([{ id, dailyLeaseAmountMinor: "500000" }]);
    await ctx.cleanup();
  });

  it("once, after the amount has changed, at the new amount", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0), day(9));
    expect((await changeAmount(f, id, day(-1))).status).toBe(201);
    const home = await homeToday(f);
    expect(home).toHaveLength(1);
    expect(home).toMatchObject([{ id, dailyLeaseAmountMinor: "600000" }]);
    await ctx.cleanup();
  });

  it("when the driver changes tomorrow, today is still asked of today's driver", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0));
    await changeDriver(ctx, f, id, day(1));
    expect((await homeToday(f)).map((r) => r.id)).toEqual([id]);
    await ctx.cleanup();
  });
});

describe.concurrent("GAP-293: changing a daily lease that has an agreed last day", SLOW, () => {
  it("the next driver's daily lease keeps the last day, and has no card after it", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0), day(6));
    const driverId = await ctx.createDriver(f.businessId, { name: "Next Driver" });
    const res = await post(`/api/daily-lease/${id}/change-driver`, f.token, {
      driverId,
      effectiveFrom: day(2),
    });
    expect(res.status).toBe(201);
    const body: { id: string; effectiveTo: string | null } = await res.json();
    ctx.trackCreatedDailyLease(body.id);

    expect(body.effectiveTo).toBe(day(6));
    expect(await lastDayOf(body.id)).toBe(day(6));
    expect(await lastDayOf(id)).toBe(day(1));
    expect(await cardDays(id)).toEqual(daysBetween(day(-3), day(1)));
    expect(await cardDays(body.id)).toEqual(daysBetween(day(2), day(6)));
    expect(await reservedDays(body.id)).toEqual(daysBetween(day(2), day(6)));
    await ctx.cleanup();
  });

  it("on the last day itself the driver and the amount can change, and that day can be skipped", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0), day(0));
    expect((await changeAmount(f, id, day(-1))).status).toBe(201);
    expect((await liveCards(db, id)).map((c) => c.expectedMinor)).toEqual([
      5_000_00n,
      5_000_00n,
      6_000_00n,
      6_000_00n,
    ]);
    const next = await changeDriver(ctx, f, id, day(0));
    expect(await lastDayOf(next)).toBe(day(0));
    const skipped = await skip(f, next, day(0));
    expect(skipped.status).toBe(201);
    ctx.trackCreatedLeaseDayException(await idOf(skipped));
    expect(await cardDays(next)).toEqual([]);
    await ctx.cleanup();
  });

  it("a date after the last day is refused for all three, and so is any date once it has passed", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0), day(2));
    const driverId = await ctx.createDriver(f.businessId, { name: "Next Driver" });
    const changeTo = (effectiveFrom: BusinessDate) =>
      post(`/api/daily-lease/${id}/change-driver`, f.token, { driverId, effectiveFrom });
    for (const res of [await changeTo(day(3)), await changeAmount(f, id, day(3))]) {
      expect(res.status).toBe(400);
    }
    expect((await skip(f, id, day(3))).status).toBe(400);

    await db
      .update(dailyLease)
      .set({ effectiveTo: day(-1) })
      .where(eq(dailyLease.id, id));
    for (const res of [await changeTo(day(-1)), await changeAmount(f, id, day(-1))]) {
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: "This daily lease has already ended" });
    }
    expect(await lastDayOf(id)).toBe(day(-1));
    await ctx.cleanup();
  });
});

describe.concurrent("GAP-293: freed days go back to the daily lease that covers them", SLOW, () => {
  it("a cancelled trip gives back yesterday, today and later, up to the last day", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0), day(4));
    const tripId = await book(ctx, f, day(-1), day(2));
    expect(await reservedDays(id)).toEqual([day(-3), day(-2), day(3), day(4)]);
    expect((await post(`/api/trip/${tripId}/cancel`, f.token, {})).status).toBe(200);
    expect(await reservedDays(id)).toEqual(daysBetween(day(-3), day(4)));
    expect(await cardDays(id)).toEqual(daysBetween(day(-3), day(4)));
    await ctx.cleanup();
  });

  it("a hold that ran out gives its days back when the next trip is booked", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0), day(4));
    const holdId = await book(ctx, f, day(-1), day(1), true);
    await db
      .update(trip)
      .set({ holdExpiresOn: day(-1) })
      .where(eq(trip.id, holdId));
    await book(ctx, f, day(10), day(10));
    expect(await reservedDays(id)).toEqual(daysBetween(day(-3), day(4)));
    await ctx.cleanup();
  });

  it("each day goes to the daily lease of that day, one ended since included", async () => {
    const { ctx, f } = await setUp();
    const first = await startLease(db, ctx, f, day(-6), day(0));
    const tripId = await book(ctx, f, day(-4), day(1));
    const second = await changeDriver(ctx, f, first, day(-2));
    expect((await post(`/api/trip/${tripId}/cancel`, f.token, {})).status).toBe(200);
    expect(await reservedDays(first)).toEqual(daysBetween(day(-6), day(-3)));
    expect((await reservedDays(second)).slice(0, 5)).toEqual(daysBetween(day(-2), day(2)));
    await ctx.cleanup();
  });
});

/** Not side by side: they read what is logged. */
describe("GAP-293: days that cannot be given back in full are reported", SLOW, () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const cancelAndReadLog = async (f: Fleet, tripId: string) => {
    const log = vi.spyOn(console, "log");
    expect((await post(`/api/trip/${tripId}/cancel`, f.token, {})).status).toBe(200);
    return log.mock.calls
      .map(([line]) => String(line))
      .filter((line) => line.includes("daily_lease_restore_incomplete"))
      .map((line) => JSON.parse(line) as { businessId: string; vehicles: unknown });
  };

  it("an ended daily lease whose driver is archived: its days go back without cards, and the trip is cancelled", async () => {
    const { ctx, f } = await setUp();
    // No cards yet, so giving the days back would have to make them.
    const id = await leaseWithNoCards(ctx, f, day(-6), day(-1));
    const tripId = await book(ctx, f, day(-3), day(1));
    await db
      .update(driver)
      .set({ voidedAt: sql`now()`, voidedReason: "Left", voidedBy: f.userId })
      .where(eq(driver.id, f.driverId));
    expect(await cancelAndReadLog(f, tripId)).toMatchObject([
      {
        businessId: f.businessId,
        vehicles: [{ vehicleId: f.vehicleId, dates: daysBetween(day(-3), day(-1)) }],
      },
    ]);
    expect(await cardDays(id)).toEqual([]);
    expect(await reservedDays(id)).toEqual(daysBetween(day(-3), day(-1)));
    await ctx.cleanup();
  });

  it("a running one whose driver is archived: nothing from today on is reserved for him", async () => {
    const { ctx, f } = await setUp();
    const id = await leaseWithNoCards(ctx, f, day(-6));
    const tripId = await book(ctx, f, day(-2), day(1));
    await db
      .update(driver)
      .set({ voidedAt: sql`now()`, voidedReason: "Left", voidedBy: f.userId })
      .where(eq(driver.id, f.driverId));
    expect(await cancelAndReadLog(f, tripId)).toHaveLength(1);
    expect(await reservedDays(id)).toEqual([day(-2), day(-1)]);
    await ctx.cleanup();
  });

  it("days before the open month: each daily lease's own, the earlier one first", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, { periodStart: day(-2), periodEnd: day(20) });
    const first = await leaseWithNoCards(ctx, f, day(-10), day(-7));
    const second = await leaseWithNoCards(ctx, f, day(-6));
    const tripId = await book(ctx, f, day(-8), day(-5));
    const [logged] = await cancelAndReadLog(f, tripId);
    expect(logged?.vehicles).toEqual([
      { vehicleId: f.vehicleId, dates: [day(-8), day(-7)] },
      { vehicleId: f.vehicleId, dates: daysBetween(day(-6), day(-3)) },
    ]);
    expect(await reservedDays(first)).toEqual([day(-8), day(-7)]);
    expect(await cardDays(second)).toEqual(daysBetween(day(-2), day(20)));
    await ctx.cleanup();
  });
});

describe.concurrent("who may do any of this", SLOW, () => {
  it("another business gets 404 and a linked driver 403, with nothing changed or shown", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0), day(6));
    const otherBusinessId = await ctx.createBusiness();
    const other = await mintUser(db, ctx, otherBusinessId, "owner");
    // Another driver of this business, linked: nothing here is his to read.
    const linkedId = await ctx.createDriver(f.businessId, { name: "Linked" });
    const linked = await mintLinkedDriver(db, ctx, linkedId);
    const otherDriverId = await ctx.createDriver(otherBusinessId);

    for (const [sub, status] of [
      [other.asgardeoSub, 404],
      [linked.asgardeoSub, 403],
    ] as const) {
      const token = await signAccessToken(sub);
      const driverId = status === 404 ? otherDriverId : linkedId;
      const answers = await Promise.all([
        moveToRental(f, day(1), token),
        changeAmount(f, id, day(1), token),
        post(`/api/daily-lease/${id}/change-driver`, token, { driverId, effectiveFrom: day(1) }),
        post(`/api/daily-lease/${id}/exception`, token, { exceptionDate: day(1) }),
      ]);
      expect(answers.map((r) => r.status)).toEqual([status, status, status, status]);
      const list = await get("/api/daily-lease", token);
      if (status === 404) expect(await list.json()).toEqual([]);
      else expect(list.status).toBe(403);
    }
    expect(await lastDayOf(id)).toBe(day(6));
    expect(await cardDays(id)).toEqual(daysBetween(day(-3), day(6)));
    await ctx.cleanup();
  });
});
