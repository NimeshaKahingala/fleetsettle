import type { BusinessDate } from "@fleetsettle/shared";
import { asBusinessDate, businessToday } from "@fleetsettle/shared";
import { asc, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import {
  accountingPeriod,
  adjustment,
  billingPeriod,
  lease,
  mileageAssessmentSplit,
  obligation,
} from "../../src/db/schema.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { bearer, post, request } from "../support/client.js";
import { idOf, SLOW } from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";
import { rentals, type RentalSetup } from "../support/rentals.js";

/**
 * GAP-310, F-2.6: closing a rental takes off the rent already raised for every
 * month of it that begins after the closing date.
 *
 * Every rental here starts on 12 Jan 2026, so its months are 12 Jan to 11 Feb
 * (31 days), 12 Feb to 11 Mar (28) and 12 Mar to 11 Apr (31). The rent is 70,000
 * a month, the deposit 20,000, the allowance 100 km a day and 50 a km beyond it.
 */
const db = writer(TEST_DATABASE_URL);
const ctx = new TestContext(db);
afterAll(async () => {
  await ctx.cleanup();
  await db.$client.end();
}, 120_000);

const { bookTrip, rentalOf } = rentals(db, ctx);
const on = asBusinessDate;
const RENT = 7_000_000n;
const FIRST = on("2026-01-12");
const LAST_OF_FIRST_MONTH = on("2026-02-11");

interface Setup extends RentalSetup {
  userId: string;
}

async function setup(month = { periodStart: "2026-01-01", periodEnd: "2026-12-31" }) {
  const businessId = await ctx.createBusiness();
  const periodId = await ctx.createOpenPeriod(businessId, month);
  const vehicleId = await ctx.createVehicle(businessId);
  await ctx.setVehicleArrangement(vehicleId, "A", { effectiveFrom: "2025-01-01" });
  const nimal = await ctx.createCustomer(businessId, { name: "Nimal Perera" });
  const kamala = await ctx.createCustomer(businessId, { name: "Kamala Silva" });
  const { userId, asgardeoSub } = await mintUser(db, ctx, businessId, "owner");
  const token = await signAccessToken(asgardeoSub);
  return { businessId, periodId, vehicleId, nimal, kamala, token, userId } satisfies Setup;
}

/** A rental billed for this many months, as the nightly job leaves one nobody has closed. */
async function rental(
  f: Setup,
  { months = 1, from = FIRST, to, ...over }: Record<string, unknown> & RentalOptions = {},
) {
  const res = await post("/api/lease", f.token, {
    ...rentalOf(f, f.nimal, to === undefined ? [from] : [from, to]),
    billingDay: 12,
    ...over,
  });
  expect(res.status, await res.clone().text()).toBe(201);
  const id = await idOf(res);
  ctx.trackCreatedLease(id);
  for (let month = 2; month <= months; month += 1) await billNextMonth(f, id);
  return id;
}
interface RentalOptions {
  months?: number;
  from?: BusinessDate;
  to?: BusinessDate;
}
async function billNextMonth(f: Setup, id: string) {
  const res = await post(`/api/lease/${id}/billing-period`, f.token);
  expect(res.status, await res.clone().text()).toBe(201);
}

interface Closed {
  finalPeriod: { amountMinor: string; allowanceKm: number | null; daysCount: number };
  laterRentNotOwed?: { periodCount: number; amountMinor: string };
}
const tryClose = (f: Setup, id: string, closingDate: BusinessDate, how: object = {}) =>
  post(`/api/lease/${id}/close`, f.token, { closingDate, finalPeriodMode: "full", ...how });
async function close(f: Setup, id: string, closingDate: BusinessDate, how: object = {}) {
  const res = await tryClose(f, id, closingDate, how);
  expect(res.status, await res.clone().text()).toBe(200);
  const answer: Closed = await res.json();
  return answer;
}

/** Each month's rent due of one rental, first month first. */
const duesOf = (id: string) =>
  db
    .select({
      id: obligation.id,
      amount: obligation.amountMinor,
      settled: obligation.settledMinor,
      waived: obligation.waivedMinor,
      voidedAt: obligation.voidedAt,
    })
    .from(obligation)
    .innerJoin(billingPeriod, eq(billingPeriod.id, obligation.sourceId))
    .where(eq(billingPeriod.leaseId, id))
    .orderBy(asc(billingPeriod.seq));
const amounts = async (id: string) => (await duesOf(id)).map((d) => d.amount);
const settled = async (id: string) => (await duesOf(id)).map((d) => d.settled);
const dueAt = async (id: string, month: number) => (await duesOf(id))[month - 1]?.id ?? "";

const entriesOf = (f: Setup) =>
  db.select().from(adjustment).where(eq(adjustment.businessId, f.businessId));

/** Everything a close can write for one rental. Equal before and after means nothing was recorded. */
const stateOf = async (f: Setup, id: string) => ({
  dues: await duesOf(id),
  entries: await entriesOf(f),
  rental: await db.select().from(lease).where(eq(lease.id, id)),
  periods: await db.select().from(billingPeriod).where(eq(billingPeriod.leaseId, id)),
});

async function getJson<T>(f: Setup, path: string): Promise<T> {
  const res = await request(path, bearer(f.token));
  expect(res.status, await res.clone().text()).toBe(200);
  return res.json();
}
const unpaid = async (f: Setup, id: string) =>
  (await getJson<{ totalUnpaidMinor: string }>(f, `/api/lease/${id}/closure-summary`))
    .totalUnpaidMinor;

async function pay(f: Setup, amountMinor: string) {
  const res = await post("/api/payment", f.token, {
    direction: "received",
    partyType: "customer",
    partyId: f.nimal,
    amountMinor,
    occurredOn: "2026-02-12",
    method: "cash",
  });
  expect(res.status, await res.clone().text()).toBe(201);
  const id = await idOf(res);
  ctx.trackCreatedPayment(id);
  return id;
}
async function takeBack(f: Setup, paymentId: string, differenceMinor: string) {
  const res = await post(`/api/payment/${paymentId}/correct`, f.token, {
    differenceMinor,
    bearer: "back_to_arrears",
    reason: "To close the rental",
    correctedOn: "2026-02-12",
  });
  expect(res.status, await res.clone().text()).toBe(200);
  const { correctionId }: { correctionId: string } = await res.json();
  ctx.trackCreatedPaymentCorrection(correctionId);
}
async function adjust(f: Setup, obligationId: string, type: string, amount: string, sign: number) {
  const res = await post("/api/adjustment", f.token, {
    obligationId,
    adjustmentType: type,
    amountMinor: amount,
    sign,
    occurredOn: "2026-02-12",
  });
  expect(res.status, await res.clone().text()).toBe(201);
}

describe("closing a rental billed for months after its last day", SLOW, () => {
  it("an ordinary next-morning close: the rent raised that night is not owed", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    expect(await amounts(id)).toEqual([RENT, RENT]);
    const answer = await close(f, id, LAST_OF_FIRST_MONTH, { finalPeriodMode: "days_used" });
    expect(answer.finalPeriod).toMatchObject({ amountMinor: "7000000", daysCount: 31 });
    expect(answer.laterRentNotOwed).toEqual({ periodCount: 1, amountMinor: "7000000" });
    expect(await amounts(id)).toEqual([RENT, 0n]);
    expect(await unpaid(f, id)).toBe("7000000");
  });

  it("one that ended months ago and was never closed owes for its one month", async () => {
    const f = await setup();
    const id = await rental(f, {
      from: on("2026-07-01"),
      to: on("2026-07-31"),
      rentAmountMinor: "3100000",
      months: 4,
    });
    expect(await amounts(id)).toEqual([3_100_000n, 3_100_000n, 3_100_000n, 3_100_000n]);
    const answer = await close(f, id, on("2026-07-31"));
    expect(answer.laterRentNotOwed).toEqual({ periodCount: 3, amountMinor: "9300000" });
    expect(await amounts(id)).toEqual([3_100_000n, 0n, 0n, 0n]);
    expect(await unpaid(f, id)).toBe("3100000");
  });

  // 10 days of 31: 70,000 x 10 / 31.
  it.each([
    ["the days used", { finalPeriodMode: "days_used" }, 2_258_065n],
    ["the full period", { finalPeriodMode: "full" }, RENT],
    ["an agreed figure", { finalPeriodMode: "agreed", agreedAmountMinor: "3000000" }, 3_000_000n],
    [
      "a higher agreed figure",
      { finalPeriodMode: "agreed", agreedAmountMinor: "8000000" },
      8_000_000n,
    ],
  ])("charged %s: the month closed in is as before, every later one is nothing", async (...row) => {
    const [, how, first] = row;
    const [f, g] = [await setup(), await setup()];
    const [id, alone] = [await rental(f, { months: 3 }), await rental(g)];
    const answer = await close(f, id, on("2026-01-21"), how);
    const same = await close(g, alone, on("2026-01-21"), how);
    expect(await amounts(id)).toEqual([first, 0n, 0n]);
    expect(await amounts(alone)).toEqual([first]);
    expect(await unpaid(f, id)).toBe(first.toString());

    expect(answer.laterRentNotOwed).toEqual({ periodCount: 2, amountMinor: "14000000" });
    expect(same).not.toHaveProperty("laterRentNotOwed");
    const figures = ({ amountMinor, allowanceKm, daysCount }: Closed["finalPeriod"]) => ({
      amountMinor,
      allowanceKm,
      daysCount,
    });
    expect(figures(answer.finalPeriod)).toEqual(figures(same.finalPeriod));
    expect(figures(same.finalPeriod)).toEqual({
      amountMinor: first.toString(),
      allowanceKm: 1000,
      daysCount: 10,
    });
  });

  it("closed on the first day of a month keeps that month and takes off only the next", async () => {
    const f = await setup();
    const id = await rental(f, { months: 3 });
    await close(f, id, on("2026-02-12"));
    expect(await amounts(id)).toEqual([RENT, RENT, 0n]);
  });

  it("with no later month writes nothing it did not write before", async () => {
    const f = await setup();
    const id = await rental(f);
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(Object.keys(answer)).toEqual(["finalPeriod"]);
    expect(await amounts(id)).toEqual([RENT]);
    expect(await entriesOf(f)).toEqual([]);
  });

  it("keeps each due and its month as they were, corrected by an entry that says why", async () => {
    const f = await setup();
    const id = await rental(f, { months: 3 });
    const before = await stateOf(f, id);
    await close(f, id, LAST_OF_FIRST_MONTH);
    const after = await stateOf(f, id);
    expect(after.dues.map((d) => [d.id, d.voidedAt])).toEqual(before.dues.map((d) => [d.id, null]));
    expect(after.periods).toEqual(before.periods);
    expect(after.entries).toHaveLength(2);
    expect(after.entries.map((e) => e.obligationId).sort()).toEqual(
      before.dues
        .slice(1)
        .map((d) => d.id)
        .sort(),
    );
    for (const entry of after.entries) {
      expect(entry).toMatchObject({
        adjustmentType: "agreed_discount",
        amountMinor: RENT,
        sign: -1,
        occurredOn: businessToday(),
        createdBy: f.userId,
        reason: "The rental ended on 2026-02-11, before this month of it began",
      });
    }
    // Nobody was let off anything, so it is not goodwill given.
    const goodwill = await getJson<{ totalMinor: string }>(
      f,
      `/api/reports/goodwill?from=2026-01-01&to=${businessToday()}`,
    );
    expect(goodwill.totalMinor).toBe("0");
  });

  it("the entry can be taken back, which makes that month owed again", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    await close(f, id, LAST_OF_FIRST_MONTH);
    const [entry] = await entriesOf(f);
    const res = await post(`/api/adjustment/${entry?.id ?? ""}/void`, f.token, {
      reason: "Closed on the wrong date",
    });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await amounts(id)).toEqual([RENT, RENT]);
  });

  it("belongs to another business (404), or is asked for by a driver (403): nothing changes", async () => {
    const [f, stranger] = [await setup(), await setup()];
    const id = await rental(f, { months: 2 });
    const before = await stateOf(f, id);
    const theirs = await tryClose({ ...f, token: stranger.token }, id, LAST_OF_FIRST_MONTH);
    expect(theirs.status).toBe(404);
    const linked = await mintLinkedDriver(db, ctx, await ctx.createDriver(f.businessId));
    const token = await signAccessToken(linked.asgardeoSub);
    expect((await tryClose({ ...f, token }, id, LAST_OF_FIRST_MONTH)).status).toBe(403);
    expect(await stateOf(f, id)).toEqual(before);
  });
});

describe("money and other entries on a month after the last day", SLOW, () => {
  it("a payment on it refuses the close whole, and once moved is the customer's in advance", async () => {
    const f = await setup();
    const id = await rental(f, { months: 3 });
    const paymentId = await pay(f, "17500000");
    expect(await settled(id)).toEqual([RENT, RENT, 3_500_000n]);
    const before = await stateOf(f, id);

    const res = await tryClose(f, id, LAST_OF_FIRST_MONTH);
    expect(res.status).toBe(400);
    const said = await res.text();
    expect(said).toContain("Rs 105,000 has been recorded against rent for after 2026-02-11");
    expect(said).toContain("Correct the payment it came from by that amount, then close");
    expect(await stateOf(f, id)).toEqual(before);

    await takeBack(f, paymentId, "10500000");
    await close(f, id, LAST_OF_FIRST_MONTH);
    expect([await amounts(id), await settled(id)]).toEqual([
      [RENT, 0n, 0n],
      [RENT, 0n, 0n],
    ]);
    // Entered again, it is not income for a month nobody had: it waits for the next rent.
    await pay(f, "10500000");
    expect(await settled(id)).toEqual([RENT, 0n, 0n]);
    const next = await rental(f, { from: on("2026-03-01"), months: 2 });
    expect(await settled(next)).toEqual([RENT, 3_500_000n]);
  });

  it("an overpayment that went to it by itself refuses the close too", async () => {
    const f = await setup();
    const id = await rental(f);
    await pay(f, "7500000");
    await billNextMonth(f, id);
    expect(await settled(id)).toEqual([RENT, 500_000n]);
    const res = await tryClose(f, id, LAST_OF_FIRST_MONTH);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Rs 5,000 has been recorded");
    expect(await amounts(id)).toEqual([RENT, RENT]);
  });

  it("a payment for the months the customer had is not touched", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    await pay(f, "7000000");
    await close(f, id, LAST_OF_FIRST_MONTH);
    expect([await amounts(id), await settled(id)]).toEqual([
      [RENT, 0n],
      [RENT, 0n],
    ]);
    expect(await unpaid(f, id)).toBe("0");
  });

  it("a write-off on it refuses the close until it is undone", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    const written = await post("/api/write-off", f.token, {
      obligationId: await dueAt(id, 2),
      partyType: "customer",
      partyCustomerId: f.nimal,
      amountMinor: "1000000",
      reason: "Not worth chasing",
      writtenOffOn: "2026-02-12",
    });
    expect(written.status, await written.clone().text()).toBe(201);
    const writeOffId = await idOf(written);
    ctx.trackCreatedWriteOff(writeOffId);
    const before = await stateOf(f, id);
    const res = await tryClose(f, id, LAST_OF_FIRST_MONTH);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Undo the write-off first");
    expect(await stateOf(f, id)).toEqual(before);

    const undone = await post(`/api/write-off/${writeOffId}/void`, f.token, { reason: "Mistake" });
    expect(undone.status, await undone.clone().text()).toBe(200);
    await close(f, id, LAST_OF_FIRST_MONTH);
    expect(await amounts(id)).toEqual([RENT, 0n]);
  });

  it("a waiver on it stays, and a late fee on it goes with the rent", async () => {
    const f = await setup();
    const id = await rental(f, { months: 3 });
    await adjust(f, await dueAt(id, 2), "waiver", "1000000", -1);
    await adjust(f, await dueAt(id, 3), "late_fee", "50000", 1);
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer.laterRentNotOwed).toEqual({ periodCount: 2, amountMinor: "13050000" });
    expect((await duesOf(id)).map((d) => [d.amount, d.waived])).toEqual([
      [RENT, 0n],
      [1_000_000n, 1_000_000n],
      [0n, 0n],
    ]);
    expect(await unpaid(f, id)).toBe("7000000");
  });

  it("off-road days credited in it before the close leave nothing owed, and none are credited after", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    const offRoad = async () => {
      const opened = await post("/api/incident", f.token, {
        vehicleId: f.vehicleId,
        leaseId: id,
        occurredOn: "2026-02-14",
      });
      expect(opened.status, await opened.clone().text()).toBe(201);
      const incidentId = await idOf(opened);
      ctx.trackCreatedIncident(incidentId);
      return post(`/api/incident/${incidentId}/off-road`, f.token, {
        offRoadFrom: "2026-02-14",
        offRoadTo: "2026-02-20",
        rentTreatment: "credit_days",
      });
    };
    expect((await offRoad()).status).toBe(200);
    expect(await amounts(id)).toEqual([RENT, 5_250_000n]); // 7 of 28 days
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer.laterRentNotOwed).toEqual({ periodCount: 1, amountMinor: "5250000" });
    expect((await offRoad()).status).toBe(400);
    expect(await amounts(id)).toEqual([RENT, 0n]);
  });

  it("the deposit is applied only to what is still owed, and a late charge stands", async () => {
    const f = await setup();
    const id = await rental(f, { months: 3 });
    await close(f, id, LAST_OF_FIRST_MONTH);
    const applied = await post(`/api/lease/${id}/settle-deposit`, f.token, {
      action: "apply",
      occurredOn: "2026-02-12",
    });
    expect(applied.status, await applied.clone().text()).toBe(200);
    expect(await settled(id)).toEqual([2_000_000n, 0n, 0n]);
    const fine = await post("/api/post-closure-charge", f.token, {
      partyType: "customer",
      partyCustomerId: f.nimal,
      sourceType: "lease",
      sourceId: id,
      amountMinor: "150000",
      dueOn: "2026-02-20",
    });
    expect(fine.status, await fine.clone().text()).toBe(201);
    const { obligationId }: { obligationId: string } = await fine.json();
    ctx.trackCreatedPostClosureCharge(obligationId);
    expect(await unpaid(f, id)).toBe("5150000");
  });
});

describe("mileage", SLOW, () => {
  const read = (f: Setup, leaseId: string, readingKm: number, readOn: string) =>
    post("/api/mileage-assessment", f.token, { leaseId, readingKm, readOn, source: "in_person" });
  interface Assessed {
    combinedAllowanceKm: number;
    excessKm: number;
    excessAmountMinor: string;
    splits: unknown[];
  }

  it("a reading entered after the close gives no allowance for months after the last day", async () => {
    const f = await setup();
    const id = await rental(f, { months: 3 });
    await close(f, id, LAST_OF_FIRST_MONTH);
    // Handed over at 1,000 km, so 4,000 driven against 31 days at 100.
    const res = await read(f, id, 5000, "2026-04-15");
    expect(res.status, await res.clone().text()).toBe(201);
    const body: Assessed = await res.json();
    expect(body).toMatchObject({
      combinedAllowanceKm: 3100,
      excessKm: 900,
      excessAmountMinor: "4500000",
    });
    expect(body.splits).toEqual([]);
    expect(await unpaid(f, id)).toBe("11500000");
  });

  it("the closing reading is measured against the month it closes, as before", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    const answer = await close(f, id, on("2026-01-21"), {
      finalPeriodMode: "days_used",
      closingOdometerKm: 2300,
      odometerSource: "at_return",
    });
    expect(answer.finalPeriod.allowanceKm).toBe(1000);
    // 1,300 driven, 10 days at 100: 300 km at 50, beside 22,580.65 of rent.
    expect(await unpaid(f, id)).toBe((2_258_065n + 1_500_000n).toString());
  });

  it("a charge from a reading already taken after the closing date is left for a person to settle", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    // 7,000 driven against 59 days at 100: 1,100 km at 50.
    const res = await read(f, id, 8000, "2026-03-11");
    expect(res.status, await res.clone().text()).toBe(201);
    await close(f, id, LAST_OF_FIRST_MONTH);
    expect(await amounts(id)).toEqual([RENT, 0n]);
    expect(await unpaid(f, id)).toBe((RENT + 5_500_000n).toString());
    const splits = await db
      .select({ minor: mileageAssessmentSplit.apportionedExcessMinor })
      .from(mileageAssessmentSplit)
      .innerJoin(billingPeriod, eq(billingPeriod.id, mileageAssessmentSplit.billingPeriodId))
      .where(eq(billingPeriod.leaseId, id));
    expect(splits.reduce((sum, s) => sum + s.minor, 0n)).toBe(5_500_000n);
  });
});

describe("the months the money is reported in", SLOW, () => {
  /** Closes the month that is open and opens the next. */
  async function nextMonth(f: Setup, periodStart: string, periodEnd: string) {
    await db
      .update(accountingPeriod)
      .set({ status: "closed" })
      .where(eq(accountingPeriod.businessId, f.businessId));
    return ctx.createOpenPeriod(f.businessId, { periodStart, periodEnd });
  }
  async function earned(f: Setup, periodId: string) {
    const { vehicles } = await getJson<{ vehicles: { vehicleId: string; earnedMinor: string }[] }>(
      f,
      `/api/reports/vehicle-month?periodId=${periodId}`,
    );
    return vehicles.find((v) => v.vehicleId === f.vehicleId)?.earnedMinor;
  }

  it("the entry is made in the open month, and a month the customer never had earns nothing", async () => {
    const f = await setup({ periodStart: "2026-01-01", periodEnd: "2026-01-31" });
    const id = await rental(f);
    const february = await nextMonth(f, "2026-02-01", "2026-02-28");
    await billNextMonth(f, id);
    const march = await nextMonth(f, "2026-03-01", "2026-03-31");
    await billNextMonth(f, id);
    ctx.trackCreatedLease(id); // Again, so what it wrote goes before those months do.
    expect([
      await earned(f, f.periodId),
      await earned(f, february),
      await earned(f, march),
    ]).toEqual(["7000000", "7000000", "7000000"]);

    await close(f, id, LAST_OF_FIRST_MONTH);
    expect((await entriesOf(f)).map((e) => [e.postedPeriodId, e.belongsToPeriodId])).toEqual([
      [march, null],
      [march, null],
    ]);
    expect(await earned(f, f.periodId)).toBe("7000000");
    expect(["0", undefined]).toContain(await earned(f, february));
    expect(["0", undefined]).toContain(await earned(f, march));

    const owing = await getJson<{ outstandingMinor: string }[]>(f, "/api/reports/receivables");
    expect(owing.map((r) => r.outstandingMinor)).toEqual(["7000000"]);
  });

  it("with no month open is refused whole", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    const before = await stateOf(f, id);
    await db
      .update(accountingPeriod)
      .set({ status: "closed" })
      .where(eq(accountingPeriod.id, f.periodId));
    const res = await tryClose(f, id, LAST_OF_FIRST_MONTH);
    expect(res.status).toBe(409);
    const { code }: { code: string } = await res.json();
    expect(code).toBe("PERIOD_CLOSED");
    expect(await stateOf(f, id)).toEqual(before);
  });
});

describe("together or not at all", SLOW, () => {
  it("a close refused over a booked trip leaves the later rent as it was", async () => {
    const f = await setup();
    const id = await rental(f, { to: on("2026-02-20"), months: 3 });
    await bookTrip(f, on("2026-02-25"), on("2026-02-26"));
    const before = await stateOf(f, id);
    // The trip is looked at last, after the rent for 12 Mar was taken off.
    expect((await tryClose(f, id, on("2026-03-01"))).status).toBe(409);
    expect(await stateOf(f, id)).toEqual(before);
  });

  /**
   * The next month's rent being raised while the rental is closed. Whichever is
   * first, no rent for after the last day is owed. The two requests have a
   * connection each in CI; on one connection they only ever run in turn, so there
   * this proves the two orders and not the lock on the rental (GAP-350).
   */
  it("rent being raised at the same moment is refused, or taken off", async () => {
    const f = await setup();
    const id = await rental(f);
    const [closed, raised] = await Promise.all([
      tryClose(f, id, LAST_OF_FIRST_MONTH),
      post(`/api/lease/${id}/billing-period`, f.token),
    ]);
    expect(closed.status).toBe(200);
    expect([201, 400]).toContain(raised.status);
    expect(await amounts(id)).toEqual(raised.status === 201 ? [RENT, 0n] : [RENT]);
  });
});
