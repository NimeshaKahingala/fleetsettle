import { newId } from "@fleetsettle/shared";
import { and, asc, eq, isNull } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { writer } from "../../src/db/client.js";
import { accountingPeriod, dayRecord, trip, vehicleDayAllocation } from "../../src/db/schema.js";
import { generateDayCards } from "../../src/domain/day-card-generation.js";
import { releaseAllExpiredHolds } from "../../src/domain/trip.js";
import type * as ScheduledQueries from "../../src/queries/scheduled.js";
import { post } from "../support/client.js";
import {
  bookTrip,
  closeMonth,
  confirmPaid,
  day,
  didNotRun,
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

const reading = vi.hoisted(() => ({
  /** Which of a day's rows is read first. Nothing in the queries says, and the two databases the tests run on differ. */
  first: undefined as "hold" | "trip" | undefined,
  /** Trips the job does not see when it plans its cards: each is saved a moment after it looked. */
  savedAfterThePlan: new Set<string>(),
}));
vi.mock("../../src/queries/scheduled.js", async (original) => {
  const real = await original<typeof ScheduledQueries>();
  const inOrder = <T extends { isHold: boolean }>(rows: T[]): T[] =>
    reading.first === undefined
      ? rows
      : rows.toSorted((a, b) =>
          a.isHold === b.isHold ? 0 : a.isHold === (reading.first === "hold") ? -1 : 1,
        );
  return {
    ...real,
    lockDayHolders: async (...args: Parameters<typeof real.lockDayHolders>) =>
      inOrder(await real.lockDayHolders(...args)),
    readLeaseDayFacts: async (...args: Parameters<typeof real.readLeaseDayFacts>) => {
      const facts = await real.readLeaseDayFacts(...args);
      const seen = facts.holders.filter((row) => !reading.savedAfterThePlan.has(row.sourceId));
      return { ...facts, holders: inOrder(seen) };
    },
  };
});
afterEach(() => {
  reading.first = undefined;
  reading.savedAfterThePlan.clear();
});

/**
 * GAP-390: a day with both a booked trip and a hold is the trip's, whichever
 * of the two was entered first and whichever row the database gives first.
 *
 * The open month ends at day -5, so the day under test has no card when the
 * trip and the hold are entered. The month is then closed and the next one's
 * cards are made, which is when the day used to come back to the daily lease.
 */
const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});

const MONTH = { periodStart: day(-35), periodEnd: day(-5) };
const ON = day(-3);
const PAID_ONCE = { owed: [5_000_00n], paid: [5_000_00n] };

async function setUp() {
  const ctx = new TestContext(db);
  const f = await fleet(db, ctx, MONTH);
  ctx.trackCreatedVehicle(f.vehicleId);
  const leaseId = await startLease(db, ctx, f, day(-8), day(0));
  return { ctx, f, leaseId };
}

/** The next month, made long enough to hold every day here, with its cards. */
async function intoNextMonth(ctx: TestContext, f: Fleet) {
  const { newPeriod } = await closeMonth(ctx, f);
  await db
    .update(accountingPeriod)
    .set({ periodEnd: day(20) })
    .where(eq(accountingPeriod.id, newPeriod.id));
  await generateDayCards(db, day(0));
}

const liveRows = (f: Fleet) =>
  db
    .select()
    .from(vehicleDayAllocation)
    .where(
      and(
        eq(vehicleDayAllocation.vehicleId, f.vehicleId),
        eq(vehicleDayAllocation.businessDate, ON),
        isNull(vehicleDayAllocation.voidedAt),
      ),
    )
    .orderBy(asc(vehicleDayAllocation.isHold));

type First = "hold" | "trip";
async function bothOn(ctx: TestContext, f: Fleet, entered: First) {
  const ids = { hold: "", trip: "" };
  for (const what of entered === "hold" ? (["hold", "trip"] as const) : (["trip", "hold"] as const))
    ids[what] = await bookTrip(ctx, f, ON, ON, what === "hold");
  return ids;
}

const cardOn = async (leaseId: string) =>
  (await liveCards(db, leaseId)).find((card) => card.businessDate === ON);

/** How many days of the open month have a card still to be recorded. */
const waiting = async (leaseId: string) =>
  (await liveCards(db, leaseId)).filter((c) => c.businessDate >= day(-4) && c.state === "open")
    .length;

const confirmAll = (f: Fleet, dailyLeaseId: string, dates: string[]) =>
  post(`/api/day-record/${dailyLeaseId}/confirm-week`, f.token, { dates });

async function refusedForTheBooking(res: Response) {
  const body: { code: string } = await res.json();
  expect([res.status, body.code]).toEqual([409, "DAY_HELD_BY_BOOKING"]);
}

const BOTH_ORDERS = (["hold", "trip"] as const).flatMap((entered) =>
  (["hold", "trip"] as const).map((first) => ({ entered, first })),
);

describe("GAP-390: a day with a booked trip and a hold is the trip's", SLOW, () => {
  it.each(BOTH_ORDERS)(
    "$entered entered first, $first row read first: no card, and nothing can be recorded",
    async ({ entered, first }) => {
      const { ctx, f, leaseId } = await setUp();
      await bothOn(ctx, f, entered);
      reading.first = first;
      await intoNextMonth(ctx, f);

      expect(await cardOn(leaseId)).toBeUndefined();
      expect((await earlierDays(f)).map((d) => d.businessDate)).not.toContain(ON);
      expect(await unconfirmedAtClose(f)).toBe(await waiting(leaseId));

      await refusedForTheBooking(await confirmPaid(f, leaseId, ON));
      await refusedForTheBooking(await didNotRun(f, leaseId, ON));
      expect(await cardOn(leaseId)).toBeUndefined();
      expect(await moneyOf(db, f.businessId)).toEqual(nothing);
      await ctx.cleanup();
    },
  );

  it.each([
    { first: "hold", how: "alone" },
    { first: "trip", how: "alone" },
    { first: "hold", how: "in Confirm all" },
    { first: "trip", how: "in Confirm all" },
  ] as const)(
    "a card left open on the trip's day takes no money $how, $first row read first",
    async ({ first, how }) => {
      const { ctx, f, leaseId } = await setUp();
      await bothOn(ctx, f, "trip");
      await intoNextMonth(ctx, f);
      const next = (await liveCards(db, leaseId)).find((c) => c.businessDate === day(-2));
      if (!next) throw new Error("the next month has no cards");
      // The card the nightly job used to make.
      await db
        .insert(dayRecord)
        .values({
          id: newId(),
          businessId: f.businessId,
          dailyLeaseId: leaseId,
          vehicleId: f.vehicleId,
          driverId: f.driverId,
          businessDate: ON,
          state: "open",
          expectedMinor: 5_000_00n,
          postedPeriodId: next.postedPeriodId,
        })
        .onConflictDoNothing();
      reading.first = first;

      // Not offered anywhere, and the close does not ask about it.
      expect((await earlierDays(f)).map((d) => d.businessDate)).not.toContain(ON);
      expect(await unconfirmedAtClose(f)).toBe((await waiting(leaseId)) - 1);

      await refusedForTheBooking(
        how === "alone"
          ? await confirmPaid(f, leaseId, ON)
          : await confirmAll(f, leaseId, [day(-4), ON, day(-2)]),
      );
      expect((await cardOn(leaseId))?.state).toBe("open");
      expect(await moneyOf(db, f.businessId)).toEqual(nothing);
      await ctx.cleanup();
    },
  );

  it.each(["hold", "trip"] as const)(
    "a trip saved after the job planned its cards still gets none made on its day, %s row read first",
    async (first) => {
      const { ctx, f, leaseId } = await setUp();
      const { trip: tripId } = await bothOn(ctx, f, "hold");
      reading.first = first;
      reading.savedAfterThePlan.add(tripId);
      await intoNextMonth(ctx, f);
      expect((await liveCards(db, leaseId)).map((c) => c.businessDate)).toContain(day(-2));
      expect(await cardOn(leaseId)).toBeUndefined();
      await ctx.cleanup();
    },
  );

  it("cancelling the trip gives the day back, though the hold is still there", async () => {
    const { ctx, f, leaseId } = await setUp();
    const { trip: tripId } = await bothOn(ctx, f, "hold");
    reading.first = "hold";
    await intoNextMonth(ctx, f);
    await refusedForTheBooking(await confirmPaid(f, leaseId, ON));

    const cancelled = await post(`/api/trip/${tripId}/cancel`, f.token, {});
    expect(cancelled.status, await cancelled.clone().text()).toBe(200);
    expect((await cardOn(leaseId))?.state).toBe("open");
    expect(await unconfirmedAtClose(f)).toBe(await waiting(leaseId));
    const res = await confirmPaid(f, leaseId, ON);
    expect(res.status).toBe(201);
    ctx.trackCreatedDayRecord(await idOf(res));
    expect(await moneyOf(db, f.businessId)).toEqual(PAID_ONCE);
    await ctx.cleanup();
  });

  it.each(["cancelled", "run out"])("a hold that was %s leaves the day the trip's", async (how) => {
    const { ctx, f, leaseId } = await setUp();
    const { hold, trip: tripId } = await bothOn(ctx, f, "trip");
    if (how === "cancelled") {
      expect((await post(`/api/trip/${hold}/cancel`, f.token, {})).status).toBe(200);
    } else {
      await db
        .update(trip)
        .set({ holdExpiresOn: day(-1) })
        .where(eq(trip.id, hold));
      await releaseAllExpiredHolds(db, day(0));
    }
    expect((await liveRows(f)).map((row) => row.sourceId)).toEqual([tripId]);
    await intoNextMonth(ctx, f);
    expect(await cardOn(leaseId)).toBeUndefined();
    await refusedForTheBooking(await confirmPaid(f, leaseId, ON));
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);
    await ctx.cleanup();
  });
});

describe("GAP-390: a hold alone leaves the day with the daily lease (ST-5)", SLOW, () => {
  it.each(["one hold", "two holds", "a hold since cancelled"])(
    "%s: the day has its card and is recorded once",
    async (what) => {
      const { ctx, f, leaseId } = await setUp();
      const id = await bookTrip(ctx, f, ON, ON, true);
      if (what === "two holds") await bookTrip(ctx, f, ON, ON, true);
      if (what === "a hold since cancelled") {
        expect((await post(`/api/trip/${id}/cancel`, f.token, {})).status).toBe(200);
      }
      await intoNextMonth(ctx, f);

      expect((await cardOn(leaseId))?.state).toBe("open");
      expect(await unconfirmedAtClose(f)).toBe(await waiting(leaseId));
      const res = await confirmPaid(f, leaseId, ON);
      expect(res.status).toBe(201);
      ctx.trackCreatedDayRecord(await idOf(res));
      expect(await moneyOf(db, f.businessId)).toEqual(PAID_ONCE);
      await ctx.cleanup();
    },
  );
});
