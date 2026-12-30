import {
  addDays,
  asBusinessDate,
  businessToday,
  newId,
  type BusinessDate,
  type Minor,
} from "@fleetsettle/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { accountingPeriod, dayRecord, vehicleDayAllocation } from "../../src/db/schema.js";
import { closeAccountingPeriod } from "../../src/domain/accounting-period.js";
import { createLeaseDayException } from "../../src/domain/dailyLease.js";
import {
  generateDayCards,
  materializeDailyLeaseHorizon,
} from "../../src/domain/day-card-generation.js";
import { bookTrip } from "../../src/domain/trip.js";
import { confirmOpenDayRecord } from "../../src/queries/day-record.js";
import { listActiveDailyLeasesForCalendar } from "../../src/queries/scheduled.js";
import { get, post } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import {
  daysBetween,
  fleet,
  idOf,
  liveCards,
  moneyOf,
  nothing,
  SLOW,
  startLease,
  type Fleet,
} from "../support/day-cards.js";
import { TestContext } from "../support/factories.js";

const db = writer(TEST_DATABASE_URL);
const other = writer(TEST_DATABASE_URL);
afterAll(async () => {
  await db.$client.end();
  await other.$client.end();
});

const d = asBusinessDate;
const cardDates = async (dailyLeaseId: string) =>
  (await liveCards(db, dailyLeaseId)).map((c) => c.businessDate);

async function book(
  ctx: TestContext,
  f: Fleet,
  dates: { startDate: BusinessDate; endDate: BusinessDate; bookingDate: BusinessDate },
  asHold = false,
) {
  const { tripId } = await bookTrip(db, {
    businessId: f.businessId,
    vehicleId: f.vehicleId,
    ...dates,
    agreedAmountMinor: 0n as Minor,
    driverFeeMinor: 0n as Minor,
    userId: f.userId,
    asHold,
  });
  ctx.trackCreatedTrip(tripId);
  return tripId;
}

/** The month moves on without the app's own close, so only the job can make the cards. */
async function openNextMonth(ctx: TestContext, f: Fleet, periodStart: string, periodEnd: string) {
  await db
    .update(accountingPeriod)
    .set({ status: "closed", closedAt: sql`now()`, closedBy: f.userId })
    .where(eq(accountingPeriod.id, f.periodId));
  return ctx.createOpenPeriod(f.businessId, { periodStart, periodEnd });
}

const NOVEMBER = { periodStart: "2025-11-01", periodEnd: "2025-11-30" };

describe("GAP-276 — day cards after a daily lease's first month", SLOW, () => {
  it("every operating day has a card across two month ends; a charter day and a skipped day have none", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, NOVEMBER);
    const dailyLeaseId = await startLease(db, ctx, f, d("2025-11-10"));
    // Both decided in November, before December has an open month or a card.
    await book(ctx, f, {
      startDate: d("2025-12-24"),
      endDate: d("2025-12-25"),
      bookingDate: d("2025-11-20"),
    });
    const { id: skipId } = await createLeaseDayException(db, {
      businessId: f.businessId,
      dailyLeaseId,
      exceptionDate: d("2025-12-12"),
      userId: f.userId,
    });
    ctx.trackCreatedLeaseDayException(skipId);

    let periodId = f.periodId;
    const atClose: number[] = [];
    // The nights that matter, not every one: each run covers every business in
    // the database, and sixty of them outlast any timeout in CI.
    const closes = ["2025-12-01", "2026-01-05"];
    for (const night of ["2025-11-20", "2025-12-01", "2025-12-20", "2026-01-05"].map(d)) {
      await generateDayCards(db, night);
      if (closes.includes(night)) {
        const closed = await closeAccountingPeriod(db, {
          businessId: f.businessId,
          userId: f.userId,
          periodId,
          today: night,
        });
        periodId = closed.newPeriod.id;
        ctx.trackCreatedPeriod(periodId);
        atClose.push(closed.checklist.unconfirmedDays);
      }
    }

    const expected = daysBetween(d("2025-11-10"), d("2026-01-31")).filter(
      (day) => !["2025-12-12", "2025-12-24", "2025-12-25"].includes(day),
    );
    expect(await cardDates(dailyLeaseId)).toEqual(expected);
    // 21 days of November; December's 31 less the three above.
    expect(atClose).toEqual([21, 28]);

    await ctx.cleanup();
  });

  it("the job alone makes good the days an earlier run missed, back to the start of the open month, and a second run adds nothing", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, NOVEMBER);
    const dailyLeaseId = await startLease(db, ctx, f, d("2025-11-10"));
    const decemberId = await openNextMonth(ctx, f, "2025-12-01", "2025-12-31");
    ctx.trackCreatedPeriod(decemberId);

    // What the old job left on every business: reserved, and no card.
    const november = daysBetween(d("2025-11-10"), d("2025-11-30"));
    expect(await cardDates(dailyLeaseId)).toEqual(november);

    const first = await generateDayCards(db, d("2025-12-10"));
    expect(first.errors.filter((e) => e.sourceId === dailyLeaseId)).toEqual([]);
    const december = daysBetween(d("2025-12-01"), d("2025-12-31"));
    const cards = await liveCards(db, dailyLeaseId);
    expect(cards.map((c) => c.businessDate)).toEqual([...november, ...december]);
    const made = cards.filter((c) => c.businessDate >= "2025-12-01");
    expect(
      made.every(
        (c) =>
          c.state === "open" && c.expectedMinor === 5_000_00n && c.postedPeriodId === decemberId,
      ),
    ).toBe(true);
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);

    await generateDayCards(db, d("2025-12-10"));
    expect((await liveCards(db, dailyLeaseId)).map((c) => c.id)).toEqual(cards.map((c) => c.id));

    await ctx.cleanup();
  });

  it("a lease that ended inside the open month still gets the cards it is missing, and none after its last day", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, NOVEMBER);
    const dailyLeaseId = await ctx.createDailyLease(f.businessId, f.vehicleId, f.driverId, {
      effectiveFrom: "2025-11-03",
      effectiveTo: "2025-11-06",
    });
    ctx.trackGeneratedDailyLeaseCards(dailyLeaseId);

    await generateDayCards(db, d("2025-11-20"));
    expect(await cardDates(dailyLeaseId)).toEqual(daysBetween(d("2025-11-03"), d("2025-11-06")));

    await ctx.cleanup();
  });

  it("a caller that asks for days only up to an earlier end gets no later one, though the lease runs on (GAP-264)", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, NOVEMBER);
    const dailyLeaseId = await ctx.createDailyLease(f.businessId, f.vehicleId, f.driverId, {
      effectiveFrom: "2025-11-01",
    });
    ctx.trackGeneratedDailyLeaseCards(dailyLeaseId);
    const today = d("2025-11-10");
    const [running] = await listActiveDailyLeasesForCalendar(db, today, f.businessId);
    if (running === undefined) throw new Error("the lease is not listed");

    await materializeDailyLeaseHorizon(
      db,
      { ...running, effectiveTo: "2025-11-07" },
      { id: f.periodId, ...NOVEMBER },
      today,
    );
    expect(await cardDates(dailyLeaseId)).toEqual(daysBetween(d("2025-11-01"), d("2025-11-07")));
    await ctx.cleanup();
  });

  it("a day on hold keeps its card (ST-5), and confirming the hold pauses it", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, NOVEMBER);
    const dailyLeaseId = await startLease(db, ctx, f, d("2025-11-10"));
    const day = d("2025-12-03");
    const dates = { startDate: day, endDate: day, bookingDate: d("2025-11-30") };
    const tripId = await book(ctx, f, dates, true);
    ctx.trackCreatedPeriod(await openNextMonth(ctx, f, "2025-12-01", "2025-12-31"));

    await generateDayCards(db, d("2025-12-01"));
    const stateOf = async () =>
      (await liveCards(db, dailyLeaseId)).find((c) => c.businessDate === day)?.state;
    expect(await stateOf()).toBe("open");

    const res = await post(`/api/trip/${tripId}/confirm`, f.token, {});
    expect(res.status).toBe(200);
    expect(await stateOf()).toBe("paused_for_trip");

    await ctx.cleanup();
  });
});

describe("GAP-276 — what a person sees never depends on the job having run", SLOW, () => {
  const today = businessToday();
  const period = { periodStart: addDays(today, -6), periodEnd: addDays(today, 20) };

  /** A lease whose days have no cards: the job never ran. */
  async function leaseWithNoCards(ctx: TestContext) {
    const f = await fleet(db, ctx, period);
    const dailyLeaseId = await ctx.createDailyLease(f.businessId, f.vehicleId, f.driverId, {
      effectiveFrom: addDays(today, -4),
    });
    ctx.trackGeneratedDailyLeaseCards(dailyLeaseId);
    return { ...f, dailyLeaseId };
  }

  it("Earlier days lists them, without the charter day, and Confirm all records them", async () => {
    const ctx = new TestContext(db);
    const f = await leaseWithNoCards(ctx);
    const charter = addDays(today, -2);
    await book(ctx, f, { startDate: charter, endDate: charter, bookingDate: charter });

    const res = await get("/api/day-record", f.token);
    expect(res.status).toBe(200);
    const listed: { id: string; businessDate: string }[] = await res.json();
    const waiting = [addDays(today, -4), addDays(today, -3), addDays(today, -1)];
    expect(listed.map((r) => r.businessDate)).toEqual(waiting);
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);

    listed.forEach((r) => ctx.trackCreatedDayRecord(r.id));
    const confirmed = await post(`/api/day-record/${f.dailyLeaseId}/confirm-week`, f.token, {
      dates: waiting,
    });
    expect(confirmed.status).toBe(200);
    expect((await moneyOf(db, f.businessId)).paid).toEqual([5_000_00n, 5_000_00n, 5_000_00n]);

    await ctx.cleanup();
  });

  it("the close checklist counts them", async () => {
    const ctx = new TestContext(db);
    const f = await leaseWithNoCards(ctx);

    const res = await get("/api/accounting-period/checklist", f.token);
    expect(res.status).toBe(200);
    const { checklist }: { checklist: { unconfirmedDays: number } } = await res.json();
    // Four days gone and today, then the days still to come up to the month's end.
    expect(checklist.unconfirmedDays).toBe(5 + 20);

    await ctx.cleanup();
  });

  it("a day no card can be made for is counted too, never nothing waiting (W-56)", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, period);
    const day = addDays(today, -4);
    const dailyLeaseId = await ctx.createDailyLease(f.businessId, f.vehicleId, f.driverId, {
      effectiveFrom: day,
      effectiveTo: day,
    });
    ctx.trackGeneratedDailyLeaseCards(dailyLeaseId);
    // Voided, and not by a skip somebody undid: it stays the day's answer.
    await ctx.createDayRecord(
      f.businessId,
      f.periodId,
      dailyLeaseId,
      f.vehicleId,
      f.driverId,
      day,
      { voided: true },
    );

    const res = await get("/api/accounting-period/checklist", f.token);
    const { checklist }: { checklist: { unconfirmedDays: number } } = await res.json();
    expect(checklist.unconfirmedDays).toBe(1);

    await ctx.cleanup();
  });

  it("a day recorded for the driver before is not asked for again after a change dated earlier (F-4.7)", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, period);
    const before = await startLease(db, ctx, f, addDays(today, -4));
    await get("/api/day-record", f.token);
    const recorded = addDays(today, -1);
    const res = await post("/api/day-record/confirm", f.token, {
      dailyLeaseId: before,
      businessDate: recorded,
      action: "paid_in_full",
    });
    expect(res.status).toBe(201);
    ctx.trackCreatedDayRecord(await idOf(res));

    const newDriverId = await ctx.createDriver(f.businessId, { name: "Next Driver" });
    const changed = await post(`/api/daily-lease/${before}/change-driver`, f.token, {
      driverId: newDriverId,
      effectiveFrom: addDays(today, -2),
    });
    expect(changed.status).toBe(201);
    const after = await idOf(changed);
    ctx.trackCreatedDailyLease(after);

    const dates = await cardDates(after);
    expect(dates.filter((day) => day <= today)).toEqual([addDays(today, -2), today]);

    await ctx.cleanup();
  });
});

describe("GAP-277 — a day that is not the daily lease's to record", SLOW, () => {
  const today = businessToday();
  const period = { periodStart: addDays(today, -6), periodEnd: addDays(today, 20) };

  async function leaseAnd(ctx: TestContext, asHold: boolean) {
    const f = await fleet(db, ctx, period);
    const dailyLeaseId = await ctx.createDailyLease(f.businessId, f.vehicleId, f.driverId, {
      effectiveFrom: addDays(today, -4),
    });
    ctx.trackGeneratedDailyLeaseCards(dailyLeaseId);
    await book(ctx, f, { startDate: today, endDate: today, bookingDate: today }, asHold);
    return { ...f, dailyLeaseId };
  }

  it.each([
    { action: "paid_in_full" },
    { action: "something_else", earnedMinor: "500000", receivedMinor: "100000" },
    { action: "did_not_run", lostReason: "breakdown" },
  ])(
    "409 DAY_HELD_BY_BOOKING on a charter day with no card, and nothing is written ($action)",
    async (action) => {
      const ctx = new TestContext(db);
      const f = await leaseAnd(ctx, false);

      const res = await post("/api/day-record/confirm", f.token, {
        dailyLeaseId: f.dailyLeaseId,
        businessDate: today,
        ...action,
      });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: "DAY_HELD_BY_BOOKING" });
      expect(await liveCards(db, f.dailyLeaseId)).toEqual([]);
      expect(await moneyOf(db, f.businessId)).toEqual(nothing);

      await ctx.cleanup();
    },
  );

  it("refuses an open card on a charter day too", async () => {
    const ctx = new TestContext(db);
    const f = await leaseAnd(ctx, false);
    await ctx.createDayRecord(
      f.businessId,
      f.periodId,
      f.dailyLeaseId,
      f.vehicleId,
      f.driverId,
      today,
    );

    const res = await post("/api/day-record/confirm", f.token, {
      dailyLeaseId: f.dailyLeaseId,
      businessDate: today,
      action: "paid_in_full",
    });
    expect(res.status).toBe(409);
    expect((await liveCards(db, f.dailyLeaseId)).map((c) => c.state)).toEqual(["open"]);
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);

    await ctx.cleanup();
  });

  it("a hold does not stop the day being recorded (ST-5)", async () => {
    const ctx = new TestContext(db);
    const f = await leaseAnd(ctx, true);

    const res = await post("/api/day-record/confirm", f.token, {
      dailyLeaseId: f.dailyLeaseId,
      businessDate: today,
      action: "paid_in_full",
    });
    expect(res.status).toBe(201);
    ctx.trackCreatedDayRecord(await idOf(res));

    await ctx.cleanup();
  });

  it("409 DAY_NOT_YET_ELIGIBLE after the business's today; today itself is recorded, and reserves the day", async () => {
    const ctx = new TestContext(db);
    const f = await fleet(db, ctx, period);
    const dailyLeaseId = await ctx.createDailyLease(f.businessId, f.vehicleId, f.driverId);
    const confirm = (businessDate: string) =>
      post("/api/day-record/confirm", f.token, {
        dailyLeaseId,
        businessDate,
        action: "paid_in_full",
      });

    const tomorrow = await confirm(addDays(today, 1));
    expect(tomorrow.status).toBe(409);
    expect(await tomorrow.json()).toMatchObject({ code: "DAY_NOT_YET_ELIGIBLE" });
    expect(await liveCards(db, dailyLeaseId)).toEqual([]);
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);

    const res = await confirm(today);
    expect(res.status).toBe(201);
    ctx.trackCreatedDayRecord(await idOf(res));
    const reserved = await db
      .select({ businessDate: vehicleDayAllocation.businessDate })
      .from(vehicleDayAllocation)
      .where(eq(vehicleDayAllocation.sourceId, dailyLeaseId));
    expect(reserved).toEqual([{ businessDate: today }]);

    await ctx.cleanup();
  });
});

/**
 * The other side of each race is held open in its own transaction while the
 * confirm runs up against it: a second connection, so the two really overlap.
 */
describe("confirming a day while its card changes underneath", SLOW, () => {
  const today = businessToday();
  const period = { periodStart: addDays(today, -6), periodEnd: addDays(today, 20) };

  async function whileHeldOpen(
    change: (tx: Parameters<Parameters<typeof other.transaction>[0]>[0]) => Promise<unknown>,
    confirm: () => Promise<Response>,
  ): Promise<Response> {
    const { answer } = await other.transaction(async (tx) => {
      await change(tx);
      const started = confirm();
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      // Wrapped, so leaving the transaction does not wait for the answer.
      return { answer: started };
    });
    return await answer;
  }

  async function openDay(ctx: TestContext) {
    const f = await fleet(db, ctx, period);
    const dailyLeaseId = await ctx.createDailyLease(f.businessId, f.vehicleId, f.driverId);
    ctx.trackGeneratedDailyLeaseCards(dailyLeaseId);
    const confirm = async () =>
      post("/api/day-record/confirm", f.token, {
        dailyLeaseId,
        businessDate: today,
        action: "paid_in_full",
      });
    return { ...f, dailyLeaseId, confirm };
  }
  const voided = (userId: string) => ({
    voidedAt: sql`now()`,
    voidedReason: "Day individually skipped",
    voidedBy: userId,
  });

  it("GAP-282 — a card voided between the read and the write is refused, and no money is recorded", async () => {
    const ctx = new TestContext(db);
    const f = await openDay(ctx);
    const cardId = await ctx.createDayRecord(
      f.businessId,
      f.periodId,
      f.dailyLeaseId,
      f.vehicleId,
      f.driverId,
      today,
    );
    const res = await whileHeldOpen(
      (tx) => tx.update(dayRecord).set(voided(f.userId)).where(eq(dayRecord.id, cardId)),
      f.confirm,
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "DAY_RECORD_VOIDED" });
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);

    await ctx.cleanup();
  });

  it("GAP-282 — the write itself passes over a voided card, whatever was read before it", async () => {
    const ctx = new TestContext(db);
    const f = await openDay(ctx);
    const cardId = await ctx.createDayRecord(
      f.businessId,
      f.periodId,
      f.dailyLeaseId,
      f.vehicleId,
      f.driverId,
      today,
      { voided: true },
    );
    const written = await confirmOpenDayRecord(db, cardId, {
      state: "ran_paid_full",
      earnedMinor: 5_000_00n,
      expectedMinor: 5_000_00n,
      postedPeriodId: f.periodId,
      belongsToPeriodId: null,
    });
    expect(written).toBeUndefined();

    await ctx.cleanup();
  });

  it("GAP-276 — the job makes the card as it is tapped: the tap is recorded, not answered with an open card", async () => {
    const ctx = new TestContext(db);
    const f = await openDay(ctx);
    const cardId = newId();
    const res = await whileHeldOpen(
      (tx) =>
        tx.insert(dayRecord).values({
          id: cardId,
          businessId: f.businessId,
          dailyLeaseId: f.dailyLeaseId,
          vehicleId: f.vehicleId,
          driverId: f.driverId,
          businessDate: today,
          expectedMinor: 5_000_00n,
          postedPeriodId: f.periodId,
        }),
      f.confirm,
    );
    ctx.trackCreatedDayRecord(cardId);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ id: cardId, state: "ran_paid_full" });
    expect(await moneyOf(db, f.businessId)).toEqual({ owed: [5_000_00n], paid: [5_000_00n] });

    await ctx.cleanup();
  });

  it("GAP-277 — a trip takes the day as it is tapped: refused, and no money is recorded", async () => {
    const ctx = new TestContext(db);
    const f = await openDay(ctx);
    const tripSource = newId();
    const res = await whileHeldOpen(
      (tx) =>
        tx.insert(vehicleDayAllocation).values({
          id: newId(),
          businessId: f.businessId,
          vehicleId: f.vehicleId,
          businessDate: today,
          arrangement: "C",
          sourceType: "trip",
          sourceId: tripSource,
        }),
      f.confirm,
    );
    ctx.trackGeneratedLeaseCalendar(tripSource);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "DAY_HELD_BY_BOOKING" });
    expect(await moneyOf(db, f.businessId)).toEqual(nothing);

    await ctx.cleanup();
  });
});
