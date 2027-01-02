import { weekdayOf, type BusinessDate, type Minor } from "@fleetsettle/shared";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { trip } from "../../src/db/schema.js";
import { startDailyLease } from "../../src/domain/dailyLease.js";
import { get, post } from "../support/client.js";
import {
  changeDriver,
  closeMonth,
  day,
  daysBetween,
  didNotRun,
  earlierDays,
  idOf,
  leaseWithNoCards,
  liveCards,
  skipDay,
  SLOW,
  startLease as startDaily,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";
import {
  close,
  moveToRentals,
  rentalOverDailyLease,
  type Setup,
} from "../support/rental-over-daily-lease.js";
import { rentals } from "../support/rentals.js";

/**
 * GAP-396 (b), (d), (f): what a rental refused over a daily lease is told to do.
 *
 * Each test reads the message and then does what it says, the way the app offers
 * it: the date, and the way out, each on its own. Where it offers no way out,
 * the ways it could have offered are tried and must not work either, unless the
 * test says why one that would work is not offered.
 *
 * As in `rental-over-held-daily-lease.test.ts`, the rental runs from day(-10)
 * to day(-5) and is closed late, on day(0), unless a test says otherwise.
 */
const db = writer(TEST_DATABASE_URL);
const ctx = new TestContext(db);
afterAll(async () => {
  await ctx.cleanup();
  await db.$client.end();
}, 120_000);

const { refused } = rentals(db, ctx);
const { setUp, daily, book, hold, tryRental, rental, paid, notRun } = rentalOverDailyLease(db, ctx);

const message = async (res: Response) => {
  const body = await refused(res);
  expect(body.code).toBe("VEHICLE_DOUBLE_BOOKED");
  return body.error;
};

const end = (f: Setup, dailyLeaseId: string, effectiveTo: BusinessDate) =>
  post(`/api/daily-lease/${dailyLeaseId}/end`, f.token, { effectiveTo });
const trySkip = (f: Setup, dailyLeaseId: string, exceptionDate: BusinessDate) =>
  post(`/api/daily-lease/${dailyLeaseId}/exception`, f.token, { exceptionDate });

/** The daily lease as the app lists it, where it is ended or a day skipped. Neither is offered once its last day has passed. */
async function onTheVehiclesPage(f: Setup, dailyLeaseId: string) {
  const res = await get(`/api/vehicle/${f.vehicleId}/daily-lease`, f.token);
  const rows: { id: string; effectiveFrom: string; effectiveTo: string | null }[] =
    await res.json();
  const row = rows.find(({ id }) => id === dailyLeaseId);
  if (row === undefined) throw new Error("the vehicle's page does not list it");
  const hasEnded = row.effectiveTo !== null && row.effectiveTo < day(0);
  return { ...row, hasEnded };
}

/**
 * The days of this daily lease waiting in "Earlier days" on Home. Only when it is
 * one day does Home show "Didn't run" for it: more share a card that can do
 * nothing but confirm them all (`waitingCards`, `web/src/features/home/earlierDays.ts`).
 */
const waitingOnHome = async (f: Setup, dailyLeaseId: string) =>
  (await earlierDays(f))
    .filter((card) => card.dailyLeaseId === dailyLeaseId)
    .map((card) => card.businessDate);

/** Does what comes after "or" in the message. Returns what it did, or null when it says nothing. */
async function follow(f: Setup, dailyLeaseId: string, said: string) {
  const how = /, or (.*) first$/.exec(said)?.[1];
  if (how === undefined) return null;
  const [first, last = first] = (how.match(/\d{4}-\d\d-\d\d/g) ?? []) as BusinessDate[];
  if (first === undefined || last === undefined) throw new Error(`no date in "${how}"`);
  if (how.startsWith("record")) {
    expect(how).toBe(`record ${first} as "Didn't run" on Home`);
    expect(await waitingOnHome(f, dailyLeaseId)).toEqual([first]);
    const res = await didNotRun(f, dailyLeaseId, first);
    expect(res.status, await res.clone().text()).toBe(201);
    ctx.trackCreatedDayRecord(await idOf(res));
    return "record";
  }
  const { hasEnded, effectiveFrom, effectiveTo } = await onTheVehiclesPage(f, dailyLeaseId);
  expect(hasEnded).toBe(false);
  if (how.startsWith("skip")) {
    for (const on of daysBetween(first, last)) await skipDay(f, dailyLeaseId, on);
    return "skip";
  }
  expect(how).toBe(`end the daily lease on ${first}`);
  expect(effectiveTo).not.toBe(day(0));
  expect(first >= effectiveFrom).toBe(true);
  const res = await end(f, dailyLeaseId, first);
  expect(res.status, await res.clone().text()).toBe(200);
  return "end";
}

interface Case {
  f: Setup;
  /** The daily lease that is named. */
  dailyLeaseId: string;
  /** The rental's first day, when it is not day(-10). */
  rentalFrom?: number;
}

const closing = (from: string, to: string | undefined, latest: string, wayOut?: string) =>
  `This vehicle is on a daily lease with Sunil Fernando ` +
  (to === undefined ? `on ${from}` : `from ${from} to ${to}`) +
  `, so the rental was not closed on ${day(0)}. Choose ${latest} or earlier as the closing date` +
  (wayOut !== undefined ? `, or ${wayOut} first` : "");

/** The message is `expected`, and doing what it says lets the close through on the date first asked for. */
async function offersAWayOut(
  { f, dailyLeaseId, rentalFrom }: Case,
  expected: string,
  how: "skip" | "record",
) {
  const id = await rental(f, rentalFrom);
  const said = await message(await close(f, id, 0));
  expect(said).toBe(expected);
  expect(await follow(f, dailyLeaseId, said)).toBe(how);
  const res = await close(f, id, 0);
  expect(res.status, await res.clone().text()).toBe(200);
}

/**
 * The message is `expected`, and the day after the date it offers is refused.
 * None of what the app offers then lets the close through: ending the daily
 * lease, skipping its days until its last one has passed, or recording the day.
 * The date offered is accepted.
 */
async function offersOnlyTheDate(
  { f, dailyLeaseId, rentalFrom }: Case,
  latest: number,
  expected: string,
  hasEnded = false,
) {
  const id = await rental(f, rentalFrom);
  expect(await message(await close(f, id, 0))).toBe(expected);
  await refused(await close(f, id, latest + 1));
  await end(f, dailyLeaseId, day(latest - 1));
  for (const on of hasEnded ? [] : daysBetween(day(latest), day(-1))) {
    await trySkip(f, dailyLeaseId, on);
  }
  await didNotRun(f, dailyLeaseId, day(latest));
  await refused(await close(f, id, 0));
  const res = await close(f, id, latest);
  expect(res.status, await res.clone().text()).toBe(200);
}

/** The message is `expected`, the day after the date it offers is refused, and that date is accepted. */
async function saysOnlyTheDate({ f, rentalFrom }: Case, latest: number, expected: string) {
  const id = await rental(f, rentalFrom);
  expect(await message(await close(f, id, 0))).toBe(expected);
  await refused(await close(f, id, latest + 1));
  const res = await close(f, id, latest);
  expect(res.status, await res.clone().text()).toBe(200);
}

/** A daily lease from day(-7). Two of its days are skipped, which is how the rental can be there. */
const aroundTheRental = async (to: number): Promise<Case> => {
  const f = await setUp();
  const dailyLeaseId = await daily(f, -7, to);
  for (const on of [-6, -5]) await skipDay(f, dailyLeaseId, day(on));
  await moveToRentals(f, to + 1);
  return { f, dailyLeaseId, rentalFrom: -6 };
};

/** The month ends on day(-4) with a card nobody recorded on that day, and is closed. */
const overTheMonthEnd = async (to: number, held: boolean): Promise<Case> => {
  const f = await setUp({ periodStart: day(-20), periodEnd: day(-4) });
  const dailyLeaseId = await daily(f, -4, to);
  for (const on of daysBetween(day(-3), day(-1))) await skipDay(f, dailyLeaseId, on);
  if (held) await hold(f, -4, -4);
  // A day to come, which nobody is asked about yet.
  if (to > 0) {
    await ctx.createDayRecord(
      f.businessId,
      f.periodId,
      dailyLeaseId,
      f.vehicleId,
      f.driverId,
      day(1),
      { state: "open" },
    );
  }
  await closeMonth(ctx, f);
  await moveToRentals(f, to + 1);
  return { f, dailyLeaseId };
};

/** A rental to day(1), and its extension by some days. */
async function extending({ f }: Case) {
  const id = await rental(f, -10, 1);
  const incident = await idOf(
    await post("/api/incident", f.token, {
      vehicleId: f.vehicleId,
      leaseId: id,
      occurredOn: day(-4),
    }),
  );
  ctx.trackCreatedIncident(incident);
  return (days: number) =>
    post(`/api/incident/${incident}/off-road`, f.token, {
      offRoadFrom: day(-4),
      offRoadTo: day(-5 + days),
      rentTreatment: "extend",
    });
}

const starting = (from: string, to: string, taken: string | null, wayOut?: string) =>
  `This vehicle is on a daily lease with Sunil Fernando from ${from} to ${to}, so the rental ` +
  "was not started. " +
  (taken !== null ? `${taken} is taken. ` : "") +
  "Choose other dates" +
  (wayOut !== undefined ? `, or ${wayOut} first` : "");

/** Started from one day to another is refused with this message; done what it says, it starts. */
async function startsOnceFreed(
  { f, dailyLeaseId }: Case,
  [from, to]: [from: number, to: number | undefined],
  expected: string,
  how: string | null,
) {
  const said = await message(await tryRental(f, from, to));
  expect(said).toBe(expected);
  expect(await follow(f, dailyLeaseId, said)).toBe(how);
  if (how === null) return;
  const res = await tryRental(f, from, to);
  expect(res.status, await res.clone().text()).toBe(201);
  ctx.trackCreatedLease(await idOf(res));
}

describe("closing a rental late over a daily lease still running", SLOW, () => {
  it("says to skip the day, when it is one day", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -1, 5);
    await moveToRentals(f, 6);
    await offersAWayOut(
      { f, dailyLeaseId },
      closing(day(-1), day(5), day(-1), `skip ${day(-1)} on the daily lease`),
      "skip",
    );
  });

  it.each([
    ["not on hold", false],
    ["on hold", true],
  ])("says to skip each day, when they are its first ones, %s", async (_n, held) => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -3, 5);
    if (held) await hold(f, -3, -1);
    await moveToRentals(f, 6);
    await offersAWayOut(
      { f, dailyLeaseId },
      closing(day(-3), day(5), day(-3), `skip each daily lease day from ${day(-3)} to ${day(-1)}`),
      "skip",
    );
  });

  // Ending it cannot be undone, and would take away the days still to come.
  it("says to skip each day, not to end it, when it began before them", async () => {
    const around = await aroundTheRental(5);
    await offersAWayOut(
      around,
      closing(day(-7), day(5), day(-4), `skip each daily lease day from ${day(-4)} to ${day(-1)}`),
      "skip",
    );
    const cards = (await liveCards(db, around.dailyLeaseId)).map((card) => card.businessDate);
    expect(cards).toEqual([day(-7), ...daysBetween(day(0), day(5))]);
  });

  it("says to skip each day, when it runs every second day", async () => {
    const f = await setUp();
    const dailyLeaseId = await startDaily(db, ctx, f, day(-4), day(0), day(6), "alternate");
    await moveToRentals(f, 7);
    await offersAWayOut(
      { f, dailyLeaseId },
      closing(day(-4), day(6), day(-4), `skip each daily lease day from ${day(-4)} to ${day(-2)}`),
      "skip",
    );
  });

  // The days between cannot all be skipped as the message would say: that one is refused.
  it.each([
    ["recorded as not run", (f: Setup, id: string) => notRun(f, id, -3)],
    ["skipped already", (f: Setup, id: string) => skipDay(f, id, day(-3))],
  ])("gives only the date, when a day between is %s", async (_n, leaveOut) => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -4, 5);
    await hold(f, -4, 0);
    await leaveOut(f, dailyLeaseId);
    await moveToRentals(f, 6);
    await saysOnlyTheDate({ f, dailyLeaseId }, -4, closing(day(-4), day(5), day(-4)));
    expect((await trySkip(f, dailyLeaseId, day(-3))).status).toBe(409);
  });

  it("says to skip the day, not to end it, when only one of its days is in the way", async () => {
    const around = await aroundTheRental(5);
    const { f, dailyLeaseId } = around;
    for (const on of [-3, -2, -1]) await skipDay(f, dailyLeaseId, day(on));
    await offersAWayOut(
      around,
      closing(day(-7), day(5), day(-4), `skip ${day(-4)} on the daily lease`),
      "skip",
    );
  });

  // After a driver change dated back: the later day is the first driver's, and stays so.
  it("offers only the date, when a later day ran for the driver before", async () => {
    const f = await setUp();
    const before = await ctx.createDriver(f.businessId, { name: "Kamal Dias" });
    const first = await daily({ ...f, driverId: before }, -4, 5);
    await skipDay(f, first, day(-4));
    await paid(f, first, -2);
    const res = await post(`/api/daily-lease/${first}/change-driver`, f.token, {
      driverId: f.driverId,
      effectiveFrom: day(-3),
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const dailyLeaseId = await idOf(res);
    ctx.trackCreatedDailyLease(dailyLeaseId);
    await moveToRentals(f, 6);
    await offersOnlyTheDate({ f, dailyLeaseId }, -3, closing(day(-3), day(5), day(-3)));
  });

  // The app does not offer to end one that ends today: there is nothing left to end.
  it("says to skip each day, when today is its last day", async () => {
    await offersAWayOut(
      await aroundTheRental(0),
      closing(day(-7), day(0), day(-4), `skip each daily lease day from ${day(-4)} to ${day(-1)}`),
      "skip",
    );
  });

  it("offers only the date, when a later day is recorded as run", async () => {
    const around = await aroundTheRental(5);
    const { f, dailyLeaseId } = around;
    await paid(f, dailyLeaseId, -2);
    await offersOnlyTheDate(around, -4, closing(day(-7), day(5), day(-4)));
  });

  it("offers only the date, when a later day is recorded as not run and is not on hold", async () => {
    const around = await aroundTheRental(5);
    const { f, dailyLeaseId } = around;
    await notRun(f, dailyLeaseId, -2);
    await offersOnlyTheDate(around, -4, closing(day(-7), day(5), day(-4)));
  });

  it("says to skip, not to end, when it has a day recorded after those in the way", async () => {
    const around = await aroundTheRental(5);
    const { f, dailyLeaseId } = around;
    await notRun(f, dailyLeaseId, 0);
    await offersAWayOut(
      around,
      closing(day(-7), day(5), day(-4), `skip each daily lease day from ${day(-4)} to ${day(-1)}`),
      "skip",
    );
  });
});

describe("closing a rental late over a daily lease that has ended", SLOW, () => {
  it("offers only the date, when its days are not on hold", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -3, -1);
    await moveToRentals(f, 0);
    await offersOnlyTheDate({ f, dailyLeaseId }, -3, closing(day(-3), day(-1), day(-3)), true);
  });

  it("says to record the day as not run, when it is one day on hold", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -1, -1);
    await hold(f, -1, -1);
    await moveToRentals(f, 0);
    await offersAWayOut(
      { f, dailyLeaseId },
      closing(day(-1), day(-1), day(-1), `record ${day(-1)} as "Didn't run" on Home`),
      "record",
    );
  });

  // Recording each would do, but Home can only confirm them all as paid.
  it("gives only the date, when more than one day is on hold", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -4, -2);
    await hold(f, -4, -2);
    await moveToRentals(f, 0);
    expect(await waitingOnHome(f, dailyLeaseId)).toEqual(daysBetween(day(-4), day(-2)));
    await saysOnlyTheDate({ f, dailyLeaseId }, -4, closing(day(-4), day(-2), day(-4)));
  });

  it.each([
    ["gives only the date, while an earlier day of it waits as well", false],
    ["says to record the day, once the earlier one is recorded", true],
  ])("%s", async (_n, recorded) => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -7, -4);
    for (const on of [-6, -5]) await skipDay(f, dailyLeaseId, day(on));
    await hold(f, -4, -4);
    if (recorded) await paid(f, dailyLeaseId, -7);
    await moveToRentals(f, 0);
    const its = { f, dailyLeaseId, rentalFrom: -6 };
    if (!recorded) {
      expect(await waitingOnHome(f, dailyLeaseId)).toEqual([day(-7), day(-4)]);
      await saysOnlyTheDate(its, -4, closing(day(-7), day(-4), day(-4)));
      return;
    }
    const wayOut = `record ${day(-4)} as "Didn't run" on Home`;
    await offersAWayOut(its, closing(day(-7), day(-4), day(-4), wayOut), "record");
  });

  // The night the job failed: opening Home makes the other day's card, and the two share one.
  it.each([
    ["an earlier day of it", -7, -4, -4, -6],
    ["a day of it that the rental asks for", -4, -3, -4, -10],
  ])("gives only the date, when %s has no card yet", async (_n, first, last, onHold, from) => {
    const f = await setUp();
    const dailyLeaseId = await leaseWithNoCards(ctx, f, day(first), day(last));
    ctx.trackCreatedDailyLease(dailyLeaseId);
    if (from === -6) for (const on of [-6, -5]) await skipDay(f, dailyLeaseId, day(on));
    await ctx.createDayRecord(
      f.businessId,
      f.periodId,
      dailyLeaseId,
      f.vehicleId,
      f.driverId,
      day(onHold),
      { state: "open" },
    );
    await hold(f, onHold, onHold);
    await moveToRentals(f, 0);
    const id = await rental(f, from);
    // Asked before anybody has opened Home.
    expect(await message(await close(f, id, 0))).toBe(closing(day(first), day(last), day(onHold)));
    expect(await waitingOnHome(f, dailyLeaseId)).toEqual([day(first), day(last)]);
    expect((await close(f, id, onHold)).status).toBe(200);
  });

  it("says to record the day, when it is on hold and the driver has been archived", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -2, -2);
    await hold(f, -2, -2);
    const left = await post(`/api/driver/${f.driverId}/archive`, f.token, { reason: "Left" });
    expect(left.status, await left.clone().text()).toBe(200);
    await moveToRentals(f, 0);
    await offersAWayOut(
      { f, dailyLeaseId },
      closing(day(-2), day(-2), day(-2), `record ${day(-2)} as "Didn't run" on Home`),
      "record",
    );
  });

  it("offers only the date, when one of its days is not on hold", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -3, -2);
    await hold(f, -3, -3);
    await moveToRentals(f, 0);
    await offersOnlyTheDate({ f, dailyLeaseId }, -3, closing(day(-3), day(-2), day(-3)), true);
  });

  it("offers only the date, when a day on hold is recorded as run", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -3, -2);
    await hold(f, -3, -2);
    await paid(f, dailyLeaseId, -2);
    await moveToRentals(f, 0);
    await offersOnlyTheDate({ f, dailyLeaseId }, -3, closing(day(-3), day(-2), day(-3)), true);
  });

  // (d): what was recorded while the hold stood stops counting when it goes.
  it("offers only the date, when its day was recorded as not run and the hold is gone", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -2, -2);
    const held = await hold(f, -2, -2);
    await notRun(f, dailyLeaseId, -2);
    expect((await post(`/api/trip/${held}/cancel`, f.token, {})).status).toBe(200);
    await moveToRentals(f, 0);
    await offersOnlyTheDate({ f, dailyLeaseId }, -2, closing(day(-2), day(-2), day(-2)), true);
  });

  // One that has run out keeps its days until something releases it, and a day recorded as not run then refuses again.
  it.each([
    ["offers only the date, when the hold ran out yesterday", -1, undefined],
    [
      "says to record the day, when today is the hold's last day",
      0,
      `record ${day(-2)} as "Didn't run" on Home`,
    ],
  ])("%s", async (_n, lastDay, wayOut) => {
    const f = await setUp();
    await daily(f, -2, -2);
    const held = await hold(f, -2, -2);
    await moveToRentals(f, 0);
    const id = await rental(f);
    // After the rental is started, which would release it.
    await db
      .update(trip)
      .set({ holdExpiresOn: day(lastDay) })
      .where(eq(trip.id, held));
    expect(await message(await close(f, id, 0))).toBe(closing(day(-2), day(-2), day(-2), wayOut));
    expect((await close(f, id, -2)).status).toBe(200);
  });

  // Home makes no card for such a day, and recording it would put the daily lease back on the calendar.
  it("offers only the date, when its day on hold is before the open month and has no card", async () => {
    const f = await setUp({ periodStart: day(-3), periodEnd: day(300) });
    const dailyLeaseId = await daily(f, -4, -4);
    await hold(f, -4, -4);
    await moveToRentals(f, 0);
    await offersOnlyTheDate({ f, dailyLeaseId }, -4, closing(day(-4), day(-4), day(-4)), true);
  });

  // Freeing the day named would do nothing: the rental is refused for the next one.
  it("offers only the date, when the next daily lease has a later day", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -3, -3);
    const kamal = await ctx.createDriver(f.businessId, { name: "Kamal Dias" });
    await daily({ ...f, driverId: kamal }, -2, 5);
    await hold(f, -3, -3);
    await moveToRentals(f, 6);
    await offersOnlyTheDate({ f, dailyLeaseId }, -3, closing(day(-3), day(-3), day(-3)), true);
  });

  it.each(["booked", "closed"])(
    "offers only the date, when a %s trip has a later day",
    async (is) => {
      const f = await setUp();
      const dailyLeaseId = await daily(f, -3, -3);
      await hold(f, -3, -3);
      const later = await book(f, -2, -2, false);
      if (is === "closed") {
        const res = await post(`/api/trip/${later}/close`, f.token, { closingDate: day(-2) });
        expect(res.status, await res.clone().text()).toBe(200);
      }
      await moveToRentals(f, 0);
      await offersOnlyTheDate({ f, dailyLeaseId }, -3, closing(day(-3), day(-3), day(-3)), true);
    },
  );

  // (f): the daily lease ends before the day, so its own dates would not show it.
  it.each([
    ["which the next driver has on the calendar", "every_day"],
    ["which the calendar does not have at all", "alternate"],
  ] as const)("names the day a driver change dated back left behind, %s", async (_n, pattern) => {
    const f = await setUp();
    const dailyLeaseId = await startDaily(db, ctx, f, day(-4), day(0), day(0), pattern);
    await paid(f, dailyLeaseId, -2);
    const next = await changeDriver(ctx, f, dailyLeaseId, day(-3));
    await skipDay(f, next, day(-3));
    await skipDay(f, dailyLeaseId, day(-4));
    await moveToRentals(f, 1);
    await offersOnlyTheDate({ f, dailyLeaseId }, -2, closing(day(-2), undefined, day(-2)), true);
  });
});

describe("closing a rental late over a daily lease's days in a closed month", SLOW, () => {
  it("offers only the date, when the day is not on hold", async () => {
    await offersOnlyTheDate(await overTheMonthEnd(5, false), -4, closing(day(-4), day(5), day(-4)));
  });

  it.each([
    ["still running", 5],
    ["that has ended", -1],
  ])("says to record the day, when it is on hold, for a daily lease %s", async (_n, to) => {
    await offersAWayOut(
      await overTheMonthEnd(to, true),
      closing(day(-4), day(to), day(-4), `record ${day(-4)} as "Didn't run" on Home`),
      "record",
    );
  });
});

describe("extending a rental over a daily lease that has not started", SLOW, () => {
  it.each([
    ["its first day", false, 2, day(3), `skip ${day(3)} on the daily lease`, "skip"],
    [
      "its first days, on hold",
      true,
      4,
      day(3),
      `skip each daily lease day from ${day(3)} to ${day(5)}`,
      "skip",
    ],
    [
      "days after its first, with one left after them",
      false,
      4,
      day(4),
      `skip each daily lease day from ${day(4)} to ${day(5)}`,
      "skip",
    ],
    ["all its days after its first", false, 5, day(4), `end the daily lease on ${day(3)}`, "end"],
  ])("names the day and what frees it: %s", async (_n, held, days, taken, wayOut, how) => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, 3, 6);
    if (held) await hold(f, 3, 6);
    await moveToRentals(f, 7);
    if (taken === day(4)) await skipDay(f, dailyLeaseId, day(3));
    const extend = await extending({ f, dailyLeaseId });
    const said = await message(await extend(days));
    expect(said).toBe(
      `This vehicle is on a daily lease with Sunil Fernando from ${day(3)} to ${day(6)}, so the ` +
        `rental was not extended to ${day(1 + days)} and nothing was recorded. ${taken} is taken. ` +
        `Credit the days instead, or ${wayOut} first`,
    );
    expect(await follow(f, dailyLeaseId, said)).toBe(how);
    expect((await extend(days)).status).toBe(200);
  });
});

describe("starting a rental over a daily lease", SLOW, () => {
  it.each([
    ["that is running, from its first day on", -2, 3, -2, 1, "skip", -2],
    ["that is running and goes on after the rental", -2, 60, 2, 4, "skip", 2],
    ["that is running, until after its last day", -2, 3, 1, 4, "end", 1],
    ["that is running, until its last day", -2, 3, 1, 3, "end", 1],
    ["that is running, with no last day for the rental", -2, 3, 1, undefined, "end", 1],
    ["that is running and ends today", -4, 0, -2, undefined, "skip", -2],
    ["that has not started", 2, 4, 1, 4, "skip", 2],
  ] as const)("one %s", async (_n, first, last, from, to, how, taken) => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, first, last);
    await moveToRentals(f, last + 1);
    const wayOut =
      how === "end"
        ? `end the daily lease on ${day(from - 1)}`
        : `skip each daily lease day from ${day(taken)} to ${day(Math.min(to ?? last, last))}`;
    await startsOnceFreed(
      { f, dailyLeaseId },
      [from, to],
      starting(day(first), day(last), day(taken), wayOut),
      how,
    );
    // Nothing is taken from it after the rental.
    const after = (await liveCards(db, dailyLeaseId)).filter((card) => card.businessDate > day(4));
    expect(after).toHaveLength(Math.max(0, last - 4));
  });

  it("one that is running, on its last day alone: skipped, which can be undone", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -2, 3);
    await moveToRentals(f, 4);
    await startsOnceFreed(
      { f, dailyLeaseId },
      [3, 5],
      starting(day(-2), day(3), day(3), `skip ${day(3)} on the daily lease`),
      "skip",
    );
  });

  it("one with a day recorded as not run among them: only other dates", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -4, 5);
    await notRun(f, dailyLeaseId, -1);
    await moveToRentals(f, 6);
    const its = { f, dailyLeaseId };
    await startsOnceFreed(its, [-2, 5], starting(day(-4), day(5), day(-2)), null);
    expect((await end(f, dailyLeaseId, day(-3))).status).toBe(400);
    expect((await trySkip(f, dailyLeaseId, day(-1))).status).toBe(409);
  });

  it("one with the next daily lease on later days of the rental: only other dates", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, 1, 5);
    const kamal = await ctx.createDriver(f.businessId, { name: "Kamal Dias" });
    await daily({ ...f, driverId: kamal }, 6, 9);
    await moveToRentals(f, 10);
    const its = { f, dailyLeaseId };
    await startsOnceFreed(its, [3, 10], starting(day(1), day(5), day(3)), null);
    const wayOut = `end the daily lease on ${day(2)}`;
    await startsOnceFreed(its, [3, 5], starting(day(1), day(5), day(3), wayOut), "end");
  });

  // What was recorded before the day in the way does not keep it from ending.
  it("one that was paid on an earlier day: ended on the day before", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -4, 5);
    await paid(f, dailyLeaseId, -2);
    await moveToRentals(f, 6);
    await startsOnceFreed(
      { f, dailyLeaseId },
      [3, 5],
      starting(day(-4), day(5), day(3), `end the daily lease on ${day(2)}`),
      "end",
    );
  });

  // The day the driver before did not run is on a card of their own daily lease.
  it("one begun by a driver change dated back: judged by its own cards", async () => {
    const f = await setUp();
    const before = await ctx.createDriver(f.businessId, { name: "Kamal Dias" });
    const first = await daily({ ...f, driverId: before }, -6, 5);
    await notRun(f, first, -1);
    const res = await post(`/api/daily-lease/${first}/change-driver`, f.token, {
      driverId: f.driverId,
      effectiveFrom: day(-5),
    });
    expect(res.status, await res.clone().text()).toBe(201);
    const dailyLeaseId = await idOf(res);
    ctx.trackCreatedDailyLease(dailyLeaseId);
    await moveToRentals(f, 6);
    await startsOnceFreed(
      { f, dailyLeaseId },
      [-3, 5],
      starting(day(-5), day(5), day(-3), `end the daily lease on ${day(-4)}`),
      "end",
    );
  });

  // Ended or skipped, the trip would refuse the rental all the same.
  it("one with a trip on later days of the rental: only other dates", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -2, 20);
    await book(f, 13, 14, false);
    await moveToRentals(f, 21);
    const expected = starting(day(-2), day(20), day(8));
    await startsOnceFreed({ f, dailyLeaseId }, [8, 14], expected, null);
    await startsOnceFreed({ f, dailyLeaseId }, [8, undefined], expected, null);
    await startsOnceFreed(
      { f, dailyLeaseId },
      [8, 12],
      starting(day(-2), day(20), day(8), `skip each daily lease day from ${day(8)} to ${day(12)}`),
      "skip",
    );
  });

  it("one with another rental on later days: the rental is what is named", async () => {
    const f = await setUp();
    await daily(f, 2, 4);
    await moveToRentals(f, 5);
    await rental(f, 8, 12);
    const body = await refused(await tryRental(f, 1, 10));
    expect(body.code).toBe("LEASE_OVERLAPS");
  });

  it.each([
    ["that has ended", -3, -2, false, undefined],
    ["that has ended, its days on hold", -3, -2, true, undefined],
    [
      "that has ended, its one day on hold",
      -2,
      -2,
      true,
      `record ${day(-2)} as "Didn't run" on Home`,
    ],
  ])("one %s", async (_n, first, last, held, wayOut) => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, first, last);
    if (held) await hold(f, first, last);
    await moveToRentals(f, 0);
    await startsOnceFreed(
      { f, dailyLeaseId },
      [-4, 2],
      starting(day(first), day(last), day(first), wayOut),
      wayOut === undefined ? null : "record",
    );
  });

  it("one that has ended, its one day on hold, while the next one has days waiting", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -3, -3);
    const kamal = await ctx.createDriver(f.businessId, { name: "Kamal Dias" });
    await daily({ ...f, driverId: kamal }, -2, 5);
    await hold(f, -3, -3);
    await moveToRentals(f, 6);
    await startsOnceFreed(
      { f, dailyLeaseId },
      [-4, -3],
      starting(day(-3), day(-3), day(-3), `record ${day(-3)} as "Didn't run" on Home`),
      "record",
    );
  });

  // Starting releases such a hold first, and the day goes back to the daily lease.
  it("one that has ended, its day on a hold that has run out: only other dates", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -2, -2);
    const held = await hold(f, -2, -2);
    await moveToRentals(f, 0);
    await db
      .update(trip)
      .set({ holdExpiresOn: day(-1) })
      .where(eq(trip.id, held));
    const expected = starting(day(-2), day(-2), day(-2));
    await startsOnceFreed({ f, dailyLeaseId }, [-3, 2], expected, null);
    await notRun(f, dailyLeaseId, -2);
    await refused(await tryRental(f, -3, 2));
  });

  // The calendar holds 90 days, to day(89). Past them no day can be skipped, and only the daily lease's dates are known.
  it("one that goes on past the calendar: skipped as far as the calendar goes, or ended", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, 2, 200);
    await moveToRentals(f, 201);
    const its = { f, dailyLeaseId };
    const says = (taken: number, wayOut?: string) => starting(day(2), day(200), day(taken), wayOut);
    await startsOnceFreed(its, [1, undefined], says(2), null);
    await startsOnceFreed(its, [80, 90], says(80), null);
    await startsOnceFreed(
      its,
      [80, 89],
      says(80, `skip each daily lease day from ${day(80)} to ${day(89)}`),
      "skip",
    );
  });

  it("one that goes on past the calendar, with no last day for the rental: ended", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, 2, 200);
    await moveToRentals(f, 201);
    await startsOnceFreed(
      { f, dailyLeaseId },
      [3, undefined],
      starting(day(2), day(200), day(3), `end the daily lease on ${day(2)}`),
      "end",
    );
  });

  it("one before another that begins past the calendar: ended, unless the rental reaches that one", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, 1, 5);
    const kamal = await ctx.createDriver(f.businessId, { name: "Kamal Dias" });
    await daily({ ...f, driverId: kamal }, 95, 200);
    await moveToRentals(f, 201);
    const its = { f, dailyLeaseId };
    await startsOnceFreed(its, [3, 95], starting(day(1), day(5), day(3)), null);
    await startsOnceFreed(
      its,
      [3, 94],
      starting(day(1), day(5), day(3), `end the daily lease on ${day(2)}`),
      "end",
    );
  });

  it("one past the calendar on other days of the week: no day is called taken", async () => {
    const f = await setUp();
    const { dailyLeaseId } = await startDailyLease(db, {
      businessId: f.businessId,
      vehicleId: f.vehicleId,
      driverId: f.driverId,
      patternType: "weekdays",
      patternWeekdays: [weekdayOf(day(101))],
      effectiveFrom: day(1),
      effectiveTo: day(200),
      dailyLeaseAmountMinor: 5_000_00n as Minor,
      today: day(0),
      userId: f.userId,
    });
    ctx.trackCreatedDailyLease(dailyLeaseId);
    await moveToRentals(f, 201);
    const its = { f, dailyLeaseId };
    await startsOnceFreed(its, [100, 103], starting(day(1), day(200), null), null);
    await startsOnceFreed(
      its,
      [100, undefined],
      starting(day(1), day(200), null, `end the daily lease on ${day(99)}`),
      "end",
    );
  });
});
