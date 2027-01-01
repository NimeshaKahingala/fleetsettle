import { weekdayOf, type Minor } from "@fleetsettle/shared";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { dayRecord, lease, obligation } from "../../src/db/schema.js";
import { startDailyLease } from "../../src/domain/dailyLease.js";
import { post } from "../support/client.js";
import {
  changeDriver,
  confirmPaid,
  day,
  daysBetween,
  didNotRun,
  fleet,
  idOf,
  liveCards,
  skipDay,
  SLOW,
  startLease as startDaily,
  type Fleet,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";
import { rentals, type RentalSetup } from "../support/rentals.js";

/**
 * GAP-396: a hold takes a daily lease's day off the calendar and leaves the day
 * with the daily lease (ST-5). A rental that wanted such a day looked only at
 * the calendar, found nothing, and charged a day whose money was the driver's.
 *
 * The daily lease ends before the vehicle moves to rentals, which is how one
 * vehicle comes to have both. The rental runs from day(-10) to day(-5) unless a
 * test says otherwise, and the month has been open since day(-20).
 */
const db = writer(TEST_DATABASE_URL);
const ctx = new TestContext(db);
afterAll(async () => {
  await ctx.cleanup();
  await db.$client.end();
}, 120_000);

const { daysOf, refused, rentalOf, holderOn } = rentals(db, ctx);
type Setup = Fleet & RentalSetup;

async function setUp(): Promise<Setup> {
  const f = await fleet(db, ctx, { periodStart: day(-20), periodEnd: day(300) });
  ctx.trackCreatedVehicle(f.vehicleId);
  const nimal = await ctx.createCustomer(f.businessId, { name: "Nimal Perera" });
  const kamala = await ctx.createCustomer(f.businessId, { name: "Kamala Silva" });
  const driverId = await ctx.createDriver(f.businessId, { name: "Sunil Fernando" });
  return { ...f, driverId, nimal, kamala };
}

/** The daily lease, every day from one date to another. */
const daily = (f: Setup, from: number, to: number) =>
  startDaily(db, ctx, f, day(from), day(0), day(to));

async function book(f: Setup, from: number, to: number, asHold: boolean) {
  const res = await post("/api/trip", f.token, {
    vehicleId: f.vehicleId,
    customerId: f.kamala,
    startDate: day(from),
    endDate: day(to),
    agreedAmountMinor: "0",
    asHold,
  });
  if (res.status !== 201) throw new Error(`the trip was refused: ${await res.text()}`);
  const id = await idOf(res);
  ctx.trackCreatedTrip(id);
  return id;
}
const hold = (f: Setup, from: number, to: number) => book(f, from, to, true);

/** From the day after its last daily lease ends, the vehicle is for rentals. */
async function moveToRentals(f: Setup, from: number) {
  const res = await post(`/api/vehicle/${f.vehicleId}/arrangement`, f.token, {
    arrangement: "A",
    effectiveFrom: day(from),
  });
  if (!res.ok) throw new Error(`the move was refused: ${await res.text()}`);
}

const tryRental = (f: Setup, from: number, to?: number) =>
  post("/api/lease", f.token, {
    ...rentalOf(f, f.nimal, to === undefined ? [day(from)] : [day(from), day(to)]),
    // eslint-disable-next-line no-restricted-syntax -- a day of the month, not money
    billingDay: Math.min(28, Number(day(from).slice(8))),
  });
async function rental(f: Setup, from = -10, to: number | undefined = -5) {
  const res = await tryRental(f, from, to);
  if (res.status !== 201) throw new Error(`the rental was refused: ${await res.text()}`);
  const id = await idOf(res);
  ctx.trackCreatedLease(id);
  return id;
}

const close = (f: Setup, id: string, on: number) =>
  post(`/api/lease/${id}/close`, f.token, { closingDate: day(on), finalPeriodMode: "days_used" });

async function paid(f: Setup, dailyLeaseId: string, on: number) {
  const res = await confirmPaid(f, dailyLeaseId, day(on));
  if (res.status !== 201) throw new Error(`the day was refused: ${await res.text()}`);
  ctx.trackCreatedDayRecord(await idOf(res));
}

async function notRun(f: Setup, dailyLeaseId: string, on: number) {
  const res = await didNotRun(f, dailyLeaseId, day(on));
  if (res.status !== 201) throw new Error(`the day was refused: ${await res.text()}`);
  ctx.trackCreatedDayRecord(await idOf(res));
}

const stored = async (id: string) =>
  (
    await db
      .select({ status: lease.status, endDate: lease.endDate })
      .from(lease)
      .where(eq(lease.id, id))
  )[0];
const dues = async (f: Setup) =>
  (
    await db
      .select({ source: obligation.sourceType, amount: obligation.amountMinor })
      .from(obligation)
      .where(and(eq(obligation.businessId, f.businessId), isNull(obligation.voidedAt)))
      .orderBy(asc(obligation.sourceType))
  ).map((due) => [due.source, due.amount]);

/** Refused for the driver, offering `latest`, which is then accepted though the day after it is not. */
async function closesNoLaterThan(f: Setup, id: string, latest: number, driver = "Sunil Fernando") {
  const body = await refused(await close(f, id, 0));
  expect(body.code).toBe("VEHICLE_DOUBLE_BOOKED");
  expect(body.error).toContain(`on a daily lease with ${driver} from`);
  expect(body.error).toContain(
    `not closed on ${day(0)}. Choose ${day(latest)} or earlier as the closing date`,
  );
  expect(body.details).toMatchObject({
    conflict: { sourceType: "daily_lease", holderLabel: driver },
  });
  expect(await stored(id)).toEqual({ status: "active", endDate: day(-5) });
  await refused(await close(f, id, latest + 1));
  const accepted = await close(f, id, latest);
  expect(accepted.status, await accepted.clone().text()).toBe(200);
}

describe("closing a rental late over a daily lease that is on hold", SLOW, () => {
  it.each([
    ["with no hold", undefined],
    ["all on hold", [-3, -1]],
    ["its first day on hold", [-3, -3]],
    ["its middle day on hold", [-2, -2]],
    ["all on hold, and days around it", [-4, 0]],
  ] as const)("is refused from the daily lease's first day, %s", async (_n, held) => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -3, -1);
    await moveToRentals(f, 0);
    if (held !== undefined) await hold(f, held[0], held[1]);
    await paid(f, dailyLeaseId, -2);
    const id = await rental(f);
    const before = { dues: await dues(f), days: await daysOf(f, id) };

    await refused(await close(f, id, 0));
    expect({ dues: await dues(f), days: await daysOf(f, id) }).toEqual(before);
    expect(before.dues).toEqual([
      ["billing_period", 7_000_000n],
      ["day_record", 5_000_00n],
    ]);
    await closesNoLaterThan(f, id, -3);
    expect((await liveCards(db, dailyLeaseId)).map((card) => card.state)).toEqual([
      "open",
      "ran_paid_full",
      "open",
    ]);
  });

  // Nobody has the days' money yet, so calling them off is the way to charge the customer for them.
  it("is refused over days nobody recorded, and accepted once they are skipped", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -3, -2);
    await hold(f, -3, -2);
    await moveToRentals(f, 0);
    const id = await rental(f);
    for (const [skip, offered] of [
      [-3, -3],
      [-2, -2],
    ] as const) {
      expect((await refused(await close(f, id, 0))).error).toContain(`Choose ${day(offered)} or`);
      await skipDay(f, dailyLeaseId, day(skip));
    }
    expect((await close(f, id, 0)).status).toBe(200);
    expect(await liveCards(db, dailyLeaseId)).toEqual([]);
  });

  // ⚑ Nothing is charged twice, and for a daily lease that has ended it is the one way out in the app.
  it("is accepted over days on hold once they are recorded as not run", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -3, -2);
    await hold(f, -3, -2);
    await moveToRentals(f, 0);
    const id = await rental(f);
    for (const on of [-3, -2]) {
      expect((await refused(await close(f, id, 0))).error).toContain(`Choose ${day(on)} or`);
      await notRun(f, dailyLeaseId, on);
    }
    expect((await close(f, id, 0)).status).toBe(200);
    expect((await dues(f)).map(([source]) => source)).toEqual(["billing_period"]);
  });

  it("is refused again once the hold is gone, though the days are recorded as not run", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -3, -2);
    const held = await hold(f, -3, -2);
    for (const on of [-3, -2]) await notRun(f, dailyLeaseId, on);
    await moveToRentals(f, 0);
    const id = await rental(f);
    expect((await post(`/api/trip/${held}/cancel`, f.token, {})).status).toBe(200);
    await closesNoLaterThan(f, id, -3);
  });

  it("offers the next driver's first day on hold, when the days of the one before are not run", async () => {
    const f = await setUp();
    const before = await daily(f, -4, -4);
    const kamal = await ctx.createDriver(f.businessId, { name: "Kamal Dias" });
    await daily({ ...f, driverId: kamal }, -3, -1);
    await hold(f, -4, -3);
    await notRun(f, before, -4);
    await moveToRentals(f, 0);
    await closesNoLaterThan(f, await rental(f), -3, "Kamal Dias");
  });

  it("is refused over a day on hold that only the driver before did not run", async () => {
    const f = await setUp();
    const before = await daily(f, -3, 0);
    await notRun(f, before, -2);
    const next = await changeDriver(ctx, f, before, day(-2));
    await hold(f, -2, -1);
    await skipDay(f, before, day(-3));
    await skipDay(f, next, day(-1));
    await moveToRentals(f, 1);
    await closesNoLaterThan(f, await rental(f), -2, "Next Driver");
  });

  it("names the daily lease whose day comes first, of two", async () => {
    const f = await setUp();
    await daily(f, -3, -3);
    const kamal = await ctx.createDriver(f.businessId, { name: "Kamal Dias" });
    await daily({ ...f, driverId: kamal }, -2, -1);
    await hold(f, -3, -3);
    await moveToRentals(f, 0);
    await closesNoLaterThan(f, await rental(f), -3);
  });

  it("offers the first day the daily lease operates on, when it is not every day", async () => {
    const f = await setUp();
    const { dailyLeaseId } = await startDailyLease(db, {
      businessId: f.businessId,
      vehicleId: f.vehicleId,
      driverId: f.driverId,
      patternType: "weekdays",
      patternWeekdays: [weekdayOf(day(-2))],
      effectiveFrom: day(-4),
      effectiveTo: day(-1),
      dailyLeaseAmountMinor: 5_000_00n as Minor,
      today: day(0),
      userId: f.userId,
    });
    ctx.trackCreatedDailyLease(dailyLeaseId);
    await hold(f, -4, -1);
    await moveToRentals(f, 0);
    await closesNoLaterThan(f, await rental(f), -2);
  });

  it("offers the first day that is not skipped, and is accepted when all are", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -3, -2);
    await skipDay(f, dailyLeaseId, day(-3));
    await hold(f, -4, -1);
    const all = await setUp();
    const skipped = await daily(all, -3, -2);
    for (const on of [-3, -2]) await skipDay(all, skipped, day(on));
    await hold(all, -4, -1);

    await moveToRentals(f, 0);
    await closesNoLaterThan(f, await rental(f), -2);
    await moveToRentals(all, 0);
    expect((await close(all, await rental(all), 0)).status).toBe(200);
  });

  it("is accepted over a hold on days the daily lease no longer has", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -14, 0);
    await hold(f, -4, -1);
    const ended = await post(`/api/daily-lease/${dailyLeaseId}/end`, f.token, {
      effectiveTo: day(-11),
    });
    expect(ended.status, await ended.clone().text()).toBe(200);
    await moveToRentals(f, 1);
    const id = await rental(f);
    expect((await close(f, id, 0)).status).toBe(200);
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-10), day(0)));
  });

  it("names a trip on its own days, and the driver again once it is cancelled", async () => {
    const f = await setUp();
    await daily(f, -3, -1);
    await hold(f, -3, -1);
    const trip = await book(f, -3, -2, false);
    await moveToRentals(f, 0);
    const id = await rental(f);
    expect((await refused(await close(f, id, 0))).details).toMatchObject({
      conflict: { sourceType: "trip", from: day(-3) },
    });
    expect((await post(`/api/trip/${trip}/cancel`, f.token, {})).status).toBe(200);
    await closesNoLaterThan(f, id, -3);
  });

  it("names the driver of a day on hold before a trip, not the trip", async () => {
    const f = await setUp();
    await daily(f, -3, -1);
    await hold(f, -3, -1);
    await book(f, -2, -1, false);
    await moveToRentals(f, 0);
    await closesNoLaterThan(f, await rental(f), -3);
  });

  it("is refused over days gone of a driver who has been archived since", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -6, -1);
    await hold(f, -3, -1);
    for (const on of [-6, -5, -4]) await skipDay(f, dailyLeaseId, day(on));
    const archived = await post(`/api/driver/${f.driverId}/archive`, f.token, { reason: "Left" });
    expect(archived.status, await archived.clone().text()).toBe(200);
    await moveToRentals(f, 0);
    await closesNoLaterThan(f, await rental(f), -3);
  });

  // No hold here. The next driver's every-second-day pattern misses the day, so the calendar has nothing for it.
  it.each([
    ["is refused over a recorded day the calendar does not show", false],
    ["is accepted when that record has been voided", true],
  ])("%s", async (_n, voided) => {
    const f = await setUp();
    const first = await startDaily(db, ctx, f, day(-6), day(0), day(0), "alternate");
    await paid(f, first, -2);
    const next = await changeDriver(ctx, f, first, day(-3));
    for (const on of [-3, -1]) await skipDay(f, next, day(on));
    for (const on of [-6, -4]) await skipDay(f, first, day(on));
    expect(await holderOn(f, day(-2))).toEqual([]);
    await moveToRentals(f, 1);
    const id = await rental(f);
    if (!voided) return closesNoLaterThan(f, id, -2);
    // Nothing in the app voids a recorded day, so by hand.
    await db
      .update(dayRecord)
      .set({
        voidedAt: sql`now()`,
        voidedReason: "Entered twice",
        voidedBy: f.userId,
      })
      .where(and(eq(dayRecord.dailyLeaseId, first), eq(dayRecord.businessDate, day(-2))));
    expect((await close(f, id, 0)).status).toBe(200);
  });

  it("goes by the days it adds, not by those a driver ran before the rental", async () => {
    const f = await setUp();
    await paid(f, await daily(f, -14, -12), -12);
    await moveToRentals(f, -11);
    const id = await rental(f);
    expect((await close(f, id, 0)).status).toBe(200);
  });
});

describe("extending a rental over a daily lease that is on hold", SLOW, () => {
  it.each([
    ["with no hold", undefined],
    ["all on hold", [3, 5]],
    ["its first day on hold", [3, 3]],
  ] as const)("is refused from the daily lease's first day, %s", async (_n, held) => {
    const f = await setUp();
    await daily(f, 3, 5);
    if (held !== undefined) await hold(f, held[0], held[1]);
    await moveToRentals(f, 6);
    const id = await rental(f, -10, 1);
    const incident = await idOf(
      await post("/api/incident", f.token, {
        vehicleId: f.vehicleId,
        leaseId: id,
        occurredOn: day(-4),
      }),
    );
    ctx.trackCreatedIncident(incident);
    const extend = (days: number) =>
      post(`/api/incident/${incident}/off-road`, f.token, {
        offRoadFrom: day(-4),
        offRoadTo: day(-5 + days),
        rentTreatment: "extend",
      });
    for (const days of [2, 4]) {
      expect((await refused(await extend(days))).error).toContain(
        `daily lease with Sunil Fernando from ${day(3)} to ${day(5)}, so the rental was not ` +
          `extended to ${day(1 + days)} and nothing was recorded`,
      );
    }
    expect(await stored(id)).toEqual({ status: "active", endDate: day(1) });
    expect((await extend(1)).status).toBe(200);
    expect(await stored(id)).toEqual({ status: "active", endDate: day(2) });
  });
});

describe("starting a rental over a daily lease that is on hold", SLOW, () => {
  it.each([
    ["with no hold", undefined, 10],
    ["all on hold", [3, 5], 10],
    ["all on hold, with no last day", [3, 5], undefined],
    ["its first day on hold", [3, 3], 3],
  ] as const)("is refused and names the driver, %s", async (_n, held, to) => {
    const f = await setUp();
    await daily(f, 3, 5);
    if (held !== undefined) await hold(f, held[0], held[1]);
    await moveToRentals(f, 6);
    const body = await refused(await tryRental(f, 1, to));
    expect(body.error).toBe(
      `This vehicle is on a daily lease with Sunil Fernando from ${day(3)} to ${day(5)}, so the ` +
        "rental was not started. Choose other dates, or end the daily lease first",
    );
    expect(await dues(f)).toEqual([]);
    await rental(f, 1, 2);
  });

  it("names the one on hold, not a later one the calendar refused for", async () => {
    const f = await setUp();
    await daily(f, 3, 4);
    await hold(f, 3, 4);
    const kamal = await ctx.createDriver(f.businessId, { name: "Kamal Dias" });
    await daily({ ...f, driverId: kamal }, 5, 6);
    await moveToRentals(f, 7);
    expect((await refused(await tryRental(f, 1, 10))).details).toMatchObject({
      conflict: { holderLabel: "Sunil Fernando" },
    });
  });

  it("is accepted over a hold on days either side of the daily lease", async () => {
    const f = await setUp();
    await daily(f, 3, 5);
    await moveToRentals(f, 6);
    await hold(f, 1, 8);
    for (const [from, to] of [
      [1, 2],
      [6, 8],
    ] as const) {
      const id = await rental(f, from, to);
      expect(await daysOf(f, id)).toEqual(daysBetween(day(from), day(to)));
    }
  });

  it("is accepted over days on hold still to come of a driver who has been archived", async () => {
    const f = await setUp();
    await daily(f, 0, 2);
    await hold(f, 0, 2);
    const archived = await post(`/api/driver/${f.driverId}/archive`, f.token, { reason: "Left" });
    expect(archived.status, await archived.clone().text()).toBe(200);
    await moveToRentals(f, 3);
    const id = await rental(f, 0, 4);
    expect(await daysOf(f, id)).toEqual(daysBetween(day(0), day(4)));
  });

  // The day is the closed rental's last one, so the daily lease was never given it, and it goes to whoever comes next (W-46).
  it("is accepted on the last day of a closed rental, though that day is on hold and a daily lease covers it", async () => {
    const f = await setUp();
    await daily(f, -5, -5);
    await hold(f, -5, -5);
    await moveToRentals(f, 0);
    const before = await rental(f, -10, -6);
    expect((await close(f, before, -5)).status).toBe(200);
    expect((await post(`/api/lease/${before}/close-out`, f.token)).status).toBe(200);
    await rental(f, -5, -5);
  });
});
