import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { get } from "../support/client.js";
import {
  AROUND_TODAY,
  changeDriver,
  day,
  fleet,
  skipDay,
  SLOW,
  startLease,
  undoSkip,
  type Fleet,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-336: Home draws today's cards from `GET /api/daily-lease`, and adds up
 * the same rows as today's expected total. A day skipped is not in it.
 */
const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});

async function homeToday(f: Fleet) {
  const res = await get("/api/daily-lease", f.token);
  expect(res.status).toBe(200);
  const rows: { id: string; dailyLeaseAmountMinor: string }[] = await res.json();
  return {
    ids: rows.map((r) => r.id),
    expected: rows.reduce((sum, r) => sum + BigInt(r.dailyLeaseAmountMinor), 0n),
  };
}

describe.concurrent("GAP-336: a day skipped is neither offered nor expected on Home", SLOW, () => {
  it("only the vehicle skipped, only on that day, and only until it is undone", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const vehicleId = await ctx.createVehicle(f.businessId, { registration: "ZZ-LAST" });
    await ctx.setVehicleArrangement(vehicleId, "B", { effectiveFrom: "2025-01-01" });
    const bus = await startLease(db, ctx, f, day(-3), day(0));
    const car = await startLease(db, ctx, { ...f, vehicleId }, day(-3), day(0));
    const both = { ids: [bus, car], expected: 10_000_00n };

    await skipDay(f, bus, day(-1));
    await skipDay(f, bus, day(1));
    expect(await homeToday(f)).toEqual(both);

    const skipId = await skipDay(f, bus, day(0), "Temple festival");
    expect(await homeToday(f)).toEqual({ ids: [car], expected: 5_000_00n });

    expect((await undoSkip(f, bus, skipId)).status).toBe(200);
    expect(await homeToday(f)).toEqual(both);
    await ctx.cleanup();
  });

  it("a skip carried to the next driver counts the same", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const id = await startLease(db, ctx, f, day(-3), day(0));
    await skipDay(f, id, day(0));
    await changeDriver(ctx, f, id, day(-1));
    expect(await homeToday(f)).toEqual({ ids: [], expected: 0n });
    await ctx.cleanup();
  });
});
