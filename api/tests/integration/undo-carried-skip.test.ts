import { Pool } from "@neondatabase/serverless";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-serverless";
import { afterAll, describe, expect, it } from "vitest";
import { writer, type Tx, type Writer } from "../../src/db/client.js";
import * as schema from "../../src/db/schema.js";
import { fillDayCardsForBusiness } from "../../src/domain/day-card-generation.js";
import {
  changeDailyLeaseDriver,
  createLeaseDayException,
  voidLeaseDayException,
} from "../../src/domain/dailyLease.js";
import { post } from "../support/client.js";
import { outcome } from "../support/concurrency.js";
import {
  changeDriver,
  day,
  fleet,
  liveCards,
  skipDay,
  skipRecords,
  SLOW,
  startLease,
  undoSkip,
  type Fleet,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-337: undoing a skipped day undoes the copies a driver change made of it,
 * and nothing else.
 *
 * **The last group needs two database connections.** On one (an in-memory
 * Postgres) the second person's write waits for the first by itself, so those
 * three tests pass there with or without the locks. The group before it reads
 * the statements sent, and does fail there when a lock is dropped.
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
  const first = await startLease(db, ctx, f, day(-5), day(0));
  return { ctx, f, first };
};
const recordsOf = (id: string) => skipRecords(db, id);
const undone = (reason: string, f: Fleet) => ({ voidedReason: reason, voidedBy: f.userId });

/** Whether the day has a card once the nightly job has run. */
async function askedAbout(f: Fleet, id: string, date: string) {
  await fillDayCardsForBusiness(db, f.businessId, { id: f.periodId, ...MONTH }, day(0));
  return (await liveCards(db, id)).some((c) => c.businessDate === date);
}

describe.concurrent("GAP-337: an undo reaches the copies of a skip, and only those", SLOW, () => {
  it("a separate skip on a later, unrelated daily lease stays", async () => {
    const { ctx, f, first } = await setUp();
    const skipId = await skipDay(f, first, day(8), "Old driver's leave");
    const ended = await post(`/api/daily-lease/${first}/end`, f.token, { effectiveTo: day(4) });
    expect(ended.status).toBe(200);
    const later = await startLease(db, ctx, f, day(5), day(0));
    await skipDay(f, later, day(8), "Vehicle at the garage");
    const before = await recordsOf(later);
    expect(before).toMatchObject([{ copiedFromId: null, voidedAt: null }]);

    expect((await undoSkip(f, first, skipId)).status).toBe(200);

    expect(await recordsOf(first)).toMatchObject([undone("It ran", f)]);
    expect(await recordsOf(later)).toEqual(before);
    expect(await askedAbout(f, later, day(8))).toBe(false);
    await ctx.cleanup();
  });

  it("two driver changes deep: every copy, with the one reason and name, and no other day", async () => {
    const { ctx, f, first } = await setUp();
    const skipId = await skipDay(f, first, day(8), "Poya");
    await skipDay(f, first, day(9));
    const second = await changeDriver(ctx, f, first, day(1));
    const third = await changeDriver(ctx, f, second, day(6));
    const [copy] = await recordsOf(second);
    expect(copy).toMatchObject({ exceptionDate: day(8), reason: "Poya", copiedFromId: skipId });
    expect(await recordsOf(third)).toMatchObject([
      { exceptionDate: day(8), reason: "Poya", copiedFromId: copy?.id },
      { exceptionDate: day(9) },
    ]);

    expect((await undoSkip(f, first, skipId, "Holiday moved")).status).toBe(200);

    for (const lease of [first, second, third]) {
      expect(await recordsOf(lease)).toMatchObject([
        undone("Holiday moved", f),
        { exceptionDate: day(9), voidedAt: null },
      ]);
    }
    expect(await askedAbout(f, third, day(8))).toBe(true);
    await ctx.cleanup();
  });

  it("from the middle: the next copy goes too, the original stays", async () => {
    const { ctx, f, first } = await setUp();
    await skipDay(f, first, day(8));
    const second = await changeDriver(ctx, f, first, day(1));
    const third = await changeDriver(ctx, f, second, day(6));
    const [copy] = await recordsOf(second);
    expect((await undoSkip(f, second, copy?.id ?? "")).status).toBe(200);
    expect(await recordsOf(third)).toMatchObject([undone("It ran", f)]);
    expect(await recordsOf(first)).toMatchObject([{ voidedAt: null }]);
    await ctx.cleanup();
  });

  it("a copy already undone is not touched again, nor a skip made since for the same day", async () => {
    const { ctx, f, first } = await setUp();
    const skipId = await skipDay(f, first, day(8));
    const second = await changeDriver(ctx, f, first, day(1));
    const [copy] = await recordsOf(second);
    expect((await undoSkip(f, second, copy?.id ?? "", "He can work")).status).toBe(200);
    await skipDay(f, second, day(8), "Vehicle at the garage");
    const before = await recordsOf(second);
    expect(before).toMatchObject([undone("He can work", f), { copiedFromId: null }]);

    expect((await undoSkip(f, first, skipId, "Entered by mistake")).status).toBe(200);
    expect(await recordsOf(second)).toEqual(before);
    expect(await askedAbout(f, second, day(8))).toBe(false);
    await ctx.cleanup();
  });

  it("a copy made before the link was kept stays skipped, and is undone where it is", async () => {
    const { ctx, f, first } = await setUp();
    const skipId = await skipDay(f, first, day(8));
    const second = await changeDriver(ctx, f, first, day(1));
    const [copy] = await recordsOf(second);
    const id = copy?.id ?? "";
    await db
      .update(schema.leaseDayException)
      .set({ copiedFromId: null })
      .where(eq(schema.leaseDayException.id, id));

    expect((await undoSkip(f, first, skipId)).status).toBe(200);
    expect(await recordsOf(second)).toMatchObject([{ voidedAt: null }]);
    expect((await undoSkip(f, second, id)).status).toBe(200);
    expect(await askedAbout(f, second, day(8))).toBe(true);
    await ctx.cleanup();
  });
});

describe.concurrent("GAP-337: the daily lease is locked before its skips are read", SLOW, () => {
  /** `run`'s statements that matter here, in the order they were sent. */
  async function sent(names: Record<string, string>, run: (watched: Writer) => Promise<unknown>) {
    const steps: string[] = [];
    const logQuery = (query: string, params: unknown[]) => {
      const lease = params.map((p) => names[String(p)]).find((name) => name !== undefined);
      if (query.includes("for no key update")) steps.push(`lock ${lease ?? "?"}`);
      else if (/^(update|insert)/.test(query)) steps.push("write");
      else if (/ from "lease_day_exception" where .*"copied_from_id" = /.test(query))
        steps.push("look for a copy");
    };
    const pool = new Pool({ connectionString: TEST_DATABASE_URL });
    try {
      await run(drizzle(pool, { schema, logger: { logQuery } }));
    } finally {
      await pool.end();
    }
    return steps;
  }

  it("an undo locks each lease before looking past it, the first to start first", async () => {
    const { ctx, f, first } = await setUp();
    const exceptionId = await skipDay(f, first, day(8));
    const second = await changeDriver(ctx, f, first, day(1));
    const third = await changeDriver(ctx, f, second, day(6));
    const steps = await sent({ [first]: "first", [second]: "second", [third]: "third" }, (w) =>
      voidLeaseDayException(w, {
        businessId: f.businessId,
        dailyLeaseId: first,
        exceptionId,
        reason: "It ran",
        userId: f.userId,
      }),
    );
    expect(steps).toEqual(
      ["first", "second", "third"].flatMap((l) => [`lock ${l}`, "write", "look for a copy"]),
    );
    await ctx.cleanup();
  });

  it("a skip locks its lease before it writes anything", async () => {
    const { ctx, f, first } = await setUp();
    const steps = await sent({ [first]: "first" }, (w) =>
      createLeaseDayException(w, {
        businessId: f.businessId,
        dailyLeaseId: first,
        exceptionDate: day(8),
        userId: f.userId,
      }),
    );
    // The reservation, the card, the skip.
    expect(steps).toEqual(["lock first", "write", "write", "write"]);
    await ctx.cleanup();
  });
});

describe.concurrent(
  "GAP-337: at the same moment as a driver change (two connections)",
  SLOW,
  () => {
    /** Until somebody is waiting for this transaction. Nobody can be on one connection, so not for ever. */
    async function somebodyWaits(tx: Tx) {
      for (let tries = 0; tries < 20; tries += 1) {
        const { rows } = await tx.execute(
          sql`SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))`,
        );
        if (rows.length > 0) return;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }

    /** Changes the driver, and has `other` begin before that is finished. */
    async function duringDriverChange<T>(
      ctx: TestContext,
      f: Fleet,
      dailyLeaseId: string,
      effectiveFrom: ReturnType<typeof day>,
      other: () => Promise<T>,
    ) {
      const newDriverId = await ctx.createDriver(f.businessId, { name: "Next Driver" });
      const { next, theirs } = await db.transaction(async (tx) => {
        const changed = await changeDailyLeaseDriver(tx as unknown as Writer, {
          businessId: f.businessId,
          dailyLeaseId,
          newDriverId,
          effectiveFrom,
          today: day(0),
          userId: f.userId,
        });
        const started = outcome(other);
        await Promise.race([started, somebodyWaits(tx)]);
        // Inside an object: returned by itself, it would be awaited before the commit.
        return { next: changed.id, theirs: { started } };
      });
      ctx.trackCreatedDailyLease(next);
      return { next, result: await theirs.started };
    }

    it("a skip waits, and is refused: the lease no longer has the day", async () => {
      const { ctx, f, first } = await setUp();
      const { result } = await duringDriverChange(ctx, f, first, day(1), () =>
        createLeaseDayException(db, {
          businessId: f.businessId,
          dailyLeaseId: first,
          exceptionDate: day(8),
          userId: f.userId,
        }),
      );
      expect(result).toMatchObject({ ok: false, err: { status: 400, code: "VALIDATION_ERROR" } });
      expect(await recordsOf(first)).toEqual([]);
      await ctx.cleanup();
    });

    it.each([
      ["the daily lease the skip was made on", false],
      ["a later one", true],
    ])("an undo reaches the copy being made, with the change on %s", async (_, onLater) => {
      const { ctx, f, first } = await setUp();
      const exceptionId = await skipDay(f, first, day(8));
      const changing = onLater ? await changeDriver(ctx, f, first, day(1)) : first;
      const { next, result } = await duringDriverChange(ctx, f, changing, day(6), () =>
        voidLeaseDayException(db, {
          businessId: f.businessId,
          dailyLeaseId: first,
          exceptionId,
          reason: "It ran",
          userId: f.userId,
        }),
      );
      expect(result).toMatchObject({ ok: true });
      for (const lease of [first, changing, next]) {
        expect(await recordsOf(lease)).toMatchObject([undone("It ran", f)]);
      }
      await ctx.cleanup();
    });
  },
);
