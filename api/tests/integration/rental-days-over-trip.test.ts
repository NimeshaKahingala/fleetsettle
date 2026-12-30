import { split, type BusinessDate, type Minor } from "@fleetsettle/shared";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer, type Tx, type Writer } from "../../src/db/client.js";
import {
  adjustment,
  billingPeriod,
  incident,
  lease,
  leaseExtension,
  obligation,
} from "../../src/db/schema.js";
import { recordOffRoad } from "../../src/domain/incident.js";
import { closeLease } from "../../src/domain/lease-closure.js";
import { mintUser, signAccessToken } from "../support/auth.js";
import { bearer, post, request } from "../support/client.js";
import { outcome } from "../support/concurrency.js";
import { day, daysBetween, idOf, SLOW } from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";
import { rentals, type RentalSetup } from "../support/rentals.js";

/**
 * GAP-346/GAP-320: a rental whose last day moves later over a booked trip would
 * charge those days as rent and as the trip's fare. GAP-348: no refusal of a
 * trip suggests a date that is refused too.
 *
 * `setup` opens the month on day(-20), the rent is 70,000 a month and the fare
 * 7,000.
 */
const db = writer(TEST_DATABASE_URL);
const ctx = new TestContext(db);
afterAll(async () => {
  await ctx.cleanup();
  await db.$client.end();
}, 120_000);

const { bookTrip, daysOf, holderOn, refused, rentalOf, setup, start } = rentals(db, ctx);
const RENT = 7_000_000n;
const FARE = 700_000n;

/** Billed from its own first day, so its first month covers the closing dates used here. */
async function rentalFrom(f: RentalSetup, from: BusinessDate, to?: BusinessDate) {
  const res = await post("/api/lease", f.token, {
    ...rentalOf(f, f.nimal, to === undefined ? [from] : [from, to]),
    // eslint-disable-next-line no-restricted-syntax -- a day of the month, not money
    billingDay: Math.min(28, Number(from.slice(8))),
  });
  if (res.status !== 201) throw new Error(`the rental was refused: ${await res.text()}`);
  const id = await idOf(res);
  ctx.trackCreatedLease(id);
  return id;
}

const tryTrip = (f: RentalSetup, startDate: BusinessDate, endDate: BusinessDate, asHold = false) =>
  post("/api/trip", f.token, {
    vehicleId: f.vehicleId,
    customerId: f.kamala,
    startDate,
    endDate,
    destination: "Kandy",
    agreedAmountMinor: FARE.toString(),
    asHold,
  });
async function trip(f: RentalSetup, from: number, to: number, asHold = false) {
  const res = await tryTrip(f, day(from), day(to), asHold);
  if (res.status !== 201) throw new Error(`the trip was refused: ${await res.text()}`);
  const id = await idOf(res);
  ctx.trackCreatedTrip(id);
  return id;
}

const close = (
  f: RentalSetup,
  id: string,
  closingDate: BusinessDate,
  how: Record<string, unknown> = { finalPeriodMode: "days_used" },
) => post(`/api/lease/${id}/close`, f.token, { closingDate, ...how });
const closeOut = (f: RentalSetup, id: string) => post(`/api/lease/${id}/close-out`, f.token);

/** What is due for rent, oldest month first, and for trips. */
async function dues(f: RentalSetup) {
  const rows = await db
    .select({ source: obligation.sourceType, amount: obligation.amountMinor })
    .from(obligation)
    .where(and(eq(obligation.businessId, f.businessId), isNull(obligation.voidedAt)))
    .orderBy(asc(obligation.dueOn));
  const of = (source: string) => rows.filter((r) => r.source === source).map((r) => r.amount);
  return { rent: of("billing_period"), fares: of("trip") };
}

/** The months billed: a late close must not have shortened or lengthened one it refused. */
const months = (id: string) =>
  db
    .select({
      from: billingPeriod.periodStart,
      days: billingPeriod.daysCount,
      allowanceKm: billingPeriod.allowanceKm,
    })
    .from(billingPeriod)
    .where(eq(billingPeriod.leaseId, id))
    .orderBy(asc(billingPeriod.seq));

async function monthDays(id: string, index = 0): Promise<number> {
  const month = (await months(id))[index];
  if (month?.days == null) throw new Error("that month was not billed");
  return month.days;
}

function share(amount: bigint, daysUsed: number, daysInMonth: number): bigint {
  const [part] = split(amount as Minor, [BigInt(daysUsed), BigInt(daysInMonth - daysUsed)]);
  return part as bigint;
}
const rentFor = (daysUsed: number, daysInMonth: number) => share(RENT, daysUsed, daysInMonth);

async function stored(id: string) {
  const [row] = await db
    .select({ status: lease.status, endDate: lease.endDate })
    .from(lease)
    .where(eq(lease.id, id));
  return row;
}

/** An incident on the rental, and what to do about the rent for `days` days off the road from day(-4). */
async function offRoad(f: RentalSetup, leaseId: string) {
  const res = await post("/api/incident", f.token, {
    vehicleId: f.vehicleId,
    leaseId,
    occurredOn: day(-4),
  });
  const id = await idOf(res);
  ctx.trackCreatedIncident(id);
  const record = (days: number, rentTreatment = "extend") =>
    post(`/api/incident/${id}/off-road`, f.token, {
      offRoadFrom: day(-4),
      offRoadTo: day(-5 + days),
      rentTreatment,
    });
  const recorded = async () => {
    const [row] = await db
      .select({ from: incident.offRoadFrom, treatment: incident.rentTreatment })
      .from(incident)
      .where(eq(incident.id, id));
    const extensions = await db
      .select({ days: leaseExtension.daysAdded })
      .from(leaseExtension)
      .where(eq(leaseExtension.leaseId, leaseId));
    return { ...row, extensions: extensions.map((e) => e.days) };
  };
  return { id, record, recorded };
}

describe("closing a rental after its agreed last day", SLOW, () => {
  it.each([
    ["the days used", { finalPeriodMode: "days_used" }],
    ["the full month", { finalPeriodMode: "full" }],
    ["an agreed amount", { finalPeriodMode: "agreed", agreedAmountMinor: "7500000" }],
  ])("is refused over a booked trip, charging %s, and nothing changes", async (_n, how) => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(-5));
    await trip(f, -4, -3);
    const before = { months: await months(id), days: await daysOf(f, id) };

    const body = await refused(
      await close(f, id, day(-1), {
        ...how,
        closingOdometerKm: 9000,
        odometerSource: "at_return",
      }),
    );
    expect(body.code).toBe("VEHICLE_DOUBLE_BOOKED");
    expect(body.error).toBe(
      `This vehicle has a trip from ${day(-4)} to ${day(-3)} for Kamala Silva, so the rental was ` +
        `not closed on ${day(-1)}. Choose ${day(-4)} or earlier as the closing date, or cancel ` +
        "the trip first",
    );
    expect(body.details).toEqual({
      conflict: {
        sourceType: "trip",
        from: day(-4),
        to: day(-3),
        holderLabel: "Kamala Silva",
        destination: "Kandy",
      },
      nextFreeFrom: null,
    });
    expect(await stored(id)).toEqual({ status: "active", endDate: day(-5) });
    expect(await dues(f)).toEqual({ rent: [RENT], fares: [FARE] });
    expect({ months: await months(id), days: await daysOf(f, id) }).toEqual(before);
    // The day after the trip's first is refused as well, so the date it names is the latest.
    await refused(await close(f, id, day(-3), how));

    // W-46: the date it names is taken, and the trip keeps that day.
    expect((await close(f, id, day(-4))).status).toBe(200);
    expect((await closeOut(f, id)).status).toBe(200);
    expect(await dues(f)).toEqual({
      rent: [rentFor(7, before.months[0]?.days ?? 0)],
      fares: [FARE],
    });
    expect((await months(id)).map((m) => [m.days, m.allowanceKm])).toEqual([[7, 700]]);
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-10), day(-5)));
  });

  it("is refused in a second month already billed, and the date it names is accepted", async () => {
    const f = await setup();
    // The second month starts from 8 to 5 days ago, by the length of the first.
    const id = await rentalFrom(f, day(-36), day(-10));
    await trip(f, -4, -3);
    expect((await post(`/api/lease/${id}/billing-period`, f.token)).status).toBe(201);
    expect((await refused(await close(f, id, day(-1)))).error).toContain(`Choose ${day(-4)} or`);
    expect(await dues(f)).toEqual({ rent: [RENT, RENT], fares: [FARE] });

    const second = await monthDays(id, 1);
    expect((await close(f, id, day(-4))).status).toBe(200);
    const used = await monthDays(id, 1);
    expect(used).toBeLessThan(6);
    expect(await dues(f)).toEqual({ rent: [RENT, rentFor(used, second)], fares: [FARE] });
  });

  it("says nothing of cancelling a trip that is closed", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(-5));
    const taken = await trip(f, -4, -3);
    const closed = await post(`/api/trip/${taken}/close`, f.token, {
      closingDate: day(-3),
    });
    expect(closed.status, await closed.clone().text()).toBe(200);
    const { error } = await refused(await close(f, id, day(-1)));
    expect(error).toMatch(new RegExp(`Choose ${day(-4)} or earlier as the closing date$`, "u"));
  });

  it.each([
    ["on the agreed last day", [-4, -3], -5, 6],
    ["early", [-4, -3], -7, 4],
    ["after it, before the trip", [-2, -1], -4, 7],
    ["on the trip's first day", [-2, -1], -2, 9],
    ["with the trip still ahead", [5, 6], 0, 11],
  ] as const)("is accepted %s", async (_n, [from, to], on, used) => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(-5));
    const taken = await trip(f, from, to);
    const whole = await monthDays(id);
    expect((await close(f, id, day(on))).status).toBe(200);
    expect((await closeOut(f, id)).status).toBe(200);
    expect(await dues(f)).toEqual({ rent: [rentFor(used, whole)], fares: [FARE] });
    expect(await daysOf(f, taken)).toEqual(daysBetween(day(from), day(to)));
    expect(await daysOf(f, id)).toEqual(
      daysBetween(day(-10), day(on)).filter((d) => d < day(from)),
    );
  });

  it("is accepted over a hold, which is then not confirmed", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(-5));
    const held = await trip(f, -4, -3, true);
    const whole = await monthDays(id);
    expect((await close(f, id, day(-1))).status).toBe(200);
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-10), day(-1)));
    await refused(await post(`/api/trip/${held}/confirm`, f.token, {}));
    expect(await dues(f)).toEqual({ rent: [rentFor(10, whole)], fares: [] });
  });

  it("is accepted over a cancelled trip, and when the trip is on another vehicle", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(-5));
    const cancelled = await trip(f, -4, -3);
    expect((await post(`/api/trip/${cancelled}/cancel`, f.token, {})).status).toBe(200);
    const vehicleId = await ctx.createVehicle(f.businessId, { registration: "OTHER-1" });
    await ctx.setVehicleArrangement(vehicleId, "A", { effectiveFrom: "2025-01-01" });
    await trip({ ...f, vehicleId }, -4, -3);
    const whole = await monthDays(id);
    expect((await close(f, id, day(-1))).status).toBe(200);
    expect(await dues(f)).toEqual({ rent: [rentFor(10, whole)], fares: [FARE] });
  });

  it("an open-ended rental adds no days, so it closes as before", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10));
    const whole = await monthDays(id);
    expect((await close(f, id, day(-1))).status).toBe(200);
    expect((await closeOut(f, id)).status).toBe(200);
    expect(await dues(f)).toEqual({ rent: [rentFor(10, whole)], fares: [] });
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-10), day(-1)));
  });

  // Entered before this was refused: the rental's last day is already inside the trip.
  it.each([
    ["on its last day", -3, 200],
    ["before the trip", -6, 200],
    ["on the next day, which it hands over", -2, 200],
    ["later, over more of the trip", -1, 409],
  ])("one that already overlaps a trip closes %s: %s", async (_n, on, status) => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(-5));
    await trip(f, -4, -2);
    await db
      .update(lease)
      .set({ endDate: day(-3) })
      .where(eq(lease.id, id));
    const res = await close(f, id, day(on));
    expect(res.status).toBe(status);
    if (status === 409) expect((await refused(res)).error).toContain(`Choose ${day(-2)} or`);
  });

  // ⚑ Refused like a trip: those days are charged to a driver already.
  it("is refused over a daily lease's days, and names the driver", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(-5));
    const driverId = await ctx.createDriver(f.businessId, { name: "Sunil Fernando" });
    const daily = await ctx.createDailyLease(f.businessId, f.vehicleId, driverId, {
      effectiveFrom: day(-3),
    });
    await ctx.createVehicleDayAllocation(f.businessId, f.vehicleId, day(-3), "B", daily);
    const body = await refused(await close(f, id, day(-1)));
    expect(body.details).toMatchObject({ conflict: { holderLabel: "Sunil Fernando" } });
    expect(body.error).toContain(`Choose ${day(-3)} or earlier as the closing date, or end the`);
    expect((await close(f, id, day(-3))).status).toBe(200);
  });

  it("is 404 for another business, which is told nothing of the trip", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(-5));
    await trip(f, -4, -3);
    const stranger = await mintUser(db, ctx, await ctx.createBusiness(), "owner");
    const res = await close(
      { ...f, token: await signAccessToken(stranger.asgardeoSub) },
      id,
      day(-1),
    );
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("Kamala");
  });
});

// One connection runs these one after the other, so only a real Postgres proves the lock.
it.each(["booking a trip", "confirming a hold"])(
  "of a late close and %s at the same moment, exactly one is accepted",
  SLOW,
  async (what) => {
    for (let round = 0; round < 3; round += 1) {
      const f = await setup();
      const id = await rentalFrom(f, day(-10), day(-5));
      const held = what === "confirming a hold" ? await trip(f, -4, -3, true) : undefined;
      const [closed, booked] = await Promise.all([
        close(f, id, day(-1)),
        held === undefined
          ? tryTrip(f, day(-4), day(-3))
          : post(`/api/trip/${held}/confirm`, f.token, {}),
      ]);
      if (booked.status === 201) ctx.trackCreatedTrip(await idOf(booked));
      expect([closed.ok, booked.ok].filter(Boolean)).toHaveLength(1);
      expect([closed.status, booked.status]).toContain(409);
      expect((await dues(f)).fares).toEqual(booked.ok ? [FARE] : []);
    }
  },
);

describe("the calendar after a late close", SLOW, () => {
  it("shows the added days as the rental's, and the handover day goes to the next one", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(-5));
    expect((await close(f, id, day(-1))).status).toBe(200);
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-10), day(-1)));
    expect((await closeOut(f, id)).status).toBe(200);
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-10), day(-1)));

    const body = await refused(await tryTrip(f, day(-3), day(-2)));
    expect(body.details).toMatchObject({
      conflict: { sourceType: "lease", to: day(-1), holderLabel: "Nimal Perera" },
      nextFreeFrom: day(-1),
    });
    const next = await trip(f, -1, 0);
    expect(await holderOn(f, day(-1))).toEqual([next]);
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-10), day(-2)));
  });

  it("writes no day of a month that was not open when it was closed", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-30), day(-25));
    expect(await daysOf(f, id)).toEqual([]);
    expect((await close(f, id, day(-18))).status).toBe(200);
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-20), day(-18)));
  });

  it("leaves the last day to a rental that starts on it", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-15), day(-10));
    const next = await start(f, f.kamala, day(-5), day(-2));
    expect((await close(f, id, day(-5))).status).toBe(200);
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-15), day(-6)));
    expect(await daysOf(f, next)).toEqual(daysBetween(day(-5), day(-2)));
  });

  it("takes days still reserved for a rental that is being closed and no longer has them", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-15), day(-10));
    const mistake = await rentalFrom(f, day(-9), day(-2));
    expect((await close(f, mistake, day(-9))).status).toBe(200);
    expect((await close(f, id, day(-5))).status).toBe(200);
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-15), day(-5)));
    expect((await closeOut(f, mistake)).status).toBe(200);
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-15), day(-5)));
  });
});

describe("extending a rental for the days it was off the road", SLOW, () => {
  it("is refused over a booked trip, nothing is recorded, and the days can be credited", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(1));
    await trip(f, 3, 5);
    const { record, recorded } = await offRoad(f, id);
    const before = await daysOf(f, id);

    const body = await refused(await record(4));
    expect(body.code).toBe("VEHICLE_DOUBLE_BOOKED");
    expect(body.error).toBe(
      `This vehicle has a trip from ${day(3)} to ${day(5)} for Kamala Silva, so the rental was ` +
        `not extended to ${day(5)} and nothing was recorded. Credit the days instead, or cancel ` +
        "the trip first",
    );
    expect(body.details).toMatchObject({ conflict: { sourceType: "trip", from: day(3) } });
    expect(await recorded()).toEqual({ from: null, treatment: null, extensions: [] });
    expect(await stored(id)).toEqual({ status: "active", endDate: day(1) });
    expect(await daysOf(f, id)).toEqual(before);
    expect(await dues(f)).toEqual({ rent: [RENT], fares: [FARE] });

    const whole = await monthDays(id);
    expect((await record(4, "credit_days")).status).toBe(200);
    expect(await dues(f)).toEqual({ rent: [RENT - rentFor(4, whole)], fares: [FARE] });
  });

  // ⚑ A running rental keeps its last day against a trip (GAP-334), so this differs from a close.
  it("may end the day before a trip starts, not on the day it starts", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(1));
    const taken = await trip(f, 3, 5);
    const { record, recorded } = await offRoad(f, id);
    // The check's own words: the calendar would refuse too, without naming the trip.
    expect((await refused(await record(2))).error).toContain(
      `has a trip from ${day(3)} to ${day(5)} for Kamala Silva, so the rental was not extended ` +
        `to ${day(3)} and nothing was recorded`,
    );
    expect((await record(1)).status).toBe(200);
    expect(await stored(id)).toEqual({ status: "active", endDate: day(2) });
    expect((await recorded()).extensions).toEqual([1]);
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-10), day(2)));
    expect(await daysOf(f, taken)).toEqual(daysBetween(day(3), day(5)));
    expect(await dues(f)).toEqual({ rent: [RENT], fares: [FARE] });
  });

  it("is refused over a trip further ahead than the calendar holds a rental", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(100));
    await trip(f, 102, 103);
    const { record } = await offRoad(f, id);
    // Onto the trip's first day, and past it. The calendar has no day of the rental there to refuse with.
    for (const days of [2, 3]) {
      expect((await refused(await record(days))).error).toContain(
        `for Kamala Silva, so the rental was not extended to ${day(100 + days)} and nothing`,
      );
    }
    expect(await stored(id)).toEqual({ status: "active", endDate: day(100) });
    expect((await record(1)).status).toBe(200);
  });

  it("may end on the day the next rental starts, which stays the next one's", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(1));
    const next = await start(f, f.kamala, day(3), day(6));
    const { record } = await offRoad(f, id);
    expect((await record(2)).status).toBe(200);
    expect(await stored(id)).toEqual({ status: "active", endDate: day(3) });
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-10), day(2)));
    expect(await daysOf(f, next)).toEqual(daysBetween(day(3), day(6)));
  });

  it("of one day may be given one more, unless a trip has it", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(1), day(1));
    const taken = await trip(f, 2, 2);
    const { record } = await offRoad(f, id);
    await refused(await record(1));
    expect((await post(`/api/trip/${taken}/cancel`, f.token, {})).status).toBe(200);
    expect((await record(1)).status).toBe(200);
    expect(await daysOf(f, id)).toEqual([day(1), day(2)]);
  });

  it("goes over a hold and a cancelled trip", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(1));
    await trip(f, 2, 3, true);
    const cancelled = await trip(f, 4, 5);
    expect((await post(`/api/trip/${cancelled}/cancel`, f.token, {})).status).toBe(200);
    const { record } = await offRoad(f, id);
    expect((await record(4)).status).toBe(200);
    expect(await stored(id)).toEqual({ status: "active", endDate: day(5) });
    expect(await daysOf(f, id)).toEqual(daysBetween(day(-10), day(5)));
  });
});

it("renewing a rental does not move its last day, whatever is sent", SLOW, async () => {
  const f = await setup();
  const id = await rentalFrom(f, day(-10), day(1));
  await trip(f, 3, 5);
  const res = await request(`/api/lease/${id}/renew`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...bearer(f.token).headers },
    body: JSON.stringify({ rentAmountMinor: "8000000", endDate: day(10) }),
  });
  expect(res.status).toBe(200);
  expect(await stored(id)).toEqual({ status: "active", endDate: day(1) });
  expect(await dues(f)).toEqual({ rent: [RENT], fares: [FARE] });
});

describe("the date a refused trip suggests (GAP-348)", SLOW, () => {
  const suggested = async (res: Response) => (await refused(res)).details?.["nextFreeFrom"];

  it.each([
    ["the day after the rental, when nothing follows", null, 111],
    ["none, when another rental follows", "rental", null],
    ["none, when a trip has one of the days", "trip", null],
    ["the day after, when only a hold is there", "hold", 111],
    ["the day after, when a trip starts once it is over", "later trip", 111],
  ] as const)("is %s", async (_n, follows, expected) => {
    const f = await setup();
    await start(f, f.nimal, day(100), day(110));
    if (follows === "rental") await start(f, f.kamala, day(110), day(120));
    if (follows === "trip") await bookTrip(f, day(112), day(112));
    if (follows === "hold") await bookTrip(f, day(112), day(112), true);
    if (follows === "later trip") await bookTrip(f, day(113), day(113));

    const next = await suggested(await tryTrip(f, day(105), day(106)));
    expect(next).toBe(expected === null ? null : day(expected));
    const asked = await tryTrip(f, day(111), day(112));
    expect(asked.status).toBe(expected === null ? 409 : 201);
    if (asked.status === 201) ctx.trackCreatedTrip(await idOf(asked));
  });

  it("does not count the days of the trip being asked for", async () => {
    const f = await setup();
    await start(f, f.nimal, day(100), day(110));
    expect(await suggested(await tryTrip(f, day(109), day(112)))).toBe(day(111));
  });

  it("is checked when a hold is confirmed too, and the handover day of a closed rental is free", async () => {
    const f = await setup();
    const held = await trip(f, -12, -11, true);
    await start(f, f.nimal, day(-15), day(-10));
    const second = await start(f, f.kamala, day(-10), day(-9));
    const confirm = () => post(`/api/trip/${held}/confirm`, f.token, {});
    expect(await suggested(await confirm())).toBeNull();
    expect((await close(f, second, day(-9), { finalPeriodMode: "full" })).status).toBe(200);
    expect((await closeOut(f, second)).status).toBe(200);
    expect(await suggested(await confirm())).toBe(day(-9));
  });

  // Only its second day is the rental's, so looking at the first alone would offer it.
  it("is none when a later day of the trip falls on a rental the calendar does not hold", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-30), day(-25));
    expect((await close(f, id, day(-25))).status).toBe(200);
    expect((await closeOut(f, id)).status).toBe(200);
    await bookTrip(f, day(-32), day(-32));
    expect(await suggested(await tryTrip(f, day(-32), day(-31)))).toBeNull();
    await refused(await tryTrip(f, day(-31), day(-30)));
    await bookTrip(f, day(-31), day(-31));
  });
});

describe("a day still reserved for a closed rental that no longer has it (GAP-348)", SLOW, () => {
  const reserve = (f: RentalSetup, id: string, on: BusinessDate) =>
    ctx.createVehicleDayAllocation(f.businessId, f.vehicleId, on, "A", id);

  it("goes to a trip when the rental ran for one day, and that one day does not", async () => {
    const f = await setup();
    const id = await rentalFrom(f, day(-10), day(-10));
    expect((await close(f, id, day(-10))).status).toBe(200);
    expect((await closeOut(f, id)).status).toBe(200);
    await reserve(f, id, day(-9));
    await bookTrip(f, day(-9), day(-8));
    expect(await daysOf(f, id)).toEqual([day(-10)]);
    await refused(await tryTrip(f, day(-10), day(-10)));
  });

  it("goes to a trip when the rental has no last day recorded", async () => {
    const f = await setup();
    const id = await ctx.createLease(f.businessId, f.vehicleId, f.nimal, {
      startDate: day(-10),
      status: "closed",
    });
    expect(await stored(id)).toEqual({ status: "closed", endDate: null });
    await reserve(f, id, day(-10));
    await reserve(f, id, day(-9));
    await bookTrip(f, day(-10), day(-8));
    expect(await daysOf(f, id)).toEqual([]);
  });
});

/**
 * The first save is held just before its commit until the second is seen
 * waiting for it, or has finished. **Two database connections are needed.** On
 * one (an in-memory Postgres) the second waits by itself, so these pass there
 * with or without the lock on the rental; CI is what proves them.
 */
describe("a rental closed while something else is saved for it (two connections)", SLOW, () => {
  /** As in `undo-carried-skip.test.ts`. Nobody can be waiting on one connection, so not for ever. */
  async function somebodyWaits(tx: Tx) {
    for (let tries = 0; tries < 20; tries += 1) {
      const { rows } = await tx.execute(
        sql`SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))`,
      );
      if (rows.length > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  async function during(first: (tx: Writer) => Promise<unknown>, second: () => Promise<Response>) {
    const { theirs } = await db.transaction(async (tx) => {
      await first(tx as unknown as Writer);
      const started = outcome(second);
      await Promise.race([started, somebodyWaits(tx)]);
      // Inside an object: returned by itself, it would be awaited before the commit.
      return { theirs: { started } };
    });
    const result = await theirs.started;
    if (!result.ok) throw result.err;
    return result.value;
  }

  /** Off the road on day(-4), and closed on the last day it was agreed for. */
  async function setUp() {
    const f = await setup();
    const leaseId = await rentalFrom(f, day(-10), day(-2));
    const whole = await monthDays(leaseId);
    const { id: incidentId, record } = await offRoad(f, leaseId);
    const { userId } = await mintUser(db, ctx, f.businessId, "manager");
    const closing = (w: Writer) =>
      closeLease(w, {
        businessId: f.businessId,
        leaseId,
        closingDate: day(-2),
        finalPeriodMode: "days_used",
        userId,
        today: day(0),
      });
    const crediting = (w: Writer) =>
      recordOffRoad(w, {
        businessId: f.businessId,
        incidentId,
        offRoadFrom: day(-4),
        offRoadTo: day(-4),
        rentTreatment: "credit_days",
        occurredOn: day(0),
        userId,
      });
    const cuts = async () =>
      (
        await db
          .select({ amount: adjustment.amountMinor })
          .from(adjustment)
          .where(eq(adjustment.businessId, f.businessId))
      ).length;
    return { f, leaseId, whole, record, closing, crediting, cuts };
  }

  it("two closes: one is accepted, and the rent due is cut once", async () => {
    const { f, leaseId, whole, closing, cuts } = await setUp();
    const second = await during(closing, () => close(f, leaseId, day(-2)));
    expect(second.status).toBe(400);
    expect(await second.text()).toContain("Only an active lease can be closed");
    expect((await dues(f)).rent).toEqual([rentFor(9, whole)]);
    expect(await cuts()).toBe(1);
    expect((await months(leaseId)).map((m) => m.days)).toEqual([9]);
  });

  it("crediting off-road days, then a close: the days used of what is left after the credit", async () => {
    const { f, leaseId, whole, crediting, cuts } = await setUp();
    const second = await during(crediting, () => close(f, leaseId, day(-2)));
    expect(second.status).toBe(200);
    const left = RENT - rentFor(1, whole);
    expect((await dues(f)).rent).toEqual([share(left, 9, whole)]);
    expect(await cuts()).toBe(2);
  });

  // Compared with the same two saves made one after the other: what a credit
  // comes to on a month already shortened is not this test's to say.
  it("a close, then crediting off-road days: the same as if the credit had come later", async () => {
    const later = await setUp();
    expect((await close(later.f, later.leaseId, day(-2))).status).toBe(200);
    expect((await later.record(1, "credit_days")).status).toBe(200);

    const { f, record, closing, cuts } = await setUp();
    const second = await during(closing, () => record(1, "credit_days"));
    expect(second.status).toBe(200);
    expect((await dues(f)).rent).toEqual((await dues(later.f)).rent);
    expect(await cuts()).toBe(2);
  });
});
