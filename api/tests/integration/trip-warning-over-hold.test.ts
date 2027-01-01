import type { BusinessDate } from "@fleetsettle/shared";
import type { VehicleCalendarDay, VehicleDailyLeaseHistoryRow } from "@fleetsettle/shared/schemas";
import { and, eq, gte, isNull, lte } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
// The rule the screen itself uses, so that these two can not come apart.
import { pausedByTrip } from "../../../web/src/features/trips/pausedDays.js";
import { writer } from "../../src/db/client.js";
import { accountingPeriod, dayRecord, trip } from "../../src/db/schema.js";
import { fillDayCardsForBusiness } from "../../src/domain/day-card-generation.js";
import { mintLinkedDriver, signAccessToken } from "../support/auth.js";
import { get, post } from "../support/client.js";
import {
  AROUND_TODAY,
  bookTrip,
  changeDriver,
  closeMonth,
  confirmPaid,
  day,
  didNotRun,
  fleet,
  idOf,
  skipDay,
  SLOW,
  startLease,
  undoSkip,
  type Fleet,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-345, F-5.1 step 3: Book a trip says how many days it takes from the daily
 * lease and what they are worth. A hold on a day leaves the day with the daily
 * lease (ST-5), and the calendar showed the hold alone, so nothing was said.
 *
 * The warning is held against what booking does. Every case is set up on two
 * vehicles and the trip is booked on one of them. The month is then closed on
 * both, which makes the next month's cards. What the other vehicle can still
 * record on those days, and this one can not, is what the trip took.
 */
const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});

const OK = (res: Response, status: number) => expect(res.status).toBe(status);

async function setUp(period: { periodStart: string; periodEnd: string } = AROUND_TODAY) {
  const ctx = new TestContext(db);
  const f = await fleet(db, ctx, period);
  ctx.trackCreatedVehicle(f.vehicleId);
  return { ctx, f };
}

async function calendar(f: Fleet, from: BusinessDate, to: BusinessDate) {
  const res = await get(`/api/vehicle/${f.vehicleId}/calendar?from=${from}&to=${to}`, f.token);
  OK(res, 200);
  const days: VehicleCalendarDay[] = await res.json();
  return days;
}
async function warning(f: Fleet, from: BusinessDate, to: BusinessDate) {
  const res = await get(`/api/vehicle/${f.vehicleId}/daily-lease`, f.token);
  OK(res, 200);
  const dailyLeases: VehicleDailyLeaseHistoryRow[] = await res.json();
  return pausedByTrip(await calendar(f, from, to), dailyLeases);
}

const cards = (f: Fleet, from: BusinessDate, to: BusinessDate) =>
  db
    .select({
      date: dayRecord.businessDate,
      state: dayRecord.state,
      expectedMinor: dayRecord.expectedMinor,
      tripId: dayRecord.tripId,
    })
    .from(dayRecord)
    .where(
      and(
        eq(dayRecord.vehicleId, f.vehicleId),
        gte(dayRecord.businessDate, from),
        lte(dayRecord.businessDate, to),
        isNull(dayRecord.voidedAt),
      ),
    );
/** Days with a card still to be recorded, and what the cards ask for. */
async function waiting(f: Fleet, from: BusinessDate, to: BusinessDate) {
  const open = (await cards(f, from, to)).filter((card) => card.state === "open");
  return {
    days: new Set(open.map((card) => card.date)).size,
    incomeMinor: open.reduce((sum, card) => sum + card.expectedMinor, 0n),
  };
}

async function agree(f: Fleet, id: string, dailyLeaseAmountMinor: string, from: BusinessDate) {
  const body = { dailyLeaseAmountMinor, effectiveFrom: from };
  OK(await post(`/api/daily-lease/${id}/rate`, f.token, body), 201);
}
async function record(ctx: TestContext, res: Response) {
  OK(res, 201);
  ctx.trackCreatedDayRecord(await idOf(res));
}
const hold = (ctx: TestContext, f: Fleet, from: number, to: number) =>
  bookTrip(ctx, f, day(from), day(to), true);
/** Every day from day -5 at 5,000, with cards up to today, where the month ends. */
const everyDay = (ctx: TestContext, f: Fleet) => startLease(db, ctx, f, day(-5), day(0));

/**
 * The month closes today and the next one's cards are made. It is made long
 * enough for every trip here, or near the end of a real month the days after
 * it would still be waiting for theirs.
 */
async function intoNextMonth(ctx: TestContext, f: Fleet) {
  const { newPeriod } = await closeMonth(ctx, f);
  const [next] = await db
    .update(accountingPeriod)
    .set({ periodEnd: day(20) })
    .where(eq(accountingPeriod.id, newPeriod.id))
    .returning();
  if (!next) throw new Error("the next month did not open");
  await fillDayCardsForBusiness(db, f.businessId, next, day(0));
}

interface Case {
  name: string;
  /** The trip, in days from today. */
  from: number;
  to: number;
  days: number;
  incomeMinor: bigint;
  /** Of those, the days that already had a card, which booking pauses at once. */
  pausedNow: number;
  arrange: (ctx: TestContext, f: Fleet) => Promise<unknown>;
  /** The month was closed while being set up, so the next month's cards are there. */
  closed?: true;
}

const CASES: Case[] = [
  {
    name: "a hold over an open day",
    from: -2,
    to: -2,
    days: 1,
    incomeMinor: 500000n,
    pausedNow: 1,
    arrange: async (ctx, f) => {
      await everyDay(ctx, f);
      await hold(ctx, f, -2, -2);
    },
  },
  {
    name: "a hold over a day with no card yet",
    from: 3,
    to: 3,
    days: 1,
    incomeMinor: 500000n,
    pausedNow: 0,
    arrange: async (ctx, f) => {
      await everyDay(ctx, f);
      await hold(ctx, f, 3, 3);
    },
  },
  {
    name: "no hold, across the end of the month",
    from: -1,
    to: 2,
    days: 4,
    incomeMinor: 2000000n,
    pausedNow: 2,
    arrange: (ctx, f) => everyDay(ctx, f),
  },
  {
    name: "a hold over a day already recorded",
    from: -2,
    to: -1,
    days: 1,
    incomeMinor: 500000n,
    pausedNow: 1,
    arrange: async (ctx, f) => {
      const id = await everyDay(ctx, f);
      await record(ctx, await confirmPaid(f, id, day(-2)));
      await hold(ctx, f, -2, -1);
    },
  },
  {
    name: "a hold over a day that did not run",
    from: -2,
    to: -2,
    days: 0,
    incomeMinor: 0n,
    pausedNow: 0,
    arrange: async (ctx, f) => {
      const id = await everyDay(ctx, f);
      await record(ctx, await didNotRun(f, id, day(-2)));
      await hold(ctx, f, -2, -2);
    },
  },
  {
    name: "a hold over a day that did not run for the driver before, and waits for the next",
    from: -2,
    to: -2,
    days: 1,
    incomeMinor: 500000n,
    pausedNow: 1,
    arrange: async (ctx, f) => {
      const id = await everyDay(ctx, f);
      await record(ctx, await didNotRun(f, id, day(-2)));
      await changeDriver(ctx, f, id, day(-3));
      await hold(ctx, f, -2, -2);
    },
  },
  {
    name: "a hold over a day that ran for the driver before",
    from: -2,
    to: -2,
    days: 0,
    incomeMinor: 0n,
    pausedNow: 0,
    arrange: async (ctx, f) => {
      const id = await everyDay(ctx, f);
      await record(ctx, await confirmPaid(f, id, day(-2)));
      await changeDriver(ctx, f, id, day(-3));
      await hold(ctx, f, -2, -2);
    },
  },
  {
    name: "a hold over skipped days, with a card and without, and one skip undone",
    from: -2,
    to: 3,
    days: 3,
    incomeMinor: 1500000n,
    pausedNow: 1,
    arrange: async (ctx, f) => {
      const id = await everyDay(ctx, f);
      await skipDay(f, id, day(-2));
      await skipDay(f, id, day(2));
      const undone = await skipDay(f, id, day(3));
      await hold(ctx, f, -2, 3);
      OK(await undoSkip(f, id, undone), 200);
      // Skipped with the hold already there.
      await skipDay(f, id, day(0));
    },
  },
  {
    name: "a hold over days off the road: they are still the daily lease's",
    from: -1,
    to: 1,
    days: 3,
    incomeMinor: 1500000n,
    pausedNow: 2,
    arrange: async (ctx, f) => {
      await everyDay(ctx, f);
      const body = { reason: "service", unavailableFrom: day(-1), unavailableTo: day(1) };
      const off = await post(`/api/vehicle/${f.vehicleId}/unavailability`, f.token, body);
      OK(off, 201);
      ctx.trackCreatedVehicleUnavailability(await idOf(off));
      await hold(ctx, f, -1, 1);
    },
  },
  {
    name: "a hold over days the daily lease does not operate on",
    from: -4,
    to: -1,
    days: 2,
    incomeMinor: 1000000n,
    pausedNow: 2,
    arrange: async (ctx, f) => {
      // Days -5, -3 and -1, then 1 and so on.
      await startLease(db, ctx, f, day(-5), day(0), undefined, "alternate");
      await hold(ctx, f, -4, -1);
    },
  },
  {
    name: "a driver change inside the hold, the next driver at another amount",
    from: -3,
    to: 2,
    days: 6,
    incomeMinor: 3n * 500000n + 3n * 600000n,
    pausedNow: 4,
    arrange: async (ctx, f) => {
      const id = await everyDay(ctx, f);
      const next = await changeDriver(ctx, f, id, day(-1));
      await agree(f, next, "600000", day(0));
      await hold(ctx, f, -3, 2);
    },
  },
  {
    name: "no hold, an amount agreed from inside the trip",
    from: -2,
    to: 2,
    days: 5,
    incomeMinor: 2n * 500000n + 3n * 600000n,
    pausedNow: 3,
    arrange: async (ctx, f) => agree(f, await everyDay(ctx, f), "600000", day(0)),
  },
  {
    name: "an amount agreed from inside the trip, under a hold and beside it",
    from: -2,
    to: 2,
    days: 5,
    incomeMinor: 2n * 500000n + 2n * 600000n + 700000n,
    pausedNow: 3,
    arrange: async (ctx, f) => {
      const id = await everyDay(ctx, f);
      await agree(f, id, "600000", day(0));
      await hold(ctx, f, -1, 1);
      // With the hold already there.
      await agree(f, id, "700000", day(2));
    },
  },
  {
    name: "a mixture: recorded, held, held with no card, skipped, and not held",
    from: -3,
    to: 4,
    days: 6,
    incomeMinor: 3000000n,
    pausedNow: 3,
    arrange: async (ctx, f) => {
      const id = await everyDay(ctx, f);
      await record(ctx, await confirmPaid(f, id, day(-3)));
      await skipDay(f, id, day(1));
      await hold(ctx, f, -3, -1);
      await hold(ctx, f, 1, 2);
    },
  },
  {
    name: "two holds on one day, which is one day",
    from: -1,
    to: 1,
    days: 3,
    incomeMinor: 1500000n,
    pausedNow: 2,
    arrange: async (ctx, f) => {
      await everyDay(ctx, f);
      await hold(ctx, f, -1, 1);
      await hold(ctx, f, 0, 1);
    },
  },
  {
    name: "a hold that has run out",
    from: -1,
    to: 1,
    days: 3,
    incomeMinor: 1500000n,
    pausedNow: 2,
    arrange: async (ctx, f) => {
      await everyDay(ctx, f);
      const id = await hold(ctx, f, -1, 1);
      await db
        .update(trip)
        .set({ holdExpiresOn: day(-1) })
        .where(eq(trip.id, id));
    },
  },
  {
    name: "a daily lease started over a hold",
    from: -2,
    to: 2,
    days: 4,
    incomeMinor: 2000000n,
    pausedNow: 2,
    arrange: async (ctx, f) => {
      await hold(ctx, f, -2, 2);
      await startLease(db, ctx, f, day(-1), day(0));
    },
  },
  {
    name: "a daily lease that ends inside the hold",
    from: -1,
    to: 3,
    days: 3,
    incomeMinor: 1500000n,
    pausedNow: 2,
    arrange: async (ctx, f) => {
      await startLease(db, ctx, f, day(-5), day(0), day(1));
      await hold(ctx, f, -1, 3);
    },
  },
  {
    name: "a hold on a vehicle with no daily lease",
    from: -1,
    to: 2,
    days: 0,
    incomeMinor: 0n,
    pausedNow: 0,
    arrange: (ctx, f) => hold(ctx, f, -1, 2),
  },
  {
    name: "a hold across the end of a month closed with days nobody recorded",
    from: -2,
    to: 2,
    days: 5,
    incomeMinor: 2500000n,
    pausedNow: 5,
    closed: true,
    arrange: async (ctx, f) => {
      await everyDay(ctx, f);
      await hold(ctx, f, -2, 2);
      await intoNextMonth(ctx, f);
    },
  },
];

describe.concurrent("GAP-345: the warning is what booking the trip then takes", SLOW, () => {
  it.each(CASES)("$name", async ({ arrange, closed, pausedNow, ...c }) => {
    const [from, to] = [day(c.from), day(c.to)];
    const booked = await setUp();
    const without = await setUp();
    for (const { ctx, f } of [booked, without]) await arrange(ctx, f);

    const said = await warning(booked.f, from, to);
    expect(said).toEqual({ days: c.days, incomeMinor: c.incomeMinor });

    const tripId = await bookTrip(booked.ctx, booked.f, from, to);
    const paused = (await cards(booked.f, from, to)).filter((card) => card.tripId === tripId);
    expect(paused.map((card) => card.state)).toEqual(paused.map(() => "paused_for_trip"));
    expect(paused).toHaveLength(pausedNow);

    if (closed === undefined) {
      for (const { ctx, f } of [booked, without]) await intoNextMonth(ctx, f);
    }
    expect(await waiting(booked.f, from, to)).toEqual({ days: 0, incomeMinor: 0n });
    expect(await waiting(without.f, from, to)).toEqual(said);

    // Asked again, the days are the trip's and there is nothing left to take.
    expect(await warning(booked.f, from, to)).toEqual({ days: 0, incomeMinor: 0n });
    for (const { ctx } of [booked, without]) await ctx.cleanup();
  });
});

describe.concurrent("GAP-345: the calendar still shows the day as held", SLOW, () => {
  it("one row, the hold's, which names the daily lease", async () => {
    const { ctx, f } = await setUp();
    const id = await everyDay(ctx, f);
    const held = await hold(ctx, f, -1, 1);
    const shown = (await calendar(f, day(-2), day(2))).map(({ businessDate, ...d }) => [
      businessDate,
      d.sourceId,
      d.isHold,
      d.dayRecordState,
      d.heldDailyLeaseId,
    ]);
    expect(shown).toEqual([
      [day(-2), id, false, "open", undefined],
      [day(-1), held, true, null, id],
      [day(0), held, true, null, id],
      [day(1), held, true, null, id],
      [day(2), id, false, null, undefined],
    ]);
    await ctx.cleanup();
  });

  it("a hold over a booked trip or a rental names no daily lease", async () => {
    const { ctx, f } = await setUp();
    await everyDay(ctx, f);
    await bookTrip(ctx, f, day(-1), day(0));
    await hold(ctx, f, -1, 0);
    const days = await calendar(f, day(-1), day(0));
    expect(days.map((d) => d.isHold)).toEqual([true, false, true, false]);
    expect(days.every((d) => d.heldDailyLeaseId === undefined)).toBe(true);
    await ctx.cleanup();
  });
});

describe.concurrent("GAP-345: who may ask", SLOW, () => {
  it("a linked driver cannot read it, his own daily lease included; another business finds nothing", async () => {
    const { ctx, f } = await setUp();
    const id = await everyDay(ctx, f);
    const next = await changeDriver(ctx, f, id, day(0));
    await hold(ctx, f, -1, 1);
    const path = `/api/vehicle/${f.vehicleId}/calendar?from=${day(-1)}&to=${day(1)}`;
    const other = await ctx.createDriver(f.businessId, { name: "Somebody Else" });
    for (const driverId of [f.driverId, other]) {
      const linked = await mintLinkedDriver(db, ctx, driverId);
      const res = await get(path, await signAccessToken(linked.asgardeoSub));
      OK(res, 403);
      const body = await res.text();
      expect(body).not.toContain(id);
      expect(body).not.toContain(next);
    }
    const stranger = await setUp();
    OK(await get(path, stranger.f.token), 404);
    await stranger.ctx.cleanup();
    await ctx.cleanup();
  });
});
