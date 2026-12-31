import type { BusinessDate } from "@fleetsettle/shared";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { listDailyLeasesForVehicle } from "../../src/queries/dailyLease.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { get, post } from "../support/client.js";
import { changeDriver, day, fleet, SLOW, startLease, type Fleet } from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-315, F-4.3: the daily lease amount shown is the one in force on the
 * business's today, or on the last day of a daily lease that has ended. The
 * newest one agreed may not have begun, or never applied at all. Home's own
 * list is in daily-lease-last-day.test.ts.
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
/** Every daily lease here starts at 500000. */
async function agree(f: Fleet, id: string, dailyLeaseAmountMinor: string, from: BusinessDate) {
  const body = { dailyLeaseAmountMinor, effectiveFrom: from };
  const res = await post(`/api/daily-lease/${id}/rate`, f.token, body);
  expect(res.status).toBe(201);
}

interface Shown {
  id: string;
  dailyLeaseAmountMinor: string;
  amounts: { dailyLeaseAmountMinor: string; effectiveFrom: string; effectiveTo: string | null }[];
}
async function history(f: Fleet): Promise<Shown[]> {
  const res = await get(`/api/vehicle/${f.vehicleId}/daily-lease`, f.token);
  expect(res.status).toBe(200);
  return res.json();
}
/** What both reads say the daily lease is at. They must agree. */
async function shown(f: Fleet, id: string) {
  const one = await get(`/api/daily-lease/${id}`, f.token);
  expect(one.status).toBe(200);
  const body: Shown = await one.json();
  const row = (await history(f)).find((r) => r.id === id);
  expect(row?.dailyLeaseAmountMinor).toBe(body.dailyLeaseAmountMinor);
  return { now: body.dailyLeaseAmountMinor, amounts: row?.amounts };
}
const amount = (
  dailyLeaseAmountMinor: string,
  effectiveFrom: string,
  effectiveTo: string | null,
) => ({ dailyLeaseAmountMinor, effectiveFrom, effectiveTo });

describe.concurrent("GAP-315: the amount in force, not the newest agreed", SLOW, () => {
  it("one agreed from tomorrow is not the amount yet, and is given with its date", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0));
    await agree(f, id, "600000", day(1));
    await agree(f, id, "700000", day(5));
    expect(await shown(f, id)).toEqual({
      now: "500000",
      amounts: [
        amount("500000", day(-3), day(0)),
        amount("600000", day(1), day(4)),
        amount("700000", day(5), null),
      ],
    });
    await ctx.cleanup();
  });

  it("one agreed from today is", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0));
    await agree(f, id, "600000", day(0));
    expect((await shown(f, id)).now).toBe("600000");
    await ctx.cleanup();
  });

  it("the vehicle was moved to rental before a later amount began: that amount is nowhere", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0));
    await agree(f, id, "600000", day(3));
    const body = { arrangement: "A", effectiveFrom: day(1) };
    expect((await post(`/api/vehicle/${f.vehicleId}/arrangement`, f.token, body)).status).toBe(201);
    const { now, amounts } = await shown(f, id);
    expect(now).toBe("500000");
    expect(amounts?.map((a) => a.dailyLeaseAmountMinor)).toEqual(["500000"]);
    await ctx.cleanup();
  });

  it("one that has ended is at its last day's amount, though today is after another began", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-9), day(0));
    await agree(f, id, "600000", day(-6));
    await agree(f, id, "700000", day(-2));
    const end = await post(`/api/daily-lease/${id}/end`, f.token, { effectiveTo: day(-4) });
    expect(end.status).toBe(200);
    // The answer to the change itself, too.
    expect(await end.json()).toMatchObject({ dailyLeaseAmountMinor: "600000" });
    expect((await shown(f, id)).now).toBe("600000");
    await ctx.cleanup();
  });

  it("one that has not begun is at its first day's amount", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(2), day(0));
    await agree(f, id, "600000", day(6));
    expect((await shown(f, id)).now).toBe("500000");
    await ctx.cleanup();
  });

  it("a driver change answers with the amount the next daily lease is at, and each keeps its own", async () => {
    const { ctx, f } = await setUp();
    const first = await startLease(db, ctx, f, day(-6), day(0));
    await agree(f, first, "600000", day(-1));
    await agree(f, first, "700000", day(4));
    const next = await ctx.createDriver(f.businessId, { name: "Next Driver" });
    const changed = await post(`/api/daily-lease/${first}/change-driver`, f.token, {
      driverId: next,
      effectiveFrom: day(-3),
    });
    expect(changed.status).toBe(201);
    const body: Shown = await changed.json();
    ctx.trackCreatedDailyLease(body.id);
    expect(body.dailyLeaseAmountMinor).toBe("600000");
    expect((await shown(f, body.id)).now).toBe("600000");
    expect((await shown(f, first)).now).toBe("500000");
    await ctx.cleanup();
  });

  it("a date no later than the newest one agreed is refused, naming that date", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0));
    await agree(f, id, "600000", day(3));
    const res = await post(`/api/daily-lease/${id}/rate`, f.token, {
      dailyLeaseAmountMinor: "700000",
      effectiveFrom: day(1),
    });
    expect(res.status).toBe(400);
    const { error }: { error: string } = await res.json();
    expect(error).toContain(day(3));
    expect((await shown(f, id)).amounts).toHaveLength(2);
    await ctx.cleanup();
  });

  it("another business gets 404 for both reads, and a linked driver 403", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0));
    const elsewhere = await ctx.createBusiness();
    const { asgardeoSub } = await mintUser(db, ctx, elsewhere, "owner");
    const linked = await mintLinkedDriver(db, ctx, f.driverId);
    const tokens = [
      [await signAccessToken(asgardeoSub), 404],
      [await signAccessToken(linked.asgardeoSub), 403],
    ] as const;
    for (const [token, status] of tokens) {
      for (const path of [`/api/daily-lease/${id}`, `/api/vehicle/${f.vehicleId}/daily-lease`]) {
        expect((await get(path, token)).status).toBe(status);
      }
    }
    await ctx.cleanup();
  });
});

describe("GAP-315: the day asked about is the one the server is told", SLOW, () => {
  it("each date gives its own amount, whatever the clock says", async () => {
    const { ctx, f } = await setUp();
    const id = await startLease(db, ctx, f, day(-3), day(0));
    await agree(f, id, "600000", day(3));
    const next = await changeDriver(ctx, f, id, day(6));
    const at = async (date: BusinessDate) =>
      (await listDailyLeasesForVehicle(db, f.businessId, f.vehicleId, date)).map((r) => [
        r.id,
        r.dailyLeaseAmountMinor,
      ]);
    expect(await at(day(2))).toEqual([
      [next, 600000n],
      [id, 500000n],
    ]);
    for (const date of [day(3), day(5), day(6), day(400)]) {
      expect(await at(date)).toEqual([
        [next, 600000n],
        [id, 600000n],
      ]);
    }
    await ctx.cleanup();
  });
});
