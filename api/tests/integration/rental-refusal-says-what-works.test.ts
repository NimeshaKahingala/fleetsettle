import { addDays, weekdayOf, type BusinessDate, type Minor } from "@fleetsettle/shared";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { trip } from "../../src/db/schema.js";
import { startDailyLease } from "../../src/domain/dailyLease.js";
import { post } from "../support/client.js";
import {
  changeDriver,
  closeMonth,
  day,
  daysBetween,
  didNotRun,
  earlierDays,
  idOf,
  skipDay,
  SLOW,
  startLease as startDaily,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";
import { rentalOverDailyLease, type Setup } from "../support/rental-over-daily-lease.js";
import { rentals } from "../support/rentals.js";

/**
 * GAP-396 (b), (d), (f): what a rental refused over a daily lease is told to do.
 *
 * Each test reads the message and then does what it says: the date it offers,
 * and the way out it offers, each on its own. Where it offers no way out, the
 * ways it could have offered are tried and must not work either.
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
const { setUp, daily, book, hold, moveToRentals, tryRental, rental, close, paid, notRun } =
  rentalOverDailyLease(db, ctx);

const message = async (res: Response) => {
  const body = await refused(res);
  expect(body.code).toBe("VEHICLE_DOUBLE_BOOKED");
  return body.error;
};

const end = (f: Setup, dailyLeaseId: string, effectiveTo: BusinessDate) =>
  post(`/api/daily-lease/${dailyLeaseId}/end`, f.token, { effectiveTo });
const trySkip = (f: Setup, dailyLeaseId: string, exceptionDate: BusinessDate) =>
  post(`/api/daily-lease/${dailyLeaseId}/exception`, f.token, { exceptionDate });

/** Does what comes after "or" in the message. Returns what it did, or null when it says nothing. */
async function follow(f: Setup, dailyLeaseId: string, said: string) {
  const how = /, or (.*) first$/.exec(said)?.[1];
  if (how === undefined) return null;
  const dates = (how.match(/\d{4}-\d\d-\d\d/g) ?? []) as BusinessDate[];
  const [first, last = first] = dates;
  if (first === undefined || last === undefined) throw new Error(`no date in "${how}"`);
  if (how.startsWith("end the daily lease on")) {
    const res = await end(f, dailyLeaseId, first);
    expect(res.status, await res.clone().text()).toBe(200);
    return "end";
  }
  if (how.startsWith("skip")) {
    for (const on of daysBetween(first, last)) await skipDay(f, dailyLeaseId, on);
    return "skip";
  }
  expect(how).toMatch(/^record .* as "Didn't run" on Home$/);
  for (const on of daysBetween(first, last)) {
    // It is there on Home to be recorded.
    const listed = (await earlierDays(f)).filter((card) => card.businessDate === on);
    expect(listed.map((card) => card.dailyLeaseId)).toEqual([dailyLeaseId]);
    const res = await didNotRun(f, dailyLeaseId, on);
    expect(res.status, await res.clone().text()).toBe(201);
    ctx.trackCreatedDayRecord(await idOf(res));
  }
  return "record";
}

interface Case {
  f: Setup;
  /** The daily lease that is named. */
  dailyLeaseId: string;
}

const closing = (from: string, to: string | undefined, latest: string, wayOut?: string) =>
  `This vehicle is on a daily lease with Sunil Fernando ` +
  (to === undefined ? `on ${from}` : `from ${from} to ${to}`) +
  `, so the rental was not closed on ${day(0)}. Choose ${latest} or earlier as the closing date` +
  (wayOut !== undefined ? `, or ${wayOut} first` : "");

/** The message is `expected`; the date it offers is accepted, and the next one is not. */
async function offersADateThatWorks(build: () => Promise<Case>, latest: number, expected: string) {
  const { f } = await build();
  const id = await rental(f);
  expect(await message(await close(f, id, 0))).toBe(expected);
  await refused(await close(f, id, latest + 1));
  const res = await close(f, id, latest);
  expect(res.status, await res.clone().text()).toBe(200);
}

/** As above, and what it says after "or" lets the close through on the date first asked for. */
async function offersAWayOut(
  build: () => Promise<Case>,
  latest: number,
  expected: string,
  how: "end" | "skip" | "record",
) {
  await offersADateThatWorks(build, latest, expected);
  const { f, dailyLeaseId } = await build();
  const id = await rental(f);
  expect(await follow(f, dailyLeaseId, await message(await close(f, id, 0)))).toBe(how);
  const res = await close(f, id, 0);
  expect(res.status, await res.clone().text()).toBe(200);
}

/**
 * As the first, and nothing the app offers would have let it through: ending it,
 * recording the day, or, until its last day has passed, skipping its days.
 */
async function offersOnlyTheDate(
  build: () => Promise<Case>,
  latest: number,
  expected: string,
  hasEnded = false,
) {
  await offersADateThatWorks(build, latest, expected);
  for (const attempt of [
    (c: Case) => end(c.f, c.dailyLeaseId, day(latest - 1)),
    (c: Case) => didNotRun(c.f, c.dailyLeaseId, day(latest)),
    async (c: Case) => {
      if (hasEnded) return;
      for (const on of daysBetween(day(latest), day(-1))) await trySkip(c.f, c.dailyLeaseId, on);
    },
  ]) {
    const c = await build();
    const id = await rental(c.f);
    await attempt(c);
    await refused(await close(c.f, id, 0));
  }
}

describe("closing a rental late over a daily lease still running", SLOW, () => {
  it("says to skip the day, when it is one day", async () => {
    await offersAWayOut(
      async () => {
        const f = await setUp();
        const dailyLeaseId = await daily(f, -1, 5);
        await moveToRentals(f, 6);
        return { f, dailyLeaseId };
      },
      -1,
      closing(day(-1), day(5), day(-1), `skip ${day(-1)} on the daily lease`),
      "skip",
    );
  });

  it.each([
    ["not on hold", false],
    ["on hold", true],
  ])("says to skip each day, when they are its first ones, %s", async (_n, held) => {
    await offersAWayOut(
      async () => {
        const f = await setUp();
        const dailyLeaseId = await daily(f, -3, 5);
        if (held) await hold(f, -3, -1);
        await moveToRentals(f, 6);
        return { f, dailyLeaseId };
      },
      -3,
      closing(day(-3), day(5), day(-3), `skip each daily lease day from ${day(-3)} to ${day(-1)}`),
      "skip",
    );
  });

  // Its days from day(-10) to day(-5) are skipped, which is how a rental can be there.
  const aroundTheRental = async (to: number): Promise<Case> => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, -12, to);
    for (const on of daysBetween(day(-10), day(-5))) await skipDay(f, dailyLeaseId, on);
    await moveToRentals(f, to + 1);
    return { f, dailyLeaseId };
  };

  it("says to end it on the day before, when it has several and began before them", async () => {
    await offersAWayOut(
      () => aroundTheRental(5),
      -4,
      closing(day(-12), day(5), day(-4), `end the daily lease on ${day(-5)}`),
      "end",
    );
  });

  it("says to skip the day, not to end it, when only one of its days is in the way", async () => {
    await offersAWayOut(
      async () => {
        const { f, dailyLeaseId } = await aroundTheRental(5);
        for (const on of [-3, -2, -1]) await skipDay(f, dailyLeaseId, day(on));
        return { f, dailyLeaseId };
      },
      -4,
      closing(day(-12), day(5), day(-4), `skip ${day(-4)} on the daily lease`),
      "skip",
    );
  });

  // After a driver change dated back: the later day is the first driver's, and stays so.
  it("offers only the date, when a later day ran for the driver before", async () => {
    await offersOnlyTheDate(
      async () => {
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
        return { f, dailyLeaseId };
      },
      -3,
      closing(day(-3), day(5), day(-3)),
    );
  });

  // The app does not offer to end one that ends today: there is nothing left to end.
  it("says to skip each day, when today is its last day", async () => {
    await offersAWayOut(
      () => aroundTheRental(0),
      -4,
      closing(day(-12), day(0), day(-4), `skip each daily lease day from ${day(-4)} to ${day(-1)}`),
      "skip",
    );
  });

  it("offers only the date, when a later day is recorded as run", async () => {
    await offersOnlyTheDate(
      async () => {
        const { f, dailyLeaseId } = await aroundTheRental(5);
        await paid(f, dailyLeaseId, -2);
        return { f, dailyLeaseId };
      },
      -4,
      closing(day(-12), day(5), day(-4)),
    );
  });

  it("offers only the date, when a later day is recorded as not run and is not on hold", async () => {
    await offersOnlyTheDate(
      async () => {
        const { f, dailyLeaseId } = await aroundTheRental(5);
        await notRun(f, dailyLeaseId, -2);
        return { f, dailyLeaseId };
      },
      -4,
      closing(day(-12), day(5), day(-4)),
    );
  });

  it("says to skip, not to end, when it has a day recorded after those in the way", async () => {
    await offersAWayOut(
      async () => {
        const { f, dailyLeaseId } = await aroundTheRental(5);
        await notRun(f, dailyLeaseId, 0);
        return { f, dailyLeaseId };
      },
      -4,
      closing(day(-12), day(5), day(-4), `skip each daily lease day from ${day(-4)} to ${day(-1)}`),
      "skip",
    );
  });
});

describe("closing a rental late over a daily lease that has ended", SLOW, () => {
  it("offers only the date, when its days are not on hold", async () => {
    await offersOnlyTheDate(
      async () => {
        const f = await setUp();
        const dailyLeaseId = await daily(f, -3, -1);
        await moveToRentals(f, 0);
        return { f, dailyLeaseId };
      },
      -3,
      closing(day(-3), day(-1), day(-3)),
      true,
    );
  });

  it.each([
    ["the day", -1, `record ${day(-1)} as "Didn't run" on Home`],
    ["each day", -3, `record each day from ${day(-3)} to ${day(-1)} as "Didn't run" on Home`],
  ])("says to record %s as not run, when it is on hold", async (_n, from, wayOut) => {
    await offersAWayOut(
      async () => {
        const f = await setUp();
        const dailyLeaseId = await daily(f, from, -1);
        await hold(f, from, -1);
        await moveToRentals(f, 0);
        return { f, dailyLeaseId };
      },
      from,
      closing(day(from), day(-1), day(from), wayOut),
      "record",
    );
  });

  it("says to record the day, when it is on hold and the driver has been archived", async () => {
    await offersAWayOut(
      async () => {
        const f = await setUp();
        const dailyLeaseId = await daily(f, -2, -2);
        await hold(f, -2, -2);
        const left = await post(`/api/driver/${f.driverId}/archive`, f.token, { reason: "Left" });
        expect(left.status, await left.clone().text()).toBe(200);
        await moveToRentals(f, 0);
        return { f, dailyLeaseId };
      },
      -2,
      closing(day(-2), day(-2), day(-2), `record ${day(-2)} as "Didn't run" on Home`),
      "record",
    );
  });

  it("offers only the date, when one of its days is not on hold", async () => {
    await offersOnlyTheDate(
      async () => {
        const f = await setUp();
        const dailyLeaseId = await daily(f, -3, -2);
        await hold(f, -3, -3);
        await moveToRentals(f, 0);
        return { f, dailyLeaseId };
      },
      -3,
      closing(day(-3), day(-2), day(-3)),
      true,
    );
  });

  it("offers only the date, when a day on hold is recorded as run", async () => {
    await offersOnlyTheDate(
      async () => {
        const f = await setUp();
        const dailyLeaseId = await daily(f, -3, -2);
        await hold(f, -3, -2);
        await paid(f, dailyLeaseId, -2);
        await moveToRentals(f, 0);
        return { f, dailyLeaseId };
      },
      -3,
      closing(day(-3), day(-2), day(-3)),
      true,
    );
  });

  // (d): what was recorded while the hold stood stops counting when it goes.
  it("offers only the date, when its day was recorded as not run and the hold is gone", async () => {
    await offersOnlyTheDate(
      async () => {
        const f = await setUp();
        const dailyLeaseId = await daily(f, -2, -2);
        const held = await hold(f, -2, -2);
        await notRun(f, dailyLeaseId, -2);
        expect((await post(`/api/trip/${held}/cancel`, f.token, {})).status).toBe(200);
        await moveToRentals(f, 0);
        return { f, dailyLeaseId };
      },
      -2,
      closing(day(-2), day(-2), day(-2)),
      true,
    );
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
    await offersOnlyTheDate(
      async () => {
        const f = await setUp({ periodStart: day(-3), periodEnd: day(300) });
        const dailyLeaseId = await daily(f, -4, -4);
        await hold(f, -4, -4);
        await moveToRentals(f, 0);
        return { f, dailyLeaseId };
      },
      -4,
      closing(day(-4), day(-4), day(-4)),
      true,
    );
  });

  it("offers only the date, when the next daily lease has a day nothing can free", async () => {
    await offersOnlyTheDate(
      async () => {
        const f = await setUp();
        const dailyLeaseId = await daily(f, -3, -3);
        const kamal = await ctx.createDriver(f.businessId, { name: "Kamal Dias" });
        await daily({ ...f, driverId: kamal }, -2, -1);
        await hold(f, -3, -3);
        await moveToRentals(f, 0);
        return { f, dailyLeaseId };
      },
      -3,
      closing(day(-3), day(-3), day(-3)),
      true,
    );
  });

  it("offers only the date, when a closed trip has a later day", async () => {
    await offersOnlyTheDate(
      async () => {
        const f = await setUp();
        const dailyLeaseId = await daily(f, -3, -3);
        await hold(f, -3, -3);
        const closed = await book(f, -2, -2, false);
        expect(
          (await post(`/api/trip/${closed}/close`, f.token, { closingDate: day(-2) })).status,
        ).toBe(200);
        await moveToRentals(f, 0);
        return { f, dailyLeaseId };
      },
      -3,
      closing(day(-3), day(-3), day(-3)),
      true,
    );
  });

  // (f): the daily lease ends before the day, so its own dates would not show it.
  it.each([
    ["which the next driver has on the calendar", "every_day"],
    ["which the calendar does not have at all", "alternate"],
  ] as const)("names the day a driver change dated back left behind, %s", async (_n, pattern) => {
    await offersOnlyTheDate(
      async () => {
        const f = await setUp();
        const dailyLeaseId = await startDaily(db, ctx, f, day(-4), day(0), day(0), pattern);
        await paid(f, dailyLeaseId, -2);
        const next = await changeDriver(ctx, f, dailyLeaseId, day(-3));
        await skipDay(f, next, day(-3));
        await skipDay(f, dailyLeaseId, day(-4));
        await moveToRentals(f, 1);
        return { f, dailyLeaseId };
      },
      -2,
      closing(day(-2), undefined, day(-2)),
      true,
    );
  });
});

describe("closing a rental late over a daily lease's days in a closed month", SLOW, () => {
  /** The month ends on day(-4) with a card nobody recorded on that day, and is closed. */
  const overTheMonthEnd = async (to: number, held: boolean): Promise<Case> => {
    const f = await setUp({ periodStart: day(-20), periodEnd: day(-4) });
    const dailyLeaseId = await daily(f, -4, to);
    for (const on of daysBetween(day(-3), day(-1))) await skipDay(f, dailyLeaseId, on);
    if (held) await hold(f, -4, -4);
    await closeMonth(ctx, f);
    await moveToRentals(f, to + 1);
    return { f, dailyLeaseId };
  };

  it("offers only the date, when the day is not on hold", async () => {
    await offersOnlyTheDate(() => overTheMonthEnd(5, false), -4, closing(day(-4), day(5), day(-4)));
    const { f, dailyLeaseId } = await overTheMonthEnd(5, false);
    expect((await trySkip(f, dailyLeaseId, day(-4))).status).toBe(409);
  });

  it.each([
    ["still running", 5],
    ["that has ended", -1],
  ])("says to record the day, when it is on hold, for a daily lease %s", async (_n, to) => {
    await offersAWayOut(
      () => overTheMonthEnd(to, true),
      -4,
      closing(day(-4), day(to), day(-4), `record ${day(-4)} as "Didn't run" on Home`),
      "record",
    );
  });
});

describe("extending a rental over a daily lease that has not started", SLOW, () => {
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
    ["days after its first", false, 4, day(4), `end the daily lease on ${day(3)}`, "end"],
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
  const starting = (from: string, to: string, taken: string | null, wayOut?: string) =>
    `This vehicle is on a daily lease with Sunil Fernando from ${from} to ${to}, so the rental ` +
    `was not started. ${taken !== null ? `${taken} is taken. ` : ""}Choose other dates` +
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

  it.each([
    ["that is running, from its first day on", -2, 3, -2, 1, "skip", -2],
    ["that is running, from a later day", -2, 3, 1, 3, "end", 1],
    ["that is running, with no last day for the rental", -2, 3, 1, undefined, "end", 1],
    ["that has not started", 2, 4, 1, 4, "skip", 2],
  ] as const)("one %s", async (_n, first, last, from, to, how, taken) => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, first, last);
    await moveToRentals(f, last + 1);
    const wayOut =
      how === "end"
        ? `end the daily lease on ${day(from - 1)}`
        : `skip each daily lease day from ${day(taken)} to ${day(Math.min(to, last))}`;
    await startsOnceFreed(
      { f, dailyLeaseId },
      [from, to],
      starting(day(first), day(last), day(taken), wayOut),
      how,
    );
  });

  it("one that has ended: only other dates, or recording the days when they are on hold", async () => {
    for (const held of [false, true]) {
      const f = await setUp();
      const dailyLeaseId = await daily(f, -3, -2);
      if (held) await hold(f, -3, -2);
      await moveToRentals(f, 0);
      await startsOnceFreed(
        { f, dailyLeaseId },
        [-4, 2],
        starting(
          day(-3),
          day(-2),
          day(-3),
          held
            ? `record each day from ${day(-3)} to ${day(-2)} as "Didn't run" on Home`
            : undefined,
        ),
        held ? "record" : null,
      );
    }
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

  // The calendar holds 90 days; past them a skip is not looked at, only the daily lease's dates.
  it("one that goes on past the calendar: ended, never skipped", async () => {
    const f = await setUp();
    const dailyLeaseId = await daily(f, 2, 200);
    await moveToRentals(f, 201);
    await startsOnceFreed(
      { f, dailyLeaseId },
      [1, undefined],
      starting(day(2), day(200), day(2)),
      null,
    );
    await startsOnceFreed(
      { f, dailyLeaseId },
      [3, undefined],
      starting(day(2), day(200), day(3), `end the daily lease on ${day(2)}`),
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
    await startsOnceFreed(
      { f, dailyLeaseId },
      [100, 103],
      starting(day(1), day(200), null, `end the daily lease on ${addDays(day(100), -1)}`),
      "end",
    );
  });
});
