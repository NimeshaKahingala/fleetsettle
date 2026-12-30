import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { mintLinkedDriver, signAccessToken } from "../support/auth.js";
import { get, post } from "../support/client.js";
import {
  bookTrip,
  changeDriver,
  confirmPaid,
  day,
  didNotRun,
  fleet,
  homeToday,
  idOf,
  skipDay,
  SLOW,
  startLease,
  type Fleet,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-340: Home has no card for today, and expects nothing from it, on a day
 * the pattern does not run and on a day the vehicle is out on a booking (F-4.1).
 */
const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});

const MONTH = { periodStart: day(-15), periodEnd: day(20) };
const EMPTY = { ids: [], expected: 0n };
const listed = (id: string) => ({ ids: [id], expected: 5_000_00n });

const setUp = async () => {
  const ctx = new TestContext(db);
  const f = await fleet(db, ctx, MONTH);
  ctx.trackCreatedVehicle(f.vehicleId);
  return { ctx, f };
};
/** Every other day from `from`: with an odd number of days to today, today is off. */
const startAlternate = (ctx: TestContext, f: Fleet, from: number) =>
  startLease(db, ctx, f, day(from), day(0), undefined, "alternate");

async function recordToday(ctx: TestContext, f: Fleet, id: string, ran = true) {
  const res = ran ? await confirmPaid(f, id, day(0)) : await didNotRun(f, id, day(0));
  if (res.status !== 201) throw new Error(`the day was refused: ${await res.text()}`);
  ctx.trackCreatedDayRecord(await idOf(res));
}

/** Each makes one kind of day, and says what a tap on it answers. */
type Situation = [
  name: string,
  make: (ctx: TestContext, f: Fleet) => Promise<string>,
  status: number,
  code?: string,
];
const REFUSED: Situation[] = [
  ["an alternate-days off day", (ctx, f) => startAlternate(ctx, f, -3), 400],
  [
    "a trip booked over the day",
    async (ctx, f) => {
      const id = await startLease(db, ctx, f, day(-3), day(0));
      await bookTrip(ctx, f, day(0));
      return id;
    },
    409,
    "DAY_HELD_BY_BOOKING",
  ],
  [
    "a hold since confirmed",
    async (ctx, f) => {
      const id = await startLease(db, ctx, f, day(-3), day(0));
      const hold = await bookTrip(ctx, f, day(-1), day(1), true);
      expect((await post(`/api/trip/${hold}/confirm`, f.token, {})).status).toBe(200);
      return id;
    },
    409,
    "DAY_HELD_BY_BOOKING",
  ],
  [
    "a rental, though the calendar does not show it",
    async (ctx, f) => {
      const id = await startLease(db, ctx, f, day(-3), day(0));
      await ctx.createLease(f.businessId, f.vehicleId, await ctx.createCustomer(f.businessId), {
        startDate: day(-1),
        endDate: day(1),
        status: "active",
      });
      return id;
    },
    409,
    "DAY_HELD_BY_BOOKING",
  ],
  [
    "a day skipped",
    async (ctx, f) => {
      const id = await startLease(db, ctx, f, day(-3), day(0));
      await skipDay(f, id, day(0));
      return id;
    },
    400,
  ],
  [
    "a day that ran for the driver before",
    async (ctx, f) => {
      const id = await startLease(db, ctx, f, day(-3), day(0));
      await recordToday(ctx, f, id);
      return changeDriver(ctx, f, id, day(0));
    },
    409,
    "DAY_ALREADY_RECORDED",
  ],
];
const ACCEPTED: Situation[] = [
  ["an ordinary day", (ctx, f) => startLease(db, ctx, f, day(-3), day(0)), 201],
  ["an alternate-days day that runs", (ctx, f) => startAlternate(ctx, f, -4), 201],
  [
    "a day only on hold",
    async (ctx, f) => {
      const id = await startLease(db, ctx, f, day(-3), day(0));
      await bookTrip(ctx, f, day(0), day(1), true);
      return id;
    },
    201,
  ],
  [
    "trips yesterday and tomorrow",
    async (ctx, f) => {
      const id = await startLease(db, ctx, f, day(-3), day(0));
      await bookTrip(ctx, f, day(-1));
      await bookTrip(ctx, f, day(1));
      return id;
    },
    201,
  ],
  [
    "a day the driver before did not run",
    async (ctx, f) => {
      const id = await startLease(db, ctx, f, day(-3), day(0));
      await recordToday(ctx, f, id, false);
      return changeDriver(ctx, f, id, day(0));
    },
    201,
  ],
  [
    "a day recorded before a trip was booked over it",
    async (ctx, f) => {
      const id = await startLease(db, ctx, f, day(-3), day(0));
      await recordToday(ctx, f, id);
      await bookTrip(ctx, f, day(0));
      return id;
    },
    200,
  ],
];

describe.concurrent("GAP-340: Home lists exactly the days a tap is accepted on", SLOW, () => {
  it.each(REFUSED)("%s: not listed, nothing expected, refused", async (_, make, status, code) => {
    const { ctx, f } = await setUp();
    const id = await make(ctx, f);
    expect(await homeToday(f)).toEqual(EMPTY);
    const tap = await confirmPaid(f, id, day(0));
    expect(tap.status).toBe(status);
    const body: { code: string } = await tap.json();
    if (code !== undefined) expect(body.code).toBe(code);
    await ctx.cleanup();
  });

  it.each(ACCEPTED)("%s: listed, expected, accepted", async (_, make, status) => {
    const { ctx, f } = await setUp();
    const id = await make(ctx, f);
    expect(await homeToday(f)).toEqual(listed(id));
    const tap = await confirmPaid(f, id, day(0));
    expect(tap.status).toBe(status);
    ctx.trackCreatedDayRecord(await idOf(tap));
    expect(await homeToday(f)).toEqual(listed(id));
    await ctx.cleanup();
  });

  it("a cancelled trip gives the day back, and another vehicle's trip never took it", async () => {
    const { ctx, f } = await setUp();
    const vehicleId = await ctx.createVehicle(f.businessId, { registration: "ZZ-LAST" });
    ctx.trackCreatedVehicle(vehicleId);
    const bus = await startLease(db, ctx, f, day(-3), day(0));
    const car = await startLease(db, ctx, { ...f, vehicleId }, day(-3), day(0));
    const tripId = await bookTrip(ctx, f, day(0));
    expect(await homeToday(f)).toEqual(listed(car));
    expect((await post(`/api/trip/${tripId}/cancel`, f.token, {})).status).toBe(200);
    expect(await homeToday(f)).toEqual({ ids: [bus, car], expected: 10_000_00n });
    await ctx.cleanup();
  });

  it("the lost-days report counts ran and lost, and none of the days left off", async () => {
    const { ctx, f } = await setUp();
    // On: -5, -3, -1, 1. Today is off. Day -1 goes to a trip.
    const id = await startAlternate(ctx, f, -5);
    for (const [date, ran] of [
      [day(-5), true],
      [day(-3), false],
    ] as const) {
      const res = ran ? await confirmPaid(f, id, date) : await didNotRun(f, id, date);
      expect(res.status).toBe(201);
      ctx.trackCreatedDayRecord(await idOf(res));
    }
    const lostDays = async () => {
      const res = await get(`/api/reports/lost-days?from=${day(-5)}&to=${day(1)}`, f.token);
      expect(res.status).toBe(200);
      const body: { byWeekday: { ran: number; lost: number; lostValueMinor: string }[] } =
        await res.json();
      return body.byWeekday.reduce(
        (sum, r) => ({
          ran: sum.ran + r.ran,
          lost: sum.lost + r.lost,
          value: sum.value + BigInt(r.lostValueMinor),
        }),
        { ran: 0, lost: 0, value: 0n },
      );
    };
    const figures = { ran: 1, lost: 1, value: 5_000_00n };
    expect(await lostDays()).toEqual(figures);
    await bookTrip(ctx, f, day(-1), day(0));
    expect(await homeToday(f)).toEqual(EMPTY);
    expect(await lostDays()).toEqual(figures);
    await ctx.cleanup();
  });

  it("a linked driver is refused, and another business sees only its own", async () => {
    const { ctx, f } = await setUp();
    const other = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0));
    const linked = await mintLinkedDriver(db, ctx, f.driverId);
    const token = await signAccessToken(linked.asgardeoSub);
    expect((await get("/api/daily-lease", token)).status).toBe(403);
    expect(await homeToday(other.f)).toEqual(EMPTY);
    expect(await homeToday(f)).toEqual(listed(id));
    await other.ctx.cleanup();
    await ctx.cleanup();
  });
});
