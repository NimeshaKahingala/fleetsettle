import { and, asc, eq, isNull } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import type { BusinessDate } from "@fleetsettle/shared";
import { writer, type Writer } from "../../src/db/client.js";
import { leaseDayException, vehicleDayAllocation } from "../../src/db/schema.js";
import { fillDayCardsForBusiness } from "../../src/domain/day-card-generation.js";
import { createLeaseDayException, voidLeaseDayException } from "../../src/domain/dailyLease.js";
import { get, post } from "../support/client.js";
import {
  AROUND_TODAY,
  changeDriver,
  day,
  daysBetween,
  earlierDays,
  fleet,
  idOf,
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
 * GAP-312: a skipped day follows the vehicle to the next driver. A driver
 * change starts a new daily lease, and the skip was left on the old one, so
 * the day came back as one waiting to be recorded.
 *
 * **Not covered:** two people really waiting for each other's lock. The two
 * tests at the end put the other person's write in the gap instead.
 */
const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});

/** The open month reaches past today, so days to come have cards too. */
const MONTH = { periodStart: day(-15), periodEnd: day(20) };

const setUp = async (month = MONTH) => {
  const ctx = new TestContext(db);
  const f = await fleet(db, ctx, month);
  ctx.trackCreatedVehicle(f.vehicleId);
  return { ctx, f };
};
async function skip(f: Fleet, id: string, exceptionDate: BusinessDate, reason?: string) {
  const res = await post(`/api/daily-lease/${id}/exception`, f.token, {
    exceptionDate,
    ...(reason !== undefined ? { reason } : {}),
  });
  if (res.status !== 201) throw new Error(`the skip was refused: ${await res.text()}`);
  return idOf(res);
}
const undo = (f: Fleet, id: string, exceptionId: string) =>
  post(`/api/daily-lease/${id}/exception/${exceptionId}/void`, f.token, { reason: "It ran" });

/** What the nightly job does for each daily lease, for this business alone. */
const makeCards = (f: Fleet) =>
  fillDayCardsForBusiness(db, f.businessId, { id: f.periodId, ...MONTH }, day(0));

/** What the vehicle's screen lists under "Skipped daily-lease days", oldest first. */
async function skippedDays(f: Fleet, id: string) {
  const res = await get(`/api/daily-lease/${id}/exception`, f.token);
  expect(res.status).toBe(200);
  const rows: { id: string; exceptionDate: string; reason: string | null }[] = await res.json();
  return rows.reverse();
}
const recordsOf = (id: string) =>
  db
    .select()
    .from(leaseDayException)
    .where(eq(leaseDayException.dailyLeaseId, id))
    .orderBy(asc(leaseDayException.exceptionDate));
const cardDays = async (id: string) => (await liveCards(db, id)).map((c) => c.businessDate);
async function reservedDays(id: string) {
  const rows = await db
    .select({ date: vehicleDayAllocation.businessDate })
    .from(vehicleDayAllocation)
    .where(and(eq(vehicleDayAllocation.sourceId, id), isNull(vehicleDayAllocation.voidedAt)));
  return rows.map((r) => r.date);
}
const without = (days: BusinessDate[], ...gone: BusinessDate[]) =>
  days.filter((d) => !gone.includes(d));

describe.concurrent("GAP-312: skipped days follow the vehicle to the next driver", SLOW, () => {
  it("a day to come: no card, no reservation, and the old lease keeps its own record", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-5), day(0));
    await skip(f, id, day(3), "Temple festival");
    const before = await recordsOf(id);

    const next = await changeDriver(ctx, f, id, day(1));

    expect(await recordsOf(id)).toEqual(before);
    expect(await recordsOf(next)).toMatchObject([
      {
        exceptionDate: day(3),
        reason: "Temple festival",
        businessId: f.businessId,
        createdBy: f.userId,
        voidedAt: null,
      },
    ]);
    expect(await cardDays(next)).toEqual(without(daysBetween(day(1), day(20)), day(3)));
    expect(await reservedDays(next)).not.toContain(day(3));

    // Nor is one made later.
    await makeCards(f);
    expect(await cardDays(next)).not.toContain(day(3));
    await ctx.cleanup();
  });

  it("a day gone by: Home, Earlier days, Confirm all and the month's checklist all leave it out", async () => {
    const { ctx, f } = await setUp(AROUND_TODAY);
    const id = await startLease(db, ctx, f, day(-5), day(0));
    await skip(f, id, day(-2), "Off sick");
    const next = await changeDriver(ctx, f, id, day(-4));

    // Opening Home makes any card that is missing, and must not make this one.
    const waiting = await earlierDays(f);
    const expected = [day(-5), day(-4), day(-3), day(-1)];
    expect(waiting.map((r) => r.businessDate).sort()).toEqual(expected);
    // The checklist counts today as well.
    expect(await unconfirmedAtClose(f)).toBe(expected.length + 1);

    // "Confirm all" sends the days it lists, one daily lease at a time.
    for (const lease of [id, next]) {
      const res = await post(`/api/day-record/${lease}/confirm-week`, f.token, {
        dates: waiting.filter((r) => r.dailyLeaseId === lease).map((r) => r.businessDate),
      });
      expect(res.status).toBe(200);
    }
    for (const lease of [id, next]) {
      for (const card of await liveCards(db, lease)) ctx.trackCreatedDayRecord(card.id);
    }
    const paid = expected.map(() => 5_000_00n);
    expect(await moneyOf(db, f.businessId)).toEqual({ owed: paid, paid });

    // Nor can it be recorded by asking for the day itself.
    const asked = await post("/api/day-record/confirm", f.token, {
      dailyLeaseId: next,
      businessDate: day(-2),
      action: "paid_in_full",
    });
    expect(asked.status).toBe(400);
    expect((await moneyOf(db, f.businessId)).owed).toEqual(paid);
    await ctx.cleanup();
  });

  it("only from the change date on: the day before stays behind, the day itself goes, an undone skip does not", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-5), day(0));
    await skip(f, id, day(-3));
    await skip(f, id, day(-2));
    const undone = await skip(f, id, day(2));
    expect((await undo(f, id, undone)).status).toBe(200);

    const next = await changeDriver(ctx, f, id, day(-2));

    expect((await recordsOf(next)).map((r) => [r.exceptionDate, r.reason])).toEqual([
      [day(-2), null],
    ]);
    expect(await cardDays(next)).toEqual(daysBetween(day(-1), day(20)));
    expect(await cardDays(id)).toEqual([day(-5), day(-4)]);
    await ctx.cleanup();
  });

  it("two changes in a row, on a lease with an agreed last day", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-5), day(0), day(9));
    await skip(f, id, day(2), "Service");
    await skip(f, id, day(6), "Poya");
    const second = await changeDriver(ctx, f, id, day(1));
    const third = await changeDriver(ctx, f, second, day(4));

    expect((await skippedDays(f, second)).map((r) => r.exceptionDate)).toEqual([day(2), day(6)]);
    expect(await skippedDays(f, third)).toMatchObject([{ exceptionDate: day(6), reason: "Poya" }]);
    expect(await cardDays(second)).toEqual([day(1), day(3)]);
    expect(await cardDays(third)).toEqual(without(daysBetween(day(4), day(9)), day(6)));
    await ctx.cleanup();
  });

  it("a skip past a last day brought forward since is not carried: it skips nothing", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-5), day(0));
    await skip(f, id, day(8));
    const ended = await post(`/api/daily-lease/${id}/end`, f.token, { effectiveTo: day(5) });
    expect(ended.status).toBe(200);
    const next = await changeDriver(ctx, f, id, day(1));
    expect(await recordsOf(next)).toEqual([]);
    await ctx.cleanup();
  });

  it("a carried skip is undone like any other, and the day is asked about again", async () => {
    const { ctx, f } = await setUp(AROUND_TODAY);
    const id = await startLease(db, ctx, f, day(-5), day(0));
    await skip(f, id, day(-2), "Off sick");
    const next = await changeDriver(ctx, f, id, day(-4));
    const [carried] = await skippedDays(f, next);
    if (!carried) throw new Error("the skip was not carried");

    expect((await undo(f, next, carried.id)).status).toBe(200);
    expect(await skippedDays(f, next)).toEqual([]);
    expect(await recordsOf(id)).toMatchObject([{ voidedAt: null }]);
    const waiting = (await earlierDays(f)).filter((r) => r.businessDate === day(-2));
    expect(waiting).toMatchObject([{ dailyLeaseId: next, expectedMinor: "500000" }]);
    expect(await unconfirmedAtClose(f)).toBe(6);

    // And can be skipped again.
    await skip(f, next, day(-2));
    expect((await earlierDays(f)).map((r) => r.businessDate)).not.toContain(day(-2));
    await ctx.cleanup();
  });

  it("undone from the lease still running, before the next driver starts: the day is his to run", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-5), day(0));
    const skipId = await skip(f, id, day(3));
    const other = await skip(f, id, day(5));
    const next = await changeDriver(ctx, f, id, day(1));

    // What the vehicle's screen shows until day 1 is this lease and its skips.
    expect((await undo(f, id, skipId)).status).toBe(200);
    expect((await skippedDays(f, next)).map((r) => r.exceptionDate)).toEqual([day(5)]);
    expect((await skippedDays(f, id)).map((r) => r.id)).toEqual([other]);
    await makeCards(f);
    expect(await cardDays(next)).toEqual(without(daysBetween(day(1), day(20)), day(5)));
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);
    await ctx.cleanup();
  });

  it("a new amount, and a trip booked over the day and cancelled, leave it skipped", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-5), day(0));
    await skip(f, id, day(3));
    const next = await changeDriver(ctx, f, id, day(-1));
    const rate = await post(`/api/daily-lease/${next}/rate`, f.token, {
      dailyLeaseAmountMinor: "600000",
      effectiveFrom: day(2),
    });
    expect(rate.status).toBe(201);

    const booked = await post("/api/trip", f.token, {
      vehicleId: f.vehicleId,
      startDate: day(2),
      endDate: day(4),
      agreedAmountMinor: "0",
      driverFeeMinor: "0",
    });
    expect(booked.status).toBe(201);
    const tripId = await idOf(booked);
    ctx.trackCreatedTrip(tripId);
    const cancelled = await post(`/api/trip/${tripId}/cancel`, f.token, { reason: "Called off" });
    expect(cancelled.status).toBe(200);

    expect(await cardDays(next)).toEqual(without(daysBetween(day(-1), day(20)), day(3)));
    expect((await reservedDays(next)).includes(day(3))).toBe(false);
    await ctx.cleanup();
  });

  it("undoing one vehicle's skip leaves the same day skipped on another", async () => {
    const { ctx, f } = await setUp();
    const vehicleId = await ctx.createVehicle(f.businessId, { registration: "OTHER-1" });
    await ctx.setVehicleArrangement(vehicleId, "B", { effectiveFrom: "2025-01-01" });
    const id = await startLease(db, ctx, f, day(-5), day(0));
    const otherLease = await startLease(db, ctx, { ...f, vehicleId }, day(-4), day(0));
    const skipId = await skip(f, id, day(3));
    await skip(f, otherLease, day(3));
    expect((await undo(f, id, skipId)).status).toBe(200);
    expect(await skippedDays(f, otherLease)).toHaveLength(1);
    await ctx.cleanup();
  });
});

describe.concurrent("GAP-312: a driver change finishing just before", SLOW, () => {
  /** `db`, with `first` finished by somebody else just before the next write begins. */
  const after = (first: () => Promise<unknown>): Writer =>
    Object.assign(Object.create(db) as Writer, {
      transaction: async (...args: Parameters<Writer["transaction"]>) => {
        await first();
        return db.transaction(...args);
      },
    });

  it("a skip is refused, not saved on the lease that no longer has the day", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-5), day(0));
    const skipping = createLeaseDayException(
      after(() => changeDriver(ctx, f, id, day(1))),
      {
        businessId: f.businessId,
        dailyLeaseId: id,
        exceptionDate: day(3),
        userId: f.userId,
      },
    );
    await expect(skipping).rejects.toMatchObject({ status: 400, code: "VALIDATION_ERROR" });
    expect(await recordsOf(id)).toEqual([]);
    await ctx.cleanup();
  });

  it("an undo reaches the skip that was just carried", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-5), day(0));
    const exceptionId = await skip(f, id, day(3));
    let next = "";
    await voidLeaseDayException(
      after(async () => {
        next = await changeDriver(ctx, f, id, day(1));
      }),
      {
        businessId: f.businessId,
        dailyLeaseId: id,
        exceptionId,
        reason: "It ran",
        userId: f.userId,
      },
    );
    expect(await skippedDays(f, id)).toEqual([]);
    expect(await skippedDays(f, next)).toEqual([]);
    await ctx.cleanup();
  });
});
