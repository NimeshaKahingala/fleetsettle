import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import type { BusinessDate, Minor } from "@fleetsettle/shared";
import type { VehicleCalendarDay } from "@fleetsettle/shared/schemas";
import { writer } from "../../src/db/client.js";
import { dailyLease } from "../../src/db/schema.js";
import { startDailyLease } from "../../src/domain/dailyLease.js";
import { mintLinkedDriver, signAccessToken } from "../support/auth.js";
import { get, post } from "../support/client.js";
import {
  changeDriver,
  confirmPaid,
  day,
  fleet,
  idOf,
  liveCards,
  moneyOf,
  SLOW,
  startLease,
  type Fleet,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-314: a driver change dated back over a recorded day leaves the day with
 * the first driver (F-4.7), on a daily lease that now ends before it. Whoever
 * asks about that day has to ask the record first, and the leases' dates after.
 */
const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});

const MONTH = { periodStart: day(-15), periodEnd: day(20) };

const setUp = async () => {
  const ctx = new TestContext(db);
  const f = await fleet(db, ctx, MONTH);
  ctx.trackCreatedVehicle(f.vehicleId);
  return { ctx, f };
};
type Ctx = TestContext;

async function record(ctx: Ctx, f: Fleet, dailyLeaseId: string, date: BusinessDate, ran = true) {
  const res = ran
    ? await confirmPaid(f, dailyLeaseId, date)
    : await didNotRun(f, dailyLeaseId, date);
  if (res.status !== 201) throw new Error(`the day was refused: ${await res.text()}`);
  const id = await idOf(res);
  ctx.trackCreatedDayRecord(id);
  return id;
}
const didNotRun = (f: Fleet, dailyLeaseId: string, businessDate: BusinessDate) =>
  post("/api/day-record/confirm", f.token, {
    dailyLeaseId,
    businessDate,
    action: "did_not_run",
    lostReason: "driver_ill",
  });

/** The first driver has the vehicle from day -5, day -2 is recorded for him, and the next one takes over from day -4. */
async function changedBackOver(ran = true) {
  const { ctx, f } = await setUp();
  const first = await startLease(db, ctx, f, day(-5), day(0));
  const recordId = await record(ctx, f, first, day(-2), ran);
  const next = await changeDriver(ctx, f, first, day(-4));
  return { ctx, f, first, next, recordId, nextDriverId: await driverOf(next) };
}
async function driverOf(dailyLeaseId: string) {
  const [row] = await db
    .select({ driverId: dailyLease.driverId })
    .from(dailyLease)
    .where(eq(dailyLease.id, dailyLeaseId));
  if (!row) throw new Error("no such daily lease");
  return row.driverId;
}

const calendarPath = (vehicleId: string) =>
  `/api/vehicle/${vehicleId}/calendar?from=${day(-10)}&to=${day(10)}`;
async function calendar(f: Fleet) {
  const res = await get(calendarPath(f.vehicleId), f.token);
  expect(res.status).toBe(200);
  const days: VehicleCalendarDay[] = await res.json();
  const dates = days.map((d) => d.businessDate);
  // One state a day, in order (F-1.5).
  expect(dates).toEqual([...new Set(dates)].sort());
  return new Map(days.map((d) => [d.businessDate, d]));
}

const suggestionPath = (vehicleId: string, date: BusinessDate) =>
  `/api/expense/borne-by-default?vehicleId=${vehicleId}&category=fuel&spentOn=${date}`;
async function suggestedDriver(f: Fleet, date: BusinessDate) {
  const res = await get(suggestionPath(f.vehicleId, date), f.token);
  expect(res.status).toBe(200);
  const body: { borneBy: string; borneByDriverId: string | null } = await res.json();
  expect(body.borneBy).toBe("driver");
  return body.borneByDriverId;
}

describe.concurrent("GAP-314(a): who pays a cost on the recorded day", SLOW, () => {
  it("the driver it was recorded for, in the suggestion and in the cost saved without a choice", async () => {
    const { ctx, f, nextDriverId } = await changedBackOver();
    expect(await suggestedDriver(f, day(-2))).toBe(f.driverId);
    expect(await suggestedDriver(f, day(-5))).toBe(f.driverId);
    expect(await suggestedDriver(f, day(-3))).toBe(nextDriverId);
    expect(await suggestedDriver(f, day(-1))).toBe(nextDriverId);

    const saved = await post("/api/expense", f.token, {
      vehicleId: f.vehicleId,
      category: "fuel",
      amountMinor: "250000",
      spentOn: day(-2),
    });
    expect(saved.status).toBe(201);
    const body: { id: string; borneByDriverId: string } = await saved.json();
    ctx.trackCreatedExpense(body.id);
    expect(body.borneByDriverId).toBe(f.driverId);
    await ctx.cleanup();
  });

  it("a day he paid short for is still his", async () => {
    const { ctx, f } = await setUp();
    const first = await startLease(db, ctx, f, day(-5), day(0));
    const short = await post("/api/day-record/confirm", f.token, {
      dailyLeaseId: first,
      businessDate: day(-2),
      action: "something_else",
      earnedMinor: "500000",
      receivedMinor: "200000",
    });
    expect(short.status).toBe(201);
    const body: { id: string; state: string } = await short.json();
    ctx.trackCreatedDayRecord(body.id);
    expect(body.state).toBe("ran_paid_short");
    await changeDriver(ctx, f, first, day(-4));
    expect(await suggestedDriver(f, day(-2))).toBe(f.driverId);
    await ctx.cleanup();
  });

  it("a day the first driver did not run is the next driver's, before and after he records it", async () => {
    const { ctx, f, next, nextDriverId } = await changedBackOver(false);
    expect(await suggestedDriver(f, day(-2))).toBe(nextDriverId);
    await record(ctx, f, next, day(-2));
    expect(await suggestedDriver(f, day(-2))).toBe(nextDriverId);
    await ctx.cleanup();
  });
});

describe.concurrent("GAP-314(b): the vehicle's calendar", SLOW, () => {
  it("shows the recorded day as it was recorded, under the first driver's daily lease", async () => {
    const { ctx, f, first, next } = await changedBackOver();
    const days = await calendar(f);
    expect(days.get(day(-2))).toEqual({
      businessDate: day(-2),
      arrangement: "B",
      sourceType: "daily_lease",
      sourceId: first,
      isHold: false,
      dayRecordState: "ran_paid_full",
    });
    expect(days.get(day(-3))).toMatchObject({ sourceId: next, dayRecordState: "open" });
    expect(days.get(day(-1))).toMatchObject({ sourceId: next, dayRecordState: "open" });
    await ctx.cleanup();
  });

  it("a day the first driver did not run waits for the next one, then shows what he did", async () => {
    const { ctx, f, next } = await changedBackOver(false);
    expect((await calendar(f)).get(day(-2))).toMatchObject({
      sourceId: next,
      dayRecordState: "open",
    });
    await record(ctx, f, next, day(-2));
    expect((await calendar(f)).get(day(-2))).toMatchObject({
      sourceId: next,
      dayRecordState: "ran_paid_full",
    });
    await ctx.cleanup();
  });

  it("a recorded day the next daily lease does not operate on is still shown, and is not free", async () => {
    const { ctx, f } = await setUp();
    // Every other day from day -5, and from day -4 once the driver changes.
    const { dailyLeaseId: first } = await startDailyLease(db, {
      businessId: f.businessId,
      vehicleId: f.vehicleId,
      driverId: f.driverId,
      patternType: "alternate",
      effectiveFrom: day(-5),
      dailyLeaseAmountMinor: 5_000_00n as Minor,
      today: day(0),
      userId: f.userId,
    });
    ctx.trackCreatedDailyLease(first);
    await record(ctx, f, first, day(-3));
    await record(ctx, f, first, day(-1), false);
    await changeDriver(ctx, f, first, day(-4));

    const days = await calendar(f);
    expect(days.get(day(-3))).toMatchObject({ sourceId: first, dayRecordState: "ran_paid_full" });
    expect(days.get(day(-1))).toMatchObject({ sourceId: first, dayRecordState: "did_not_run" });
    // Nobody operates on day 1, and nothing is recorded on it.
    expect(days.has(day(1))).toBe(false);
    await ctx.cleanup();
  });

  it("a hold placed over the day does not hide what was recorded", async () => {
    const { ctx, f, first } = await changedBackOver();
    const held = await post("/api/trip", f.token, {
      vehicleId: f.vehicleId,
      startDate: day(-2),
      endDate: day(-1),
      agreedAmountMinor: "0",
      driverFeeMinor: "0",
      asHold: true,
    });
    expect(held.status).toBe(201);
    const hold = await idOf(held);
    ctx.trackCreatedTrip(hold);
    const res = await get(calendarPath(f.vehicleId), f.token);
    const days: VehicleCalendarDay[] = await res.json();
    // The client keeps the last row of a date.
    const on = (date: BusinessDate) =>
      days.filter((d) => d.businessDate === date).map((d) => [d.sourceId, d.dayRecordState]);
    expect(on(day(-2))).toEqual([
      [hold, null],
      [first, "ran_paid_full"],
    ]);
    expect(on(day(-1))).toEqual([[hold, null]]);
    await ctx.cleanup();
  });

  it("a trip booked over the day has it", async () => {
    const { ctx, f } = await changedBackOver();
    const booked = await post("/api/trip", f.token, {
      vehicleId: f.vehicleId,
      startDate: day(-2),
      endDate: day(-2),
      agreedAmountMinor: "0",
      driverFeeMinor: "0",
    });
    expect(booked.status).toBe(201);
    const tripId = await idOf(booked);
    ctx.trackCreatedTrip(tripId);
    expect((await calendar(f)).get(day(-2))).toMatchObject({
      arrangement: "C",
      sourceId: tripId,
      dayRecordState: null,
    });
    await ctx.cleanup();
  });
});

describe.concurrent("GAP-314(c): a second tap on the recorded day", SLOW, () => {
  it("gives back the saved record, whatever the tap says, and records nothing", async () => {
    const { ctx, f, first, next, recordId } = await changedBackOver();
    const before = await moneyOf(db, f.businessId);
    for (const again of [
      await confirmPaid(f, first, day(-2)),
      await didNotRun(f, first, day(-2)),
    ]) {
      expect(again.status).toBe(200);
      expect(await again.json()).toMatchObject({
        id: recordId,
        dailyLeaseId: first,
        driverId: f.driverId,
        state: "ran_paid_full",
        earnedMinor: "500000",
        receivedMinor: "500000",
      });
    }
    // Asked of the next driver's daily lease, it is refused as before (F-4.7).
    const other = await confirmPaid(f, next, day(-2));
    expect(other.status).toBe(409);
    expect(await other.json()).toMatchObject({ code: "DAY_ALREADY_RECORDED" });
    expect(await moneyOf(db, f.businessId)).toEqual(before);
    await ctx.cleanup();
  });

  it("the same for a day that did not run", async () => {
    const { ctx, f, first, recordId } = await changedBackOver(false);
    const again = await confirmPaid(f, first, day(-2));
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({
      id: recordId,
      state: "did_not_run",
      receivedMinor: "0",
    });
    expect(await moneyOf(db, f.businessId)).toEqual({ owed: [], paid: [] });
    await ctx.cleanup();
  });

  it("a day never recorded on the ended daily lease is still refused", async () => {
    const { ctx, f, first } = await changedBackOver();
    const before = (await liveCards(db, first)).length;
    expect((await confirmPaid(f, first, day(-1))).status).toBe(400);
    expect(await liveCards(db, first)).toHaveLength(before);
    await ctx.cleanup();
  });
});

/**
 * Rows no part of the app writes: only an open or paused card is ever voided,
 * and a card always has its vehicle's own business. The lookups still must not
 * believe them, so the rows are put in by hand.
 */
describe.concurrent("GAP-314: records that must not answer for the day", SLOW, () => {
  const RAN = { state: "ran_paid_full", earnedMinor: 5_000_00n } as const;
  /** The first driver until day -4, the next one since, and no cards. */
  async function twoLeases() {
    const { ctx, f } = await setUp();
    const nextDriverId = await ctx.createDriver(f.businessId, { name: "Next Driver" });
    const first = await ctx.createDailyLease(f.businessId, f.vehicleId, f.driverId, {
      effectiveFrom: day(-10),
      effectiveTo: day(-4),
    });
    await ctx.createDailyLease(f.businessId, f.vehicleId, nextDriverId, {
      effectiveFrom: day(-3),
    });
    return { ctx, f, first, nextDriverId };
  }

  it("a voided record: not for a cost, not on the calendar, and a tap is not told it is saved", async () => {
    const { ctx, f, first, nextDriverId } = await twoLeases();
    const voided = { ...RAN, voided: true };
    for (const date of [day(-2), day(-5)]) {
      await ctx.createDayRecord(
        f.businessId,
        f.periodId,
        first,
        f.vehicleId,
        f.driverId,
        date,
        voided,
      );
    }
    expect(await suggestedDriver(f, day(-2))).toBe(nextDriverId);
    expect((await calendar(f)).has(day(-2))).toBe(false);

    const tap = await confirmPaid(f, first, day(-5));
    expect(tap.status).toBe(409);
    expect(await tap.json()).toMatchObject({ code: "DAY_RECORD_VOIDED" });
    expect(await moneyOf(db, f.businessId)).toEqual({ owed: [], paid: [] });
    await ctx.cleanup();
  });

  it("another business's record naming this vehicle", async () => {
    const { ctx, f, nextDriverId } = await twoLeases();
    const other = await setUp();
    const theirs = await other.ctx.createDailyLease(
      other.f.businessId,
      other.f.vehicleId,
      other.f.driverId,
      { effectiveFrom: day(-10) },
    );
    await other.ctx.createDayRecord(
      other.f.businessId,
      other.f.periodId,
      theirs,
      f.vehicleId,
      other.f.driverId,
      day(-2),
      RAN,
    );
    expect(await suggestedDriver(f, day(-2))).toBe(nextDriverId);
    expect((await calendar(f)).has(day(-2))).toBe(false);
    await other.ctx.cleanup();
    await ctx.cleanup();
  });
});

describe.concurrent("GAP-314: who may ask", SLOW, () => {
  it("neither driver can read any of the three; another business is told there is no such thing", async () => {
    const { ctx, f, first, nextDriverId } = await changedBackOver();
    for (const driverId of [f.driverId, nextDriverId]) {
      const linked = await mintLinkedDriver(db, ctx, driverId);
      const token = await signAccessToken(linked.asgardeoSub);
      expect((await get(suggestionPath(f.vehicleId, day(-2)), token)).status).toBe(403);
      expect((await get(calendarPath(f.vehicleId), token)).status).toBe(403);
      expect((await confirmPaid({ ...f, token }, first, day(-2))).status).toBe(403);
    }
    const other = await setUp();
    const { token } = other.f;
    expect((await get(suggestionPath(f.vehicleId, day(-2)), token)).status).toBe(404);
    expect((await get(calendarPath(f.vehicleId), token)).status).toBe(404);
    expect((await confirmPaid({ ...f, token }, first, day(-2))).status).toBe(404);
    await other.ctx.cleanup();
    await ctx.cleanup();
  });
});
