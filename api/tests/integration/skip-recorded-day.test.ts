import { and, eq, isNull } from "drizzle-orm";
import { newId, type BusinessDate } from "@fleetsettle/shared";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { leaseDayException, vehicleDayAllocation } from "../../src/db/schema.js";
import { insertLeaseDayExceptions } from "../../src/queries/dailyLease.js";
import { mintLinkedDriver, signAccessToken } from "../support/auth.js";
import { post } from "../support/client.js";
import {
  changeDriver,
  confirmPaid,
  day,
  didNotRun,
  fleet,
  idOf,
  liveCards,
  moneyOf,
  skipRecords,
  SLOW,
  startLease,
  type Fleet,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-341: a driver change dated back leaves a day that ran with the first
 * driver (F-4.7). It cannot be skipped on the next one's daily lease either.
 */
const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});

const MONTH = { periodStart: day(-15), periodEnd: day(20) };
const RECORDED = day(-2);

/** The first driver has the vehicle from day -6, day -2 is recorded for him, and the next one takes over from day -4. */
async function changedBackOver(answer: "ran" | "unpaid" | "did not run") {
  const ctx = new TestContext(db);
  const f = await fleet(db, ctx, MONTH);
  ctx.trackCreatedVehicle(f.vehicleId);
  const first = await startLease(db, ctx, f, day(-6), day(0));
  const res =
    answer === "did not run"
      ? await didNotRun(f, first, RECORDED)
      : answer === "ran"
        ? await confirmPaid(f, first, RECORDED)
        : await post("/api/day-record/confirm", f.token, {
            dailyLeaseId: first,
            businessDate: RECORDED,
            action: "something_else",
            earnedMinor: "500000",
            receivedMinor: "0",
          });
  if (res.status !== 201) throw new Error(`the day was refused: ${await res.text()}`);
  ctx.trackCreatedDayRecord(await idOf(res));
  return { ctx, f, first, next: await changeDriver(ctx, f, first, day(-4)) };
}

const skip = (f: Fleet, dailyLeaseId: string, exceptionDate: BusinessDate, token = f.token) =>
  post(`/api/daily-lease/${dailyLeaseId}/exception`, token, { exceptionDate });
const codeOf = async (res: Response) => {
  const body: { code: string } = await res.json();
  return body.code;
};
const reservations = (vehicleId: string) =>
  db
    .select({ date: vehicleDayAllocation.businessDate, sourceId: vehicleDayAllocation.sourceId })
    .from(vehicleDayAllocation)
    .where(
      and(eq(vehicleDayAllocation.vehicleId, vehicleId), isNull(vehicleDayAllocation.voidedAt)),
    )
    .orderBy(vehicleDayAllocation.businessDate);

describe.concurrent("GAP-341: skipping a day the vehicle ran for the driver before", SLOW, () => {
  it.each(["ran", "unpaid"] as const)(
    "%s: refused as a tap on it is, and nothing changes",
    async (answer) => {
      const { ctx, f, next } = await changedBackOver(answer);
      const before = [await moneyOf(db, f.businessId), await reservations(f.vehicleId)];

      const refused = await skip(f, next, RECORDED);
      expect(refused.status).toBe(409);
      expect(await codeOf(refused)).toBe("DAY_ALREADY_RECORDED");
      const tap = await confirmPaid(f, next, RECORDED);
      expect([tap.status, await codeOf(tap)]).toEqual([409, "DAY_ALREADY_RECORDED"]);

      expect(await skipRecords(db, next)).toEqual([]);
      expect([await moneyOf(db, f.businessId), await reservations(f.vehicleId)]).toEqual(before);
      // The days beside it are his to skip.
      expect((await skip(f, next, day(-3))).status).toBe(201);
      expect((await skip(f, next, day(-1))).status).toBe(201);
      await ctx.cleanup();
    },
  );

  it("did not run: the day still waits for the next driver, so it can be skipped", async () => {
    const { ctx, f, first, next } = await changedBackOver("did not run");
    expect((await skip(f, next, RECORDED)).status).toBe(201);
    expect((await liveCards(db, next)).map((c) => c.businessDate)).not.toContain(RECORDED);
    expect(await liveCards(db, first)).toContainEqual(
      expect.objectContaining({ businessDate: RECORDED, state: "did_not_run" }),
    );
    await ctx.cleanup();
  });

  it("his own recorded day keeps its own refusal", async () => {
    const { ctx, f, next } = await changedBackOver("ran");
    const own = await confirmPaid(f, next, day(-1));
    ctx.trackCreatedDayRecord(await idOf(own));
    const refused = await skip(f, next, day(-1));
    expect([refused.status, await codeOf(refused)]).toEqual([409, "LEASE_DAY_ALREADY_CONFIRMED"]);
    await ctx.cleanup();
  });

  it("another vehicle's recorded day does not count", async () => {
    const { ctx, f } = await changedBackOver("ran");
    const vehicleId = await ctx.createVehicle(f.businessId, { registration: "ZZ-LAST" });
    ctx.trackCreatedVehicle(vehicleId);
    const other = await startLease(db, ctx, { ...f, vehicleId }, day(-6), day(0));
    expect((await skip(f, other, RECORDED)).status).toBe(201);
    await ctx.cleanup();
  });

  it("a linked driver gets 403 and another business 404, recorded day or not", async () => {
    const { ctx, f, next } = await changedBackOver("ran");
    const otherCtx = new TestContext(db);
    const other = await fleet(db, otherCtx, MONTH);
    const linked = await mintLinkedDriver(db, ctx, f.driverId);
    const linkedToken = await signAccessToken(linked.asgardeoSub);
    for (const date of [RECORDED, day(-1)]) {
      expect((await skip(f, next, date, linkedToken)).status).toBe(403);
      expect((await skip(f, next, date, other.token)).status).toBe(404);
    }
    expect(await skipRecords(db, next)).toEqual([]);
    await otherCtx.cleanup();
    await ctx.cleanup();
  });
});

describe.concurrent("GAP-341: a driver change and a skip on a recorded day", SLOW, () => {
  /** A skip as it could be saved before this was refused, and one that is true. */
  async function withOldSkip(answer: "ran" | "did not run") {
    const made = await changedBackOver(answer);
    await insertLeaseDayExceptions(
      db,
      [RECORDED, day(-1)].map((exceptionDate) => ({
        id: newId(),
        businessId: made.f.businessId,
        dailyLeaseId: made.next,
        exceptionDate,
        reason: "Poya",
        createdBy: made.f.userId,
      })),
    );
    return made;
  }

  it("the change succeeds, and only the skip of a day nobody ran is carried", async () => {
    const { ctx, f, next } = await withOldSkip("ran");
    const third = await changeDriver(ctx, f, next, day(-3));
    expect(await skipRecords(db, third)).toMatchObject([
      { exceptionDate: day(-1), reason: "Poya" },
    ]);
    // The record left behind stays as it was, and the day asks for nothing.
    const left = await db
      .select()
      .from(leaseDayException)
      .where(eq(leaseDayException.dailyLeaseId, next));
    expect(left.map((r) => r.voidedAt)).toEqual([null, null]);
    expect((await liveCards(db, third)).map((c) => c.businessDate)).not.toContain(RECORDED);
    await ctx.cleanup();
  });

  it("a skip of a day the first driver did not run is carried", async () => {
    const { ctx, f, next } = await withOldSkip("did not run");
    const third = await changeDriver(ctx, f, next, day(-3));
    expect((await skipRecords(db, third)).map((r) => r.exceptionDate)).toEqual([RECORDED, day(-1)]);
    await ctx.cleanup();
  });
});
