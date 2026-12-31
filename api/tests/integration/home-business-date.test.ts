import type { BusinessDate } from "@fleetsettle/shared";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { writer } from "../../src/db/client.js";
import { get, post } from "../support/client.js";
import {
  bookTrip,
  fleet,
  homeToday,
  skipDay,
  SLOW,
  startLease,
  type Fleet,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-336/GAP-340: which day Home asks about is the business's date. At 18:31Z
 * it is already one minute into tomorrow in Colombo. The database server's own
 * date is the real one, so it is neither of the two days here.
 *
 * In a file of its own: the clock is set for everything that runs beside it.
 */
const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-07-14T18:31:00Z") });
});
afterEach(() => {
  vi.useRealTimers();
});

const START = "2026-07-10" as BusinessDate;
const UTC_DAY = "2026-07-14" as BusinessDate;
const BUSINESS_DAY = "2026-07-15" as BusinessDate;

it(
  "at 18:31Z it is the business's day that counts, for a skip, a trip and the pattern",
  SLOW,
  async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, { periodStart: "2026-07-01", periodEnd: "2026-07-31" });
    /** One vehicle each, named so that Home's order is the order they are made in. */
    const lease = async (registration: string, pattern?: "alternate", from = START) => {
      const vehicleId = await ctx.createVehicle(f.businessId, { registration });
      ctx.trackCreatedVehicle(vehicleId);
      const own: Fleet = { ...f, vehicleId };
      return { own, id: await startLease(db, ctx, own, from, BUSINESS_DAY, undefined, pattern) };
    };
    const skippedToday = await lease("A");
    await skipDay(skippedToday.own, skippedToday.id, BUSINESS_DAY);
    const skippedYesterday = await lease("B");
    await skipDay(skippedYesterday.own, skippedYesterday.id, UTC_DAY);
    const tripToday = await lease("C");
    await bookTrip(ctx, tripToday.own, BUSINESS_DAY);
    const tripYesterday = await lease("D");
    await bookTrip(ctx, tripYesterday.own, UTC_DAY);
    await lease("E", "alternate"); // runs on the 14th
    const runsToday = await lease("F", "alternate", "2026-07-11" as BusinessDate);

    expect(await homeToday(f)).toEqual({
      ids: [skippedYesterday.id, tripYesterday.id, runsToday.id],
      expected: 15_000_00n,
    });
    await ctx.cleanup();
  },
);

it(
  "GAP-315: at 18:31Z a daily lease is at the amount that begins on the business's new day",
  SLOW,
  async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, { periodStart: "2026-07-01", periodEnd: "2026-07-31" });
    ctx.trackCreatedVehicle(f.vehicleId);
    const id = await startLease(db, ctx, f, START, BUSINESS_DAY);
    const agreed = await post(`/api/daily-lease/${id}/rate`, f.token, {
      dailyLeaseAmountMinor: "600000",
      effectiveFrom: BUSINESS_DAY,
    });
    expect(agreed.status).toBe(201);
    const one = await get(`/api/daily-lease/${id}`, f.token);
    expect(await one.json()).toMatchObject({ dailyLeaseAmountMinor: "600000" });
    const history = await get(`/api/vehicle/${f.vehicleId}/daily-lease`, f.token);
    expect(await history.json()).toMatchObject([{ id, dailyLeaseAmountMinor: "600000" }]);
    await ctx.cleanup();
  },
);
