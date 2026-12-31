import { Pool } from "@neondatabase/serverless";
import type { BusinessDate, Minor } from "@fleetsettle/shared";
import { and, asc, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import { afterAll, describe, expect, it } from "vitest";
import { writer, type Writer } from "../../src/db/client.js";
import * as schema from "../../src/db/schema.js";
import { confirmDay, confirmDaysBulk } from "../../src/domain/confirmDay.js";
import {
  changeDailyLeaseDriver,
  endDailyLease,
  startDailyLease,
} from "../../src/domain/dailyLease.js";
import { changeVehicleArrangement } from "../../src/domain/vehicles.js";
import { outcome, somebodyWaits } from "../support/concurrency.js";
import {
  day,
  fleet,
  leaseWithNoCards,
  liveCards,
  moneyOf,
  nothing,
  SLOW,
  type Fleet,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-316: a day with neither a reservation nor a card, confirmed at the same
 * moment as its daily lease is moved off, ended or given another driver; and a
 * daily lease started at the same moment as its vehicle is moved.
 *
 * **The two groups marked "two connections" need them.** In each, the first
 * person's work is done and held just short of its commit until the second is
 * seen waiting for it, or has finished without waiting, which is the failure.
 * On one connection (an in-memory Postgres) the second simply runs after the
 * first, so they pass there with or without the locks: only CI can fail them.
 * The first group reads the statements sent, and does fail on one connection
 * when a lock is dropped or taken late.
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

const confirm = (w: Writer, f: Fleet, dailyLeaseId: string, businessDate: BusinessDate) =>
  confirmDay(w, {
    businessId: f.businessId,
    dailyLeaseId,
    vehicleId: f.vehicleId,
    driverId: f.driverId,
    businessDate,
    today: day(0),
    expectedMinor: 5_000_00n as Minor,
    userId: f.userId,
    action: { kind: "paid_in_full" },
  });
const start = (w: Writer, f: Fleet, effectiveFrom: BusinessDate) =>
  startDailyLease(w, {
    businessId: f.businessId,
    vehicleId: f.vehicleId,
    driverId: f.driverId,
    patternType: "every_day",
    effectiveFrom,
    dailyLeaseAmountMinor: 5_000_00n as Minor,
    today: day(0),
    userId: f.userId,
  });
const move = (w: Writer, f: Fleet, effectiveFrom: BusinessDate) =>
  changeVehicleArrangement(w, {
    businessId: f.businessId,
    vehicleId: f.vehicleId,
    arrangement: "A",
    effectiveFrom,
    userId: f.userId,
  });
const end = (w: Writer, f: Fleet, dailyLeaseId: string, effectiveTo: BusinessDate) =>
  endDailyLease(w, {
    businessId: f.businessId,
    dailyLeaseId,
    effectiveTo,
    today: day(0),
    userId: f.userId,
  });

const leasesOf = (f: Fleet) =>
  db
    .select({ id: schema.dailyLease.id, effectiveTo: schema.dailyLease.effectiveTo })
    .from(schema.dailyLease)
    .where(eq(schema.dailyLease.vehicleId, f.vehicleId))
    .orderBy(asc(schema.dailyLease.effectiveFrom));
async function arrangementOf(f: Fleet) {
  const { vehicleArrangement: a } = schema;
  const rows = await db
    .select({ arrangement: a.arrangement })
    .from(a)
    .where(and(eq(a.vehicleId, f.vehicleId), isNull(a.effectiveTo)));
  return rows.map((r) => r.arrangement);
}

describe.concurrent("GAP-316: what is locked, and in what order", SLOW, () => {
  const LOCK = / for (share|no key update|update)/;
  /** The rows `run` locks and the rows it writes, by table, in the order they were sent. */
  async function sent(run: (watched: Writer) => Promise<unknown>) {
    const steps: string[] = [];
    const logQuery = (query: string) => {
      const strength = LOCK.exec(query)?.[1];
      const table = /(?:from|update|insert into) "(\w+)"/.exec(query)?.[1] ?? "?";
      if (strength !== undefined) steps.push(`lock ${table} for ${strength}`);
      else if (/^(update|insert)/.test(query)) steps.push(`write ${table}`);
      else if (/ from "day_record"/.test(query)) steps.push("read the card");
    };
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await run(drizzle(pool, { schema, logger: { logQuery } }));
    } finally {
      await pool.end();
    }
    return steps;
  }

  it("a confirm locks the daily lease, reads the card, then takes the day", async () => {
    const { ctx, f } = await setUp();
    const id = await leaseWithNoCards(ctx, f, day(-6));
    const steps = await sent(async (w) => {
      ctx.trackCreatedDayRecord((await confirm(w, f, id, day(-2))).dayRecord.id);
    });
    expect(steps.slice(0, 5)).toEqual([
      "lock daily_lease for share",
      "read the card",
      "write vehicle_day_allocation",
      "lock vehicle_day_allocation for share",
      "write day_record",
    ]);
    await ctx.cleanup();
  });

  it("Confirm all locks the daily lease once, before anything else", async () => {
    const { ctx, f } = await setUp();
    const id = await leaseWithNoCards(ctx, f, day(-6));
    const args = [f.businessId, f.periodId, id, f.vehicleId, f.driverId] as const;
    const dates = [day(-3), day(-2)];
    for (const date of dates) {
      ctx.trackCreatedDayRecord(await ctx.createDayRecord(...args, date));
    }
    const steps = await sent((w) =>
      confirmDaysBulk(w, {
        businessId: f.businessId,
        dailyLeaseId: id,
        vehicleId: f.vehicleId,
        driverId: f.driverId,
        dates,
        today: day(0),
        userId: f.userId,
      }),
    );
    expect(steps[0]).toBe("lock daily_lease for share");
    expect(steps.filter((s) => s.startsWith("lock daily_lease"))).toHaveLength(1);
    await ctx.cleanup();
  });

  it("a move locks the vehicle's arrangements, then its daily leases, before it writes", async () => {
    const { ctx, f } = await setUp();
    await leaseWithNoCards(ctx, f, day(-6));
    const steps = await sent((w) => move(w, f, day(1)));
    expect(steps.slice(0, 3)).toEqual([
      "lock vehicle_arrangement for no key update",
      "lock daily_lease for no key update",
      "write daily_lease",
    ]);
    await ctx.cleanup();
  });

  it("starting a daily lease locks the vehicle's arrangements before anything else", async () => {
    const { ctx, f } = await setUp();
    const steps = await sent(async (w) => {
      ctx.trackCreatedDailyLease((await start(w, f, day(-2))).dailyLeaseId);
    });
    expect(steps[0]).toBe("lock vehicle_arrangement for share");
    await ctx.cleanup();
  });

  it("a move that finished after the request was checked refuses the start, which writes nothing", async () => {
    const { ctx, f } = await setUp();
    await move(db, f, day(0));
    await expect(start(db, f, day(0))).rejects.toMatchObject({
      status: 409,
      code: "VEHICLE_ARRANGEMENT_MISMATCH",
    });
    expect(await leasesOf(f)).toEqual([]);
    await ctx.cleanup();
  });
});

/**
 * Does `first`, and has `second` begin before that is committed. One test at a
 * time: side by side they could use up the pool, and a `second` still waiting
 * for a connection has not begun.
 */
async function during<A, B>(first: (w: Writer) => Promise<A>, second: () => Promise<B>) {
  const { done, theirs } = await db.transaction(async (tx) => {
    const done = await first(tx as unknown as Writer);
    const started = outcome(second);
    await Promise.race([started, somebodyWaits(tx)]);
    // Inside an object: returned by itself, it would be awaited before the commit.
    return { done, theirs: { started } };
  });
  return { done, result: await theirs.started };
}

describe("GAP-316: a confirm and a change of its lease (two connections)", SLOW, () => {
  const refused = { ok: false, err: { status: 409, code: "DAY_RECORD_VOIDED" } };

  type Change = (w: Writer, f: Fleet, id: string) => Promise<unknown>;

  it.each<[string, Change]>([
    ["the vehicle is moved", (w, f) => move(w, f, day(-3))],
    ["the daily lease is ended", (w, f, id) => end(w, f, id, day(-4))],
  ])("%s first: the confirm waits, is refused, and records nothing", async (_, change) => {
    const { ctx, f } = await setUp();
    const id = await leaseWithNoCards(ctx, f, day(-6));
    const { result } = await during(
      (w) => change(w, f, id),
      () => confirm(db, f, id, day(-2)),
    );
    expect(result).toMatchObject(refused);
    expect(await liveCards(db, id)).toEqual([]);
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);
    await ctx.cleanup();
  });

  it("the driver is changed first: the same, on a day the next daily lease does not operate on", async () => {
    const { ctx, f } = await setUp();
    // Every other day from day -6. From day -3 that is days -3 and -1, so
    // nothing reserves day -2, and only the lease itself is left to wait for.
    const id = await ctx.createDailyLease(f.businessId, f.vehicleId, f.driverId, {
      effectiveFrom: day(-6),
      patternType: "alternate",
    });
    ctx.trackGeneratedDailyLeaseCards(id);
    const newDriverId = await ctx.createDriver(f.businessId, { name: "Next Driver" });
    const { done, result } = await during(
      (w) =>
        changeDailyLeaseDriver(w, {
          businessId: f.businessId,
          dailyLeaseId: id,
          newDriverId,
          effectiveFrom: day(-3),
          today: day(0),
          userId: f.userId,
        }),
      () => confirm(db, f, id, day(-2)),
    );
    ctx.trackCreatedDailyLease(done.id);
    expect((await liveCards(db, done.id)).map((c) => c.businessDate)).not.toContain(day(-2));
    expect(result).toMatchObject(refused);
    expect(await liveCards(db, id)).toEqual([]);
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);
    await ctx.cleanup();
  });

  it.each<[string, Change]>([
    ["a move", (w, f) => move(w, f, day(-3))],
    ["an end", (w, f, id) => end(w, f, id, day(-4))],
  ])("the day is confirmed first: %s waits, sees it, and is refused", async (_, change) => {
    const { ctx, f } = await setUp();
    const id = await leaseWithNoCards(ctx, f, day(-6));
    const { done, result } = await during(
      (w) => confirm(w, f, id, day(-2)),
      () => change(db, f, id),
    );
    ctx.trackCreatedDayRecord(done.dayRecord.id);
    expect(result).toMatchObject({ ok: false, err: { status: 400, code: "VALIDATION_ERROR" } });
    expect(await leasesOf(f)).toEqual([{ id, effectiveTo: null }]);
    expect(await arrangementOf(f)).toEqual(["B"]);
    expect(await moneyOf(db, f.businessId)).toEqual({ owed: [5_000_00n], paid: [5_000_00n] });
    await ctx.cleanup();
  });
});

describe("GAP-316: a daily lease started during a move (two connections)", SLOW, () => {
  it("the move is first: the start waits, and is refused", async () => {
    const { ctx, f } = await setUp();
    const { result } = await during(
      (w) => move(w, f, day(0)),
      () => start(db, f, day(0)),
    );
    expect(result).toMatchObject({
      ok: false,
      err: { status: 409, code: "VEHICLE_ARRANGEMENT_MISMATCH" },
    });
    expect(await leasesOf(f)).toEqual([]);
    await ctx.cleanup();
  });

  it("the start is first: the move waits, and ends the new daily lease", async () => {
    const { ctx, f } = await setUp();
    const { done, result } = await during(
      (w) => start(w, f, day(-3)),
      () => move(db, f, day(1)),
    );
    ctx.trackCreatedDailyLease(done.dailyLeaseId);
    expect(result).toMatchObject({ ok: true });
    expect(await leasesOf(f)).toEqual([{ id: done.dailyLeaseId, effectiveTo: day(0) }]);
    expect(await arrangementOf(f)).toEqual(["A"]);
    await ctx.cleanup();
  });
});
