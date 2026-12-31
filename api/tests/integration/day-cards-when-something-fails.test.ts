import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { writer, type Tx, type Writer } from "../../src/db/client.js";
import {
  accountingPeriod,
  dailyLease,
  dayRecord,
  driver,
  leaseDayException,
  trip as tripTable,
  vehicleDayAllocation,
} from "../../src/db/schema.js";
import { confirmDay } from "../../src/domain/confirmDay.js";
import {
  generateDayCards,
  materializeDailyLeaseHorizon,
} from "../../src/domain/day-card-generation.js";
import { changeDailyLeaseDriver, changeDailyLeaseRate } from "../../src/domain/dailyLease.js";
import {
  addDays,
  asBusinessDate,
  monthEnd,
  newId,
  type BusinessDate,
  type Minor,
} from "@fleetsettle/shared";
import type * as DailyLeaseQueries from "../../src/queries/dailyLease.js";
import type * as DayRecordQueries from "../../src/queries/day-record.js";
import type * as ScheduledQueries from "../../src/queries/scheduled.js";
import { post } from "../support/client.js";
import {
  AROUND_TODAY,
  closeMonth,
  confirmPaid,
  day,
  daysBetween,
  earlierDays,
  fleet,
  leaseWithNoCards,
  liveCards,
  moneyOf,
  nothing,
  SLOW,
  startLease,
  unconfirmedAtClose,
  type Fleet,
} from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * What happens between two steps of the real code: another person's write, or
 * a failure. The database and every query are real; each hook only runs
 * something at the moment named. That needs no second connection, so these
 * cannot pass or fail by timing.
 */
const hooks = vi.hoisted(() => ({
  /** After the daily leases are listed, before any is worked on. */
  leasesListed: undefined as (() => Promise<unknown>) | undefined,
  /** After a lease's days are planned, before the days are locked. */
  daysPlanned: undefined as ((tx: Tx) => Promise<unknown>) | undefined,
  /** After a move has read and locked the vehicle's daily leases. */
  leasesLocked: undefined as ((tx: Tx) => Promise<unknown>) | undefined,
  /** In place of writing a lease's cards. */
  writingCards: undefined as ((dailyLeaseId: string) => void) | undefined,
  /** While a confirm waits for its daily lease: what whoever held it did, and finished. */
  leaseAwaited: undefined as ((tx: Tx) => Promise<unknown>) | undefined,
  /** The next read of a day's card finds nothing. */
  cardNotSeenYet: false,
  /** Before a confirm writes to the card it read. */
  recordingCard: undefined as ((tx: Tx, cardId: string) => Promise<unknown>) | undefined,
}));
vi.mock("../../src/queries/scheduled.js", async (importActual) => {
  const real = await importActual<typeof ScheduledQueries>();
  return {
    ...real,
    listActiveDailyLeasesForCalendar: async (
      ...args: Parameters<typeof real.listActiveDailyLeasesForCalendar>
    ) => {
      const listed = await real.listActiveDailyLeasesForCalendar(...args);
      await hooks.leasesListed?.();
      return listed;
    },
    lockDailyLeaseEnd: async (...args: Parameters<typeof real.lockDailyLeaseEnd>) => {
      const meanwhile = hooks.leaseAwaited;
      hooks.leaseAwaited = undefined;
      await meanwhile?.(args[0]);
      return real.lockDailyLeaseEnd(...args);
    },
    lockDayHolders: async (...args: Parameters<typeof real.lockDayHolders>) => {
      await hooks.daysPlanned?.(args[0]);
      return real.lockDayHolders(...args);
    },
    insertDayRecordsIdempotent: async (
      ...args: Parameters<typeof real.insertDayRecordsIdempotent>
    ) => {
      const [first] = args[1];
      if (first) hooks.writingCards?.(first.dailyLeaseId);
      return real.insertDayRecordsIdempotent(...args);
    },
  };
});
vi.mock("../../src/queries/dailyLease.js", async (importActual) => {
  const real = await importActual<typeof DailyLeaseQueries>();
  return {
    ...real,
    listDailyLeasesWithDaysFrom: async (
      ...args: Parameters<typeof real.listDailyLeasesWithDaysFrom>
    ) => {
      const found = await real.listDailyLeasesWithDaysFrom(...args);
      if (args[4]) await hooks.leasesLocked?.(args[0] as Tx);
      return found;
    },
  };
});
vi.mock("../../src/queries/day-record.js", async (importActual) => {
  const real = await importActual<typeof DayRecordQueries>();
  return {
    ...real,
    findDayRecordByLeaseAndDate: async (
      ...args: Parameters<typeof real.findDayRecordByLeaseAndDate>
    ) => {
      if (hooks.cardNotSeenYet) {
        hooks.cardNotSeenYet = false;
        return undefined;
      }
      return real.findDayRecordByLeaseAndDate(...args);
    },
    confirmOpenDayRecord: async (...args: Parameters<typeof real.confirmOpenDayRecord>) => {
      await hooks.recordingCard?.(args[0] as Tx, args[1]);
      return real.confirmOpenDayRecord(...args);
    },
  };
});
afterEach(() => {
  hooks.leasesListed = undefined;
  hooks.daysPlanned = undefined;
  hooks.leasesLocked = undefined;
  hooks.writingCards = undefined;
  hooks.leaseAwaited = undefined;
  hooks.cardNotSeenYet = false;
  hooks.recordingCard = undefined;
  vi.restoreAllMocks();
});

const db = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
});

const cardDates = async (dailyLeaseId: string) =>
  (await liveCards(db, dailyLeaseId)).map((c) => c.businessDate);
const errorsOf = async (dailyLeaseId: string) =>
  (await generateDayCards(db, day(0), 10)).errors.filter((e) => e.sourceId === dailyLeaseId);

describe("the close makes its own cards, with no job run at all", SLOW, () => {
  // A set day, not the real one: which month it falls in is the point here.
  // Only the date is set: the database driver still needs its timers.
  const itIs = (today: BusinessDate) =>
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${today}T09:00:00+05:30`) });
  afterEach(() => {
    vi.useRealTimers();
  });
  const month = (firstDay: BusinessDate) => ({
    periodStart: firstDay,
    periodEnd: monthEnd(firstDay),
  });
  const daysOf = (firstDay: BusinessDate) => daysBetween(firstDay, monthEnd(firstDay));
  /** The days that have a card in one month's books. */
  async function postedTo(dailyLeaseId: string, periodId: string) {
    const cards = await liveCards(db, dailyLeaseId);
    return cards.filter((c) => c.postedPeriodId === periodId).map((c) => c.businessDate);
  }

  it.each([
    ["2027-01-01", "2026-12-01"],
    ["2027-01-02", "2026-12-01"],
    ["2027-01-03", "2026-12-01"],
    ["2028-02-29", "2028-01-01"],
    ["2028-03-01", "2028-02-01"],
  ])(
    "on %s, for the month from %s: that month's before it is counted, and the new month's once it is open",
    async (now, closing) => {
      const [today, closingStart] = [asBusinessDate(now), asBusinessDate(closing)];
      const lastDay = monthEnd(closingStart);
      itIs(today);
      const ctx = new TestContext(db);
      const f = await fleet(db, ctx, month(closingStart));
      const dailyLeaseId = await leaseWithNoCards(ctx, f, addDays(lastDay, -2));

      const { newPeriod, checklist } = await closeMonth(ctx, f);
      expect(checklist.unconfirmedDays).toBe(3);
      expect(await postedTo(dailyLeaseId, f.periodId)).toEqual(
        daysBetween(addDays(lastDay, -2), lastDay),
      );
      // The days gone by, today, and the rest of the month (F-4.2).
      const newCards = await postedTo(dailyLeaseId, newPeriod.id);
      expect(newCards).toContain(today);
      expect(newCards).toEqual(daysOf(addDays(lastDay, 1)));
      await ctx.cleanup();
    },
  );

  it("two months behind: a day after the open month's end waits for its own month to open (F-4.2)", async () => {
    itIs(asBusinessDate("2027-01-02"));
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, month(asBusinessDate("2026-11-01")));
    const dailyLeaseId = await leaseWithNoCards(ctx, f, asBusinessDate("2026-11-29"));

    const { newPeriod: december } = await closeMonth(ctx, f);
    expect(await postedTo(dailyLeaseId, december.id)).toEqual(daysOf(asBusinessDate("2026-12-01")));
    // Two in November and December's: January, today included, has none yet.
    expect(await liveCards(db, dailyLeaseId)).toHaveLength(2 + 31);

    const { newPeriod: january } = await closeMonth(ctx, { ...f, periodId: december.id });
    expect(await postedTo(dailyLeaseId, january.id)).toEqual(daysOf(asBusinessDate("2027-01-01")));
    await ctx.cleanup();
  });
});

describe("cards that cannot be made", SLOW, () => {
  /** Two vehicles, four unrecorded days each; making the first one's cards fails. */
  async function oneOfTwoFails(ctx: TestContext) {
    const f = await fleet(db, ctx, AROUND_TODAY);
    const failing = await leaseWithNoCards(ctx, f, day(-3));
    const other = {
      ...f,
      vehicleId: await ctx.createVehicle(f.businessId, { registration: "WP CAR-2" }),
      driverId: await ctx.createDriver(f.businessId, { name: "Second Driver" }),
    };
    const working = await leaseWithNoCards(ctx, other, day(-3));
    hooks.writingCards = (dailyLeaseId) => {
      if (dailyLeaseId === failing) throw new Error("the cards could not be written");
    };
    const log = vi.spyOn(console, "log");
    const logged = () =>
      log.mock.calls.map(String).filter((line) => line.includes("day_cards_not_made"));
    return { f, failing, working, logged };
  }

  it("Home still answers, with the other vehicle's days; the checklist counts the days that got no card; each failure is logged", async () => {
    const ctx = new TestContext(db);
    const { f, failing, working, logged } = await oneOfTwoFails(ctx);
    const listed = await earlierDays(f);
    expect(listed.map((r) => [r.dailyLeaseId, r.businessDate])).toEqual(
      daysBetween(day(-3), day(-1)).map((date) => [working, date]),
    );
    expect(logged()).toHaveLength(1);
    expect(logged()[0]).toContain(failing);

    expect(await unconfirmedAtClose(f)).toBe(8);
    expect(logged()).toHaveLength(2);
    await ctx.cleanup();
  });

  it("the month still closes, once, and counts them", async () => {
    const ctx = new TestContext(db);
    const { f, failing, working } = await oneOfTwoFails(ctx);
    const { checklist } = await closeMonth(ctx, f);
    expect(checklist.unconfirmedDays).toBe(8);
    const [closed] = await db
      .select({ status: accountingPeriod.status })
      .from(accountingPeriod)
      .where(eq(accountingPeriod.id, f.periodId));
    expect(closed?.status).toBe("closed");
    expect(await cardDates(failing)).toEqual([]);
    expect((await cardDates(working)).filter((date) => date <= day(0))).toHaveLength(4);
    await ctx.cleanup();
  });

  it("even the list of leases failing does not take Home down with it", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    await leaseWithNoCards(ctx, f, day(-3));
    hooks.leasesListed = () => Promise.reject(new Error("the read failed"));
    expect(await earlierDays(f)).toEqual([]);
    await ctx.cleanup();
  });

  it("nor stop the month closing, with the days still counted", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    await leaseWithNoCards(ctx, f, day(-3));
    // The first read only, which is the one that makes the closing month's cards.
    hooks.leasesListed = () => {
      hooks.leasesListed = undefined;
      return Promise.reject(new Error("the read failed"));
    };
    expect((await closeMonth(ctx, f)).checklist.unconfirmedDays).toBe(4);
    await ctx.cleanup();
  });

  it("the nightly job reports a real failure", async () => {
    const ctx = new TestContext(db);
    const { failing, working } = await oneOfTwoFails(ctx);
    const { errors } = await generateDayCards(db, day(0), 10);
    expect(errors.filter((e) => [failing, working].includes(e.sourceId))).toEqual([
      {
        sourceType: "daily_lease",
        sourceId: failing,
        message: "the cards could not be written",
      },
    ]);
    expect(await cardDates(working)).not.toEqual([]);
    await ctx.cleanup();
  });
});

describe("something changes after the leases are listed", SLOW, () => {
  async function listedThen(ctx: TestContext, change: (f: Fleet, id: string) => Promise<unknown>) {
    const f = await fleet(db, ctx, AROUND_TODAY);
    const dailyLeaseId = await leaseWithNoCards(ctx, f, day(-3));
    hooks.leasesListed = async () => {
      hooks.leasesListed = undefined;
      await change(f, dailyLeaseId);
    };
    return { f, dailyLeaseId };
  }

  it("the driver is archived: nothing to do, not a failure", async () => {
    const ctx = new TestContext(db);
    const { dailyLeaseId } = await listedThen(ctx, (f) =>
      db
        .update(driver)
        .set({ voidedAt: sql`now()`, voidedReason: "Left", voidedBy: f.userId })
        .where(eq(driver.id, f.driverId)),
    );
    expect(await errorsOf(dailyLeaseId)).toEqual([]);
    expect(await cardDates(dailyLeaseId)).toEqual([]);
    await ctx.cleanup();
  });

  it("the lease is ended: no card and no reservation past its last day", async () => {
    const ctx = new TestContext(db);
    const { dailyLeaseId } = await listedThen(ctx, (_f, id) =>
      db
        .update(dailyLease)
        .set({ effectiveTo: day(-2) })
        .where(eq(dailyLease.id, id)),
    );
    expect(await errorsOf(dailyLeaseId)).toEqual([]);
    expect(await cardDates(dailyLeaseId)).toEqual([day(-3), day(-2)]);
    const reserved = await db
      .select({ businessDate: vehicleDayAllocation.businessDate })
      .from(vehicleDayAllocation)
      .where(eq(vehicleDayAllocation.sourceId, dailyLeaseId));
    expect(reserved.map((r) => r.businessDate).sort()).toEqual([day(-3), day(-2)]);
    await ctx.cleanup();
  });

  it("the lease is gone altogether: nothing is reserved in its name", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const gone = newId();
    ctx.trackGeneratedDailyLeaseCards(gone);
    await materializeDailyLeaseHorizon(
      db,
      {
        id: gone,
        businessId: f.businessId,
        vehicleId: f.vehicleId,
        driverId: f.driverId,
        patternType: "every_day",
        patternWeekdays: null,
        effectiveFrom: day(-3),
        effectiveTo: null,
      },
      null,
      day(0),
    );
    const reserved = await db
      .select({ id: vehicleDayAllocation.id })
      .from(vehicleDayAllocation)
      .where(eq(vehicleDayAllocation.vehicleId, f.vehicleId));
    expect(reserved).toEqual([]);
    await ctx.cleanup();
  });

  it("a trip takes a day after the days were planned: it gets no card", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    const dailyLeaseId = await leaseWithNoCards(ctx, f, day(-3));
    const trip = newId();
    ctx.trackGeneratedLeaseCalendar(trip);
    hooks.daysPlanned = async (tx) => {
      hooks.daysPlanned = undefined;
      // The day's one live reservation passes to the trip.
      await tx
        .update(vehicleDayAllocation)
        .set({ arrangement: "C", sourceType: "trip", sourceId: trip })
        .where(
          sql`${vehicleDayAllocation.sourceId} = ${dailyLeaseId} AND ${vehicleDayAllocation.businessDate} = ${day(-2)}`,
        );
    };
    await earlierDays(f);
    expect(await cardDates(dailyLeaseId)).toEqual([day(-3), day(-1), day(0)]);
    await ctx.cleanup();
  });
});

describe("GAP-292, GAP-293: a move or a cancellation meets something else", SLOW, () => {
  it("the driver was changed while the move waited for the daily lease: the new driver's is ended too", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    ctx.trackCreatedVehicle(f.vehicleId);
    const before = await startLease(db, ctx, f, day(-5), day(0));
    const driverId = await ctx.createDriver(f.businessId, { name: "Next Driver" });
    let after = "";
    // What the wait lets in: the move's first read is from before this.
    hooks.leasesLocked = async (tx) => {
      hooks.leasesLocked = undefined;
      const changed = await changeDailyLeaseDriver(tx as unknown as Writer, {
        businessId: f.businessId,
        dailyLeaseId: before,
        newDriverId: driverId,
        effectiveFrom: day(-2),
        today: day(0),
        userId: f.userId,
      });
      after = changed.id;
    };
    const moved = await post(`/api/vehicle/${f.vehicleId}/arrangement`, f.token, {
      arrangement: "A",
      effectiveFrom: day(1),
    });
    expect(moved.status).toBe(201);
    ctx.trackCreatedDailyLease(after);
    const lastDays = await db
      .select({ id: dailyLease.id, effectiveTo: dailyLease.effectiveTo })
      .from(dailyLease)
      .where(eq(dailyLease.vehicleId, f.vehicleId))
      .orderBy(dailyLease.effectiveFrom);
    expect(lastDays).toEqual([
      { id: before, effectiveTo: day(-3) },
      { id: after, effectiveTo: day(0) },
    ]);
    await ctx.cleanup();
  });

  it("giving a trip's days back fails: the cancellation fails with it, and the trip stands", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, AROUND_TODAY);
    await leaseWithNoCards(ctx, f, day(-5));
    const booked = await post("/api/trip", f.token, {
      vehicleId: f.vehicleId,
      startDate: day(-3),
      endDate: day(-2),
    });
    expect(booked.status).toBe(201);
    const { id: tripId }: { id: string } = await booked.json();
    ctx.trackCreatedTrip(tripId);
    hooks.writingCards = () => {
      throw new Error("the cards could not be written");
    };
    expect((await post(`/api/trip/${tripId}/cancel`, f.token, {})).status).toBe(500);
    const [row] = await db
      .select({ status: tripTable.status })
      .from(tripTable)
      .where(eq(tripTable.id, tripId));
    expect(row?.status).toBe("booked");
    await ctx.cleanup();
  });
});

describe("something changes under a tap", SLOW, () => {
  async function openDay(ctx: TestContext) {
    const f = await fleet(db, ctx, AROUND_TODAY);
    const dailyLeaseId = await leaseWithNoCards(ctx, f, day(-3));
    return { f, dailyLeaseId };
  }

  it("the day was skipped since the tap was checked: refused, with no card and no money", async () => {
    const ctx = new TestContext(db);
    const { f, dailyLeaseId } = await openDay(ctx);
    const skipId = newId();
    await db.insert(leaseDayException).values({
      id: skipId,
      businessId: f.businessId,
      dailyLeaseId,
      exceptionDate: day(-1),
    });
    ctx.trackCreatedLeaseDayException(skipId);
    // Past the handler's own check, which is what a skip a moment later gets past.
    const tap = confirmDay(db, {
      businessId: f.businessId,
      dailyLeaseId,
      vehicleId: f.vehicleId,
      driverId: f.driverId,
      businessDate: day(-1),
      today: day(0),
      userId: f.userId,
      action: { kind: "paid_in_full" },
    });
    await expect(tap).rejects.toMatchObject({ code: "DAY_RECORD_VOIDED" });
    expect(await cardDates(dailyLeaseId)).toEqual([]);
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);
    await ctx.cleanup();
  });

  it.each([
    ["with no card yet", false],
    ["with its card made", true],
  ])(
    "the amount changed while the tap waited, %s: the day is recorded at the new one",
    async (_, hasCard) => {
      const ctx = new TestContext(db);
      const { f, dailyLeaseId } = await openDay(ctx);
      if (hasCard) {
        const args = [f.businessId, f.periodId, dailyLeaseId, f.vehicleId, f.driverId] as const;
        await ctx.createDayRecord(...args, day(-1));
      }
      hooks.leaseAwaited = (tx) =>
        // Its own transaction inside this one, so one connection is enough.
        changeDailyLeaseRate(tx as unknown as Writer, {
          businessId: f.businessId,
          dailyLeaseId,
          effectiveFrom: day(-2),
          dailyLeaseAmountMinor: 6_000_00n as Minor,
          today: day(0),
        });
      const res = await confirmPaid(f, dailyLeaseId, day(-1));
      expect(res.status).toBe(201);
      const recorded: { id: string } = await res.json();
      ctx.trackCreatedDayRecord(recorded.id);
      expect(recorded).toMatchObject({
        expectedMinor: "600000",
        earnedMinor: "600000",
        receivedMinor: "600000",
      });
      expect(await moneyOf(db, f.businessId)).toEqual({ owed: [6_000_00n], paid: [6_000_00n] });
      await ctx.cleanup();
    },
  );

  it("the job made the card since the tap looked for one: the tap is recorded on it", async () => {
    const ctx = new TestContext(db);
    const { f, dailyLeaseId } = await openDay(ctx);
    const args = [f.businessId, f.periodId, dailyLeaseId, f.vehicleId, f.driverId] as const;
    const cardId = await ctx.createDayRecord(...args, day(-1));
    ctx.trackCreatedDayRecord(cardId);
    hooks.cardNotSeenYet = true;
    const res = await confirmPaid(f, dailyLeaseId, day(-1));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: cardId, state: "ran_paid_full" });
    expect(await moneyOf(db, f.businessId)).toEqual({ owed: [5_000_00n], paid: [5_000_00n] });
    await ctx.cleanup();
  });

  it("the card was voided since the tap read it: refused, never answered as already recorded", async () => {
    const ctx = new TestContext(db);
    const { f, dailyLeaseId } = await openDay(ctx);
    const args = [f.businessId, f.periodId, dailyLeaseId, f.vehicleId, f.driverId] as const;
    await ctx.createDayRecord(...args, day(-1));
    hooks.recordingCard = (tx, cardId) =>
      tx
        .update(dayRecord)
        .set({ voidedAt: sql`now()`, voidedReason: "Changed", voidedBy: f.userId })
        .where(eq(dayRecord.id, cardId));
    const res = await confirmPaid(f, dailyLeaseId, day(-1));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "DAY_RECORD_VOIDED" });
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);
    await ctx.cleanup();
  });
});
