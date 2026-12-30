import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { dayRecord, driver } from "../../src/db/schema.js";
import { get, post } from "../support/client.js";
import {
  AROUND_TODAY,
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
  unconfirmedAtClose,
  type Fleet,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-276 made cards for days already gone, so whatever changed about those
 * days since has to be right on them: the amount, the driver, a skip undone, a
 * trip cancelled, a rental that had the vehicle.
 */
const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});

const changeAmount = (f: Fleet, dailyLeaseId: string, to: string, from: string) =>
  post(`/api/daily-lease/${dailyLeaseId}/rate`, f.token, {
    dailyLeaseAmountMinor: to,
    effectiveFrom: from,
  });
const confirmAll = (f: Fleet, dailyLeaseId: string, dates: string[]) =>
  post(`/api/day-record/${dailyLeaseId}/confirm-week`, f.token, { dates });
async function trackCards(ctx: TestContext, dailyLeaseId: string) {
  for (const card of await liveCards(db, dailyLeaseId)) ctx.trackCreatedDayRecord(card.id);
}
const amounts = async (dailyLeaseId: string) =>
  (await liveCards(db, dailyLeaseId)).map((c) => [c.businessDate, c.expectedMinor]);

async function bookTrip(ctx: TestContext, f: Fleet, startDate: string, endDate: string) {
  const res = await post("/api/trip", f.token, {
    vehicleId: f.vehicleId,
    startDate,
    endDate,
    agreedAmountMinor: "0",
    driverFeeMinor: "0",
  });
  expect(res.status).toBe(201);
  const tripId = await idOf(res);
  ctx.trackCreatedTrip(tripId);
  return tripId;
}

async function skipThenUndo(ctx: TestContext, f: Fleet, dailyLeaseId: string, date: string) {
  const skipped = await post(`/api/daily-lease/${dailyLeaseId}/exception`, f.token, {
    exceptionDate: date,
  });
  expect(skipped.status).toBe(201);
  const id = await idOf(skipped);
  ctx.trackCreatedLeaseDayException(id);
  const undo = () =>
    post(`/api/daily-lease/${dailyLeaseId}/exception/${id}/void`, f.token, { reason: "It ran" });
  return { undo };
}

describe("a card carries the daily lease amount in force on its own day", SLOW, () => {
  it("a driver change dated before the last amount change keeps each day at its own amount", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const before = await startLease(db, ctx, f, day(-10), day(0));
    expect((await changeAmount(f, before, "600000", day(-1))).status).toBe(201);
    const after = await changeDriver(ctx, f, before, day(-6));

    const earlier = daysBetween(day(-6), day(-2));
    expect(await amounts(after)).toEqual([
      ...earlier.map((date) => [date, 5_000_00n]),
      [day(-1), 6_000_00n],
      [day(0), 6_000_00n],
    ]);

    await trackCards(ctx, after);
    expect((await confirmAll(f, after, [...earlier, day(-1)])).status).toBe(200);
    // One day by itself resolves its amount another way, and must agree.
    expect((await confirmPaid(f, after, day(0))).status).toBe(201);
    const each = [...earlier.map(() => 5_000_00n), 6_000_00n, 6_000_00n];
    expect(await moneyOf(db, f.businessId)).toEqual({ owed: each, paid: each });
    await ctx.cleanup();
  });

  it("an amount change dated in the past re-prices the days from then on, a day out on a trip included", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const dailyLeaseId = await startLease(db, ctx, f, day(-5), day(0));
    const tripId = await bookTrip(ctx, f, day(-2), day(-2));
    expect((await changeAmount(f, dailyLeaseId, "600000", day(-3))).status).toBe(201);
    expect((await post(`/api/trip/${tripId}/cancel`, f.token, {})).status).toBe(200);

    expect(await amounts(dailyLeaseId)).toEqual([
      [day(-5), 5_000_00n],
      [day(-4), 5_000_00n],
      ...daysBetween(day(-3), day(0)).map((date) => [date, 6_000_00n]),
    ]);
    await ctx.cleanup();
  });
});

describe("GAP-281 — a skip that is undone gives the day back", SLOW, () => {
  it("the day is waiting again, is recorded once, and the first card stays voided beside it", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const dailyLeaseId = await startLease(db, ctx, f, day(-3), day(0));
    const { undo } = await skipThenUndo(ctx, f, dailyLeaseId, day(-2));
    expect((await earlierDays(f)).map((r) => r.businessDate)).toEqual([day(-3), day(-1)]);
    expect((await undo()).status).toBe(200);

    expect((await earlierDays(f)).map((r) => r.businessDate)).toEqual([day(-3), day(-2), day(-1)]);
    await trackCards(ctx, dailyLeaseId);
    expect((await confirmPaid(f, dailyLeaseId, day(-2))).status).toBe(201);
    expect((await confirmPaid(f, dailyLeaseId, day(-2))).status).toBe(200);
    expect(await moneyOf(db, f.businessId)).toEqual({ owed: [5_000_00n], paid: [5_000_00n] });

    const all = await db
      .select({ date: dayRecord.businessDate, voidedAt: dayRecord.voidedAt })
      .from(dayRecord)
      .where(eq(dayRecord.dailyLeaseId, dailyLeaseId));
    const ofTheDay = all.filter((c) => c.date === day(-2)).map((c) => c.voidedAt !== null);
    expect(ofTheDay.sort()).toEqual([false, true]);
    await ctx.cleanup();
  });

  it("a tap straight after the undo needs no visit to Home first; skipped a second time, the day is refused", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const dailyLeaseId = await startLease(db, ctx, f, day(-3), day(0));
    for (const date of [day(-2), day(-1)]) {
      const { undo } = await skipThenUndo(ctx, f, dailyLeaseId, date);
      expect((await undo()).status).toBe(200);
    }
    const first = await confirmPaid(f, dailyLeaseId, day(-2));
    expect(first.status).toBe(201);
    ctx.trackCreatedDayRecord(await idOf(first));

    // Its first card's skip was undone; the skip now standing was not.
    await earlierDays(f);
    await skipThenUndo(ctx, f, dailyLeaseId, day(-1));
    const listed = (await earlierDays(f)).map((r) => r.businessDate);
    expect(listed).toEqual([day(-3)]);
    expect((await confirmAll(f, dailyLeaseId, [day(-1)])).status).toBe(200);
    expect(await moneyOf(db, f.businessId)).toEqual({ owed: [5_000_00n], paid: [5_000_00n] });
    await ctx.cleanup();
  });

  it("a card voided for any other reason gets no other, even on a day whose skip was undone", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const dailyLeaseId = await leaseWithNoCards(ctx, f, day(-1), day(-1));
    const { undo } = await skipThenUndo(ctx, f, dailyLeaseId, day(-1));
    expect((await undo()).status).toBe(200);
    // After the undo, so the skip did not void it.
    const args = [f.businessId, f.periodId, dailyLeaseId, f.vehicleId, f.driverId] as const;
    await ctx.createDayRecord(...args, day(-1), { voided: true });

    expect(await earlierDays(f)).toEqual([]);
    const res = await confirmPaid(f, dailyLeaseId, day(-1));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "DAY_RECORD_VOIDED" });
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);
    await ctx.cleanup();
  });
});

describe("a day is asked for under one daily lease only", SLOW, () => {
  it("a trip cancelled after the driver changed gives its days to whoever has the vehicle now", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const before = await startLease(db, ctx, f, day(-6), day(0));
    const tripId = await bookTrip(ctx, f, day(-4), day(-2));
    const after = await changeDriver(ctx, f, before, day(-3));
    expect((await post(`/api/trip/${tripId}/cancel`, f.token, {})).status).toBe(200);

    const listed = await earlierDays(f);
    const datesOf = (id: string) =>
      listed.filter((r) => r.dailyLeaseId === id).map((r) => r.businessDate);
    expect(datesOf(before)).toEqual(daysBetween(day(-6), day(-4)));
    expect(datesOf(after)).toEqual(daysBetween(day(-3), day(-1)));

    for (const id of [before, after]) {
      await trackCards(ctx, id);
      expect((await confirmAll(f, id, datesOf(id))).status).toBe(200);
    }
    expect((await moneyOf(db, f.businessId)).paid).toHaveLength(6);
    await ctx.cleanup();
  });

  it("a card left open past its lease's end is not offered, does not block the next lease's, and is not called a booking", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const before = await leaseWithNoCards(ctx, f, day(-4), day(-3));
    const args = [f.businessId, f.periodId, before, f.vehicleId, f.driverId] as const;
    await ctx.createDayRecord(...args, day(-1));
    const after = await leaseWithNoCards(ctx, f, day(-2));

    const listed = (await earlierDays(f)).map((r) => [r.dailyLeaseId, r.businessDate]);
    expect(listed.sort()).toEqual(
      [
        [before, day(-4)],
        [before, day(-3)],
        [after, day(-2)],
        [after, day(-1)],
      ].sort(),
    );
    // Four waiting and today: the leftover is not counted a second time.
    expect(await unconfirmedAtClose(f)).toBe(5);

    const res = await confirmAll(f, before, [day(-1)]);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "DAY_RECORD_VOIDED" });
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);
    await ctx.cleanup();
  });

  it("a day recorded before the driver changed is not recorded again for the next one, nor offered", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const before = await startLease(db, ctx, f, day(-1), day(0));
    const first = await confirmPaid(f, before, day(0));
    expect(first.status).toBe(201);
    ctx.trackCreatedDayRecord(await idOf(first));
    const after = await changeDriver(ctx, f, before, day(0));

    const second = await confirmPaid(f, after, day(0));
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ code: "DAY_ALREADY_RECORDED" });
    expect(await moneyOf(db, f.businessId)).toEqual({ owed: [5_000_00n], paid: [5_000_00n] });

    const home = await get("/api/daily-lease", f.token);
    expect(home.status).toBe(200);
    expect(await home.json()).toEqual([]);
    await ctx.cleanup();
  });
});

describe("a rental's days are the rental's", SLOW, () => {
  it.each(["closed", "active"] as const)(
    "a daily lease dated over a %s rental's last days gets no card or money for them",
    async (status) => {
      const ctx = new TestContext(db);
      const f = await fleet(db, ctx, AROUND_TODAY);
      const customerId = await ctx.createCustomer(f.businessId);
      // Never reserved: the job reserves a rental's days from the night it runs.
      await ctx.createLease(f.businessId, f.vehicleId, customerId, {
        startDate: day(-12),
        endDate: day(-2),
        status,
      });
      const dailyLeaseId = await startLease(db, ctx, f, day(-8), day(0));

      expect((await liveCards(db, dailyLeaseId)).map((c) => c.businessDate)).toEqual([
        day(-1),
        day(0),
      ]);
      expect(await unconfirmedAtClose(f)).toBe(2);
      const res = await confirmPaid(f, dailyLeaseId, day(-2));
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: "DAY_HELD_BY_BOOKING" });
      expect(await moneyOf(db, f.businessId)).toEqual(nothing);
      await ctx.cleanup();
    },
  );

  it("a card made before the rental was entered is no longer offered or counted", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    await startLease(db, ctx, f, day(-3), day(0));
    const customerId = await ctx.createCustomer(f.businessId);
    await ctx.createLease(f.businessId, f.vehicleId, customerId, {
      startDate: day(-2),
      endDate: day(-1),
      status: "closed",
    });
    expect((await earlierDays(f)).map((r) => r.businessDate)).toEqual([day(-3)]);
    expect(await unconfirmedAtClose(f)).toBe(2);
    await ctx.cleanup();
  });
});

it(
  "409 DAY_HELD_BY_BOOKING on a card paused for a trip: nothing is recorded, so it does not answer 200",
  async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const dailyLeaseId = await startLease(db, ctx, f, day(-1), day(0));
    await bookTrip(ctx, f, day(0), day(0));
    const res = await confirmPaid(f, dailyLeaseId, day(0));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "DAY_HELD_BY_BOOKING" });
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);
    await ctx.cleanup();
  },
  SLOW.timeout,
);

it(
  "the close counts an archived driver's unrecorded days, up to the day the driver was archived",
  async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const dailyLeaseId = await leaseWithNoCards(ctx, f, day(-6));
    await db
      .update(driver)
      .set({
        voidedAt: sql`${day(-3)}::date + time '12:00'`,
        voidedReason: "Left",
        voidedBy: f.userId,
      })
      .where(eq(driver.id, f.driverId));
    expect(await unconfirmedAtClose(f)).toBe(4);
    expect(await liveCards(db, dailyLeaseId)).toEqual([]);
    await ctx.cleanup();
  },
  SLOW.timeout,
);
