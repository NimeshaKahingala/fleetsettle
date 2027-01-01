import { addDays, asBusinessDate } from "@fleetsettle/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writer } from "../../src/db/client.js";
import { dailyLease, dayRecord, driver } from "../../src/db/schema.js";
import { listDayRecordsForLeaseOnDates } from "../../src/queries/day-record.js";
import { listLostDays } from "../../src/queries/reports.js";
import { get, post } from "../support/client.js";
import {
  AROUND_TODAY,
  changeDriver,
  closeMonth,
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
 *
 * The tests run side by side, because a request takes seconds in CI. Each has
 * a business of its own, and none runs the job, which would make cards in the
 * others'.
 */
const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});

/** A month that ended four days ago, for a test to close with days unrecorded. */
const CLOSED_LATE = { periodStart: day(-15), periodEnd: day(-4) };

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

describe.concurrent("a card carries the daily lease amount in force on its own day", SLOW, () => {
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

// By itself, because the clock is set for the whole file while it runs. A set
// day, because the days after the closed month have to be in one month: with
// the real one they were not on the 2nd and 3rd of any month.
describe("an amount change dated in a month since closed", SLOW, () => {
  const day = (offset: number) => addDays(asBusinessDate("2027-01-04"), offset);
  beforeEach(() => {
    // Only the date is set: the database driver still needs its timers.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-04T09:00:00+05:30") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("Confirm all and one day by itself record the same amount", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, { periodStart: day(-15), periodEnd: day(-4) });
    const dailyLeaseId = await startLease(db, ctx, f, day(-7), day(0));
    const tripId = await bookTrip(ctx, f, day(-6), day(-5));
    await closeMonth(ctx, f);
    expect((await changeAmount(f, dailyLeaseId, "600000", day(-6))).status).toBe(201);
    expect((await post(`/api/trip/${tripId}/cancel`, f.token, {})).status).toBe(200);

    expect((await earlierDays(f)).map((r) => [r.businessDate, r.expectedMinor])).toEqual([
      [day(-7), "500000"],
      ...daysBetween(day(-6), day(-1)).map((date) => [date, "600000"]),
    ]);
    await trackCards(ctx, dailyLeaseId);
    expect((await confirmAll(f, dailyLeaseId, [day(-6)])).status).toBe(200);
    expect((await confirmPaid(f, dailyLeaseId, day(-5))).status).toBe(201);
    const each = [6_000_00n, 6_000_00n];
    expect(await moneyOf(db, f.businessId)).toEqual({ owed: each, paid: each });
    await ctx.cleanup();
  });
});

describe.concurrent("GAP-281 — a skip that is undone gives the day back", SLOW, () => {
  it("the day is waiting again, is recorded once, and the first card stays voided beside it", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const dailyLeaseId = await startLease(db, ctx, f, day(-3), day(0));
    const { undo } = await skipThenUndo(ctx, f, dailyLeaseId, day(-2));
    expect((await earlierDays(f)).map((r) => r.businessDate)).toEqual([day(-3), day(-1)]);
    expect((await undo()).status).toBe(200);

    expect((await earlierDays(f)).map((r) => r.businessDate)).toEqual([day(-3), day(-2), day(-1)]);
    const live = (await liveCards(db, dailyLeaseId)).find((c) => c.businessDate === day(-2));
    // The voided card would hide the live one, and "Confirm all" would leave
    // the day out while answering that all is well.
    const read = await listDayRecordsForLeaseOnDates(db, dailyLeaseId, [day(-2)]);
    expect(read.map((c) => c.id)).toEqual([live?.id]);
    await trackCards(ctx, dailyLeaseId);
    expect((await confirmAll(f, dailyLeaseId, [day(-2)])).status).toBe(200);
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

  it("a card voided for any other reason, before the skip or after it, gets no other; a live card beside one is the day's", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const dailyLeaseId = await leaseWithNoCards(ctx, f, day(-3), day(-1));
    const args = [f.businessId, f.periodId, dailyLeaseId, f.vehicleId, f.driverId] as const;
    const voidedBefore = await ctx.createDayRecord(...args, day(-2), { voided: true });
    await db
      .update(dayRecord)
      .set({ voidedAt: sql`now() - interval '1 hour'` })
      .where(eq(dayRecord.id, voidedBefore));
    for (const date of [day(-2), day(-1)]) {
      const { undo } = await skipThenUndo(ctx, f, dailyLeaseId, date);
      expect((await undo()).status).toBe(200);
    }
    // After the undo, so the skip did not void it.
    await ctx.createDayRecord(...args, day(-1), { voided: true });
    await ctx.createDayRecord(...args, day(-3), { voided: true });
    const live = await ctx.createDayRecord(...args, day(-3));

    expect((await earlierDays(f)).map((r) => r.id)).toEqual([live]);
    for (const date of [day(-2), day(-1)]) {
      const res = await confirmPaid(f, dailyLeaseId, date);
      expect(res.status, date).toBe(409);
      expect(await res.json()).toMatchObject({ code: "DAY_RECORD_VOIDED" });
    }
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);

    ctx.trackCreatedDayRecord(live);
    const res = await confirmPaid(f, dailyLeaseId, day(-3));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: live });
    await ctx.cleanup();
  });
});

describe.concurrent("a day is asked for under one daily lease only", SLOW, () => {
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

  it("a day the vehicle ran before the driver changed is not recorded again for the next one, nor offered", async () => {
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

describe.concurrent("a day the driver before did not run (F-4.7)", SLOW, () => {
  it("is offered for the next driver and recorded once; the report then has one lost day and one that ran", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const before = await startLease(db, ctx, f, day(-2), day(0));
    for (const businessDate of [day(-1), day(0)]) {
      const res = await post("/api/day-record/confirm", f.token, {
        dailyLeaseId: before,
        businessDate,
        action: "did_not_run",
        lostReason: "breakdown",
      });
      expect(res.status).toBe(201);
      ctx.trackCreatedDayRecord(await idOf(res));
    }
    const after = await changeDriver(ctx, f, before, day(-1));

    expect((await earlierDays(f)).map((r) => [r.dailyLeaseId, r.businessDate])).toEqual([
      [before, day(-2)],
      [after, day(-1)],
    ]);
    const home = await get("/api/daily-lease", f.token);
    expect(await home.json()).toMatchObject([{ id: after }]);
    // The day before, unrecorded, and the next driver's two.
    expect(await unconfirmedAtClose(f)).toBe(3);

    await trackCards(ctx, after);
    expect((await confirmAll(f, after, [day(-1)])).status).toBe(200);
    expect((await confirmPaid(f, after, day(0))).status).toBe(201);
    const each = [5_000_00n, 5_000_00n];
    expect(await moneyOf(db, f.businessId)).toEqual({ owed: each, paid: each });

    // One vehicle, two days: counted as lost for one driver and as ran for the other.
    const report = await listLostDays(db, f.businessId, day(-1), day(0));
    const total = (key: "lost" | "ran") => report.reduce((sum, row) => sum + row[key], 0);
    expect([total("lost"), total("ran")]).toEqual([2, 2]);
    await ctx.cleanup();
  });
});

describe.concurrent(
  "a change dated inside a closed month that still has unrecorded days",
  SLOW,
  () => {
    it("409 PERIOD_CLOSED for a driver change, an end and an arrangement change, with nothing changed; from the open month it goes through", async () => {
      const ctx = new TestContext(db);
      const f = await fleet(db, ctx, CLOSED_LATE);
      const dailyLeaseId = await startLease(db, ctx, f, day(-7), day(0));
      await closeMonth(ctx, f);
      const cards = await liveCards(db, dailyLeaseId);
      const driverId = await ctx.createDriver(f.businessId, { name: "Next Driver" });

      for (const [path, body] of [
        [`daily-lease/${dailyLeaseId}/change-driver`, { driverId, effectiveFrom: day(-6) }],
        [`daily-lease/${dailyLeaseId}/end`, { effectiveTo: day(-6) }],
        [`vehicle/${f.vehicleId}/arrangement`, { arrangement: "C", effectiveFrom: day(-6) }],
      ] as const) {
        const res = await post(`/api/${path}`, f.token, body);
        expect(res.status, path).toBe(409);
        expect(await res.json(), path).toMatchObject({ code: "PERIOD_CLOSED" });
        expect(await liveCards(db, dailyLeaseId), path).toEqual(cards);
      }
      const [lease] = await db
        .select({ effectiveTo: dailyLease.effectiveTo })
        .from(dailyLease)
        .where(eq(dailyLease.id, dailyLeaseId));
      expect(lease).toEqual({ effectiveTo: null });

      await changeDriver(ctx, f, dailyLeaseId, day(-3));
      await ctx.cleanup();
    });
  },
);

describe.concurrent("a rental's days are the rental's", SLOW, () => {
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

it.concurrent(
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

it.concurrent(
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
