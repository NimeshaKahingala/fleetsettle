import type { BusinessDate, Minor } from "@fleetsettle/shared";
import { asBusinessDate, businessToday, format, newId } from "@fleetsettle/shared";
import { and, asc, eq, isNull } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import {
  accountingPeriod,
  adjustment,
  billingPeriod,
  lease,
  deposit,
  depositMovement,
  mileageAssessmentSplit,
  obligation,
  payment,
  paymentAllocation,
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
  creditUsedMinor?: string;
  keptAsCreditMinor?: string;
  depositPutBackMinor?: string;
  laterRentWrittenOffMinor?: string;
  laterRentLostMinor?: string;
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
  periods: await db
    .select()
    .from(billingPeriod)
    .where(eq(billingPeriod.leaseId, id))
    .orderBy(asc(billingPeriod.seq)),
  payments: await paymentsOf(f),
  uses: await db
    .select({ row: paymentAllocation })
    .from(paymentAllocation)
    .innerJoin(payment, eq(payment.id, paymentAllocation.paymentId))
    .where(eq(payment.businessId, f.businessId))
    .orderBy(asc(paymentAllocation.id)),
  deposits: await db
    .select()
    .from(deposit)
    .where(eq(deposit.businessId, f.businessId))
    .orderBy(asc(deposit.id)),
  movements: await db
    .select()
    .from(depositMovement)
    .where(eq(depositMovement.businessId, f.businessId))
    .orderBy(asc(depositMovement.id)),
});
const paymentsOf = (f: Setup) =>
  db.select().from(payment).where(eq(payment.businessId, f.businessId)).orderBy(asc(payment.id));
/** What the customer has paid and nothing has used: DM §10.2's own sum. */
async function credit(f: Setup) {
  let total = 0n;
  for (const p of await paymentsOf(f)) {
    if (p.status === "reversed" || p.partyCustomerId !== f.nimal) continue;
    const live = await db
      .select({ amount: paymentAllocation.amountMinor })
      .from(paymentAllocation)
      .where(and(eq(paymentAllocation.paymentId, p.id), isNull(paymentAllocation.voidedAt)));
    total += p.amountMinor - live.reduce((sum, a) => sum + a.amount, 0n);
  }
  return total;
}

async function anotherVehicle(f: Setup, registration = "TEST-SECOND") {
  const vehicleId = await ctx.createVehicle(f.businessId, { registration });
  await ctx.setVehicleArrangement(vehicleId, "A", { effectiveFrom: "2025-01-01" });
  return vehicleId;
}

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
const correct = (f: Setup, paymentId: string, differenceMinor: string, bearer: string) =>
  post(`/api/payment/${paymentId}/correct`, f.token, {
    differenceMinor,
    bearer,
    reason: "Counted wrong",
    correctedOn: "2026-02-12",
  });
async function takeTheLoss(f: Setup, paymentId: string, differenceMinor: string) {
  const res = await correct(f, paymentId, differenceMinor, "absorbed_loss");
  expect(res.status, await res.clone().text()).toBe(200);
  const { correctionId }: { correctionId: string } = await res.json();
  ctx.trackCreatedPaymentCorrection(correctionId);
}
async function writeOff(
  f: Setup,
  obligationId: string,
  amountMinor: string,
  vehicleId: string | null = f.vehicleId,
) {
  const res = await post("/api/write-off", f.token, {
    obligationId,
    partyType: "customer",
    partyCustomerId: f.nimal,
    ...(vehicleId !== null ? { vehicleId } : {}),
    amountMinor,
    reason: "Not worth chasing",
    writtenOffOn: "2026-02-12",
  });
  expect(res.status, await res.clone().text()).toBe(201);
  const id = await idOf(res);
  ctx.trackCreatedWriteOff(id);
  return id;
}
const depositOf = async (f: Setup, id: string) =>
  getJson<{ id: string; heldMinor: string; status: string }>(f, `/api/lease/${id}/deposit`);
async function useDeposit(f: Setup, id: string, obligationId: string, amountMinor: string) {
  const { id: depositId } = await depositOf(f, id);
  const res = await post(`/api/deposit/${depositId}/movement`, f.token, {
    movementType: "applied",
    amountMinor,
    occurredOn: "2026-02-12",
    obligationId,
  });
  expect(res.status, await res.clone().text()).toBe(200);
}
/** Somebody who may close a rental and may not correct a payment. */
async function asManager(f: Setup): Promise<Setup> {
  const { userId, asgardeoSub } = await mintUser(db, ctx, f.businessId, "manager");
  return { ...f, userId, token: await signAccessToken(asgardeoSub) };
}
const cash = (f: Setup) =>
  getJson<{ partners: unknown[]; depositsHeldMinor: string }>(f, "/api/reports/cash-position");
/** Closes the month that is open and opens the next. */
async function nextMonth(f: Setup, periodStart: string, periodEnd: string) {
  await db
    .update(accountingPeriod)
    .set({ status: "closed" })
    .where(eq(accountingPeriod.businessId, f.businessId));
  return ctx.createOpenPeriod(f.businessId, { periodStart, periodEnd });
}
async function month(f: Setup, periodId: string) {
  const { vehicles } = await getJson<{
    vehicles: { vehicleId: string; earnedMinor: string; costsMinor: string }[];
  }>(f, `/api/reports/vehicle-month?periodId=${periodId}`);
  return vehicles.find((v) => v.vehicleId === f.vehicleId);
}
const earned = async (f: Setup, periodId: string) => (await month(f, periodId))?.earnedMinor;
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

  it("nothing on a month taken off can be undone or added afterwards, as on a cancelled rental", async () => {
    const f = await setup();
    const id = await rental(f, { months: 3 });
    await adjust(f, await dueAt(id, 2), "waiver", "1000000", -1);
    await close(f, id, LAST_OF_FIRST_MONTH);
    const after = await stateOf(f, id);
    expect(after.entries).toHaveLength(3); // the waiver, and one for each month
    for (const entry of after.entries) {
      const res = await post(`/api/adjustment/${entry.id}/void`, f.token, { reason: "Mistake" });
      expect(res.status).toBe(400);
      expect(await res.text()).toContain("ended on 2026-02-11, before this month of it began");
    }
    const added = await post("/api/adjustment", f.token, {
      obligationId: await dueAt(id, 3),
      adjustmentType: "extra_charge",
      amountMinor: "100000",
      sign: 1,
      occurredOn: "2026-02-12",
    });
    expect(added.status).toBe(400);
    expect(await stateOf(f, id)).toEqual(after);

    // Nor once it is closed out. The month the customer had can still be corrected.
    expect((await post(`/api/lease/${id}/close-out`, f.token, {})).status).toBe(200);
    const [first] = after.entries;
    expect(
      (await post(`/api/adjustment/${first?.id ?? ""}/void`, f.token, { reason: "Mistake" }))
        .status,
    ).toBe(400);
    await adjust(f, await dueAt(id, 1), "goodwill", "500000", -1);
    expect(await amounts(id)).toEqual([6_500_000n, 1_000_000n, 0n]);
  });

  it("a later month still owed on a rental closed before this can be taken off by hand", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    // As closing left it before GAP-310: ended, with the next month still due.
    await db
      .update(lease)
      .set({ status: "closing", endDate: LAST_OF_FIRST_MONTH })
      .where(eq(lease.id, id));
    await adjust(f, await dueAt(id, 2), "agreed_discount", "3000000", -1);
    expect(await amounts(id)).toEqual([RENT, 4_000_000n]);
    // Still owed on, and the guard holds all the same: only downwards.
    const [entry] = await entriesOf(f);
    const undone = await post(`/api/adjustment/${entry?.id ?? ""}/void`, f.token, { reason: "No" });
    expect(undone.status).toBe(400);
    await adjust(f, await dueAt(id, 2), "agreed_discount", "4000000", -1);
    expect(await amounts(id)).toEqual([RENT, 0n]);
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
  it("paid a month ahead: closed in one step by a manager, and the money is the customer's credit", async () => {
    const owner = await setup();
    const id = await rental(owner);
    await pay(owner, "14000000");
    await billNextMonth(owner, id); // the nightly job, which spends the overpayment on it
    expect(await settled(id)).toEqual([RENT, RENT]);
    const f = await asManager(owner);
    const [cashBefore, before] = [await cash(owner), await stateOf(owner, id)];

    const paymentId = before.payments[0]?.id ?? "";
    expect((await correct(f, paymentId, "7000000", "back_to_arrears")).status).toBe(403);
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer).toMatchObject({
      laterRentNotOwed: { periodCount: 1, amountMinor: "7000000" },
      keptAsCreditMinor: "7000000",
    });
    expect([await amounts(id), await settled(id)]).toEqual([
      [RENT, 0n],
      [RENT, 0n],
    ]);
    expect(await credit(f)).toBe(RENT);
    expect(await unpaid(f, id)).toBe("0");

    // The payment is as it came in, and each holder still has what they had.
    const after = await stateOf(f, id);
    expect(after.payments).toEqual(before.payments);
    expect(await cash(owner)).toEqual(cashBefore);
    const undone = after.uses.filter(({ row }) => row.voidedAt !== null);
    expect(undone.map(({ row }) => [row.amountMinor, row.voidedReason, row.voidedBy])).toEqual([
      [RENT, "The rental ended on 2026-02-11, before this month of it began", f.userId],
    ]);

    // It pays for the next rental's first month by itself.
    const next = await rental(f, { from: on("2026-03-01"), months: 2 });
    expect(await settled(next)).toEqual([RENT, 0n]);
    expect(await credit(f)).toBe(0n);
  });

  it("two payments, and a part payment: all of what was after the last day comes back", async () => {
    const f = await setup();
    const id = await rental(f, { months: 3 });
    await pay(f, "10000000");
    await pay(f, "7500000");
    expect(await settled(id)).toEqual([RENT, RENT, 3_500_000n]);
    const { payments } = await stateOf(f, id);
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer.laterRentNotOwed).toEqual({ periodCount: 2, amountMinor: "14000000" });
    expect(answer.keptAsCreditMinor).toBe("10500000");
    expect(await settled(id)).toEqual([RENT, 0n, 0n]);
    expect(await credit(f)).toBe(10_500_000n);
    expect(await paymentsOf(f)).toEqual(payments);
  });

  it("one payment for two rentals: the other rental's month stays paid", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    const other = await rental(
      { ...f, vehicleId: await anotherVehicle(f) },
      {
        from: on("2026-02-20"),
      },
    );
    await pay(f, "21000000");
    expect([await settled(id), await settled(other)]).toEqual([[RENT, RENT], [RENT]]);
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer.keptAsCreditMinor).toBe("7000000");
    expect([await settled(id), await settled(other)]).toEqual([[RENT, 0n], [RENT]]);
    expect(await amounts(other)).toEqual([RENT]);
    expect(await credit(f)).toBe(RENT);
  });

  it.each([
    ["the days used", { finalPeriodMode: "days_used" }, 2_258_065n],
    [
      "a lower agreed figure",
      { finalPeriodMode: "agreed", agreedAmountMinor: "3000000" },
      3_000_000n,
    ],
    ["nothing", { finalPeriodMode: "agreed", agreedAmountMinor: "0" }, 0n],
    ["the full period", { finalPeriodMode: "full" }, RENT],
  ])("the month closed in, already paid, charged %s: the rest is credit", async (...row) => {
    const [, how, charged] = row;
    const f = await setup();
    const id = await rental(f, { months: 2 });
    await pay(f, "10000000");
    const answer = await close(f, id, on("2026-01-21"), how);
    expect(answer.finalPeriod.amountMinor).toBe(charged.toString());
    expect(answer.keptAsCreditMinor).toBe((10_000_000n - charged).toString());
    expect([await amounts(id), await settled(id)]).toEqual([
      [charged, 0n],
      [charged, 0n],
    ]);
    expect(await credit(f)).toBe(10_000_000n - charged);
    expect(await unpaid(f, id)).toBe("0");
  });

  it("the month closed in, paid by a payment since lost whole: charged less, and nobody's credit", async () => {
    const f = await setup();
    const id = await rental(f);
    await takeTheLoss(f, await pay(f, "7000000"), "7000000");
    const answer = await close(f, id, on("2026-01-21"), { finalPeriodMode: "days_used" });
    expect(Object.keys(answer)).toEqual(["finalPeriod"]);
    expect([await amounts(id), await settled(id)]).toEqual([[2_258_065n], [2_258_065n]]);
    expect([await credit(f), await unpaid(f, id)]).toEqual([0n, "0"]);
  });

  it("a month closed in and part paid, by less than the new charge, keeps its payment", async () => {
    const f = await setup();
    const id = await rental(f);
    await pay(f, "2000000");
    const answer = await close(f, id, on("2026-01-21"), { finalPeriodMode: "days_used" });
    expect(answer).not.toHaveProperty("keptAsCreditMinor");
    expect(await settled(id)).toEqual([2_000_000n]);
    expect(await unpaid(f, id)).toBe("258065");
  });

  it("a month closed in and settled from the deposit cannot be charged less than that", async () => {
    const f = await setup();
    const id = await rental(f);
    await useDeposit(f, id, await dueAt(id, 1), "2000000");
    await pay(f, "5000000");
    const before = await stateOf(f, id);
    const low = { finalPeriodMode: "agreed", agreedAmountMinor: "1000000" };
    const res = await tryClose(f, id, on("2026-01-21"), low);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain(`Rs ${format(2_000_000n as Minor)} of this month's rent`);
    expect(await stateOf(f, id)).toEqual(before);
    const answer = await close(f, id, on("2026-01-21"), { ...low, agreedAmountMinor: "2000000" });
    expect(answer.keptAsCreditMinor).toBe("5000000");
    expect((await depositOf(f, id)).heldMinor).toBe("0");
  });

  it("credit from the close pays a mileage charge from the closing reading first", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    await pay(f, "14000000");
    // 1,300 driven in 10 days at 100: 300 km at 50. The figure is what is left after it.
    const answer = await close(f, id, on("2026-01-21"), {
      closingOdometerKm: 2300,
      odometerSource: "at_return",
    });
    expect(answer).toMatchObject({ creditUsedMinor: "1500000", keptAsCreditMinor: "5500000" });
    expect(await credit(f)).toBe(RENT - 1_500_000n);
    expect(await unpaid(f, id)).toBe("0");
  });

  it("a deposit used for it is held again, once the month it was used in is still open", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    await useDeposit(f, id, await dueAt(id, 2), "2000000");
    expect(await depositOf(f, id)).toMatchObject({ heldMinor: "0", status: "applied" });
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer).toMatchObject({
      laterRentNotOwed: { periodCount: 1, amountMinor: "7000000" },
      depositPutBackMinor: "2000000",
    });
    expect(answer).not.toHaveProperty("keptAsCreditMinor");
    expect([await amounts(id), await settled(id)]).toEqual([
      [RENT, 0n],
      [0n, 0n],
    ]);
    expect(await depositOf(f, id)).toMatchObject({ heldMinor: "2000000", status: "held" });
    expect((await cash(f)).depositsHeldMinor).toBe("2000000");
    const refund = await post(`/api/lease/${id}/settle-deposit`, f.token, {
      action: "refund",
      occurredOn: "2026-02-12",
    });
    expect(refund.status, await refund.clone().text()).toBe(200);
  });

  // GAP-279: a settlement sent again with the same key records nothing.
  it("a repeat of a settlement the close undid part of is refused, and the next one is still recorded once", async () => {
    const f = await setup();
    const other = await rental(
      { ...f, vehicleId: await anotherVehicle(f) },
      { from: on("2026-01-05"), to: on("2026-01-20"), rentAmountMinor: "3000000" },
    );
    const id = await rental(f, { months: 2 });
    const paid = { requestKey: newId() };
    const payIt = () =>
      post("/api/payment", f.token, {
        direction: "received",
        partyType: "customer",
        partyId: f.nimal,
        amountMinor: "9500000",
        occurredOn: "2026-02-12",
        method: "cash",
        ...paid,
      });
    const first = await payIt();
    expect(first.status, await first.clone().text()).toBe(201);
    const paymentId = await idOf(first);
    ctx.trackCreatedPayment(paymentId);

    await close(f, other, on("2026-01-20"));
    const settle = (action: string, requestKey: string) =>
      post(`/api/lease/${other}/settle-deposit`, f.token, {
        action,
        occurredOn: "2026-02-12",
        requestKey,
      });
    // 20,000 of the other rental's deposit: 5,000 to this one's first month, 15,000 to its second.
    const apply = newId();
    const applied = await settle("apply", apply);
    expect(applied.status, await applied.clone().text()).toBe(200);
    const appliedOnce = await stateOf(f, id);
    expect((await settle("apply", apply)).status).toBe(200);
    expect(await stateOf(f, id)).toEqual(appliedOnce);
    expect(await settled(id)).toEqual([RENT, 1_500_000n]);

    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer.depositPutBackMinor).toBe("1500000");
    expect(await depositOf(f, other)).toMatchObject({ heldMinor: "1500000", status: "held" });
    const closed = await stateOf(f, id);

    // The one that carries the key still stands; what was applied with it does not.
    const repeated = await settle("apply", apply);
    expect(repeated.status).toBe(409);
    expect(await repeated.json()).toMatchObject({ code: "REQUEST_KEY_REUSED" });
    // The payment stands as it was entered, so its repeat is answered with it.
    const paidAgain = await payIt();
    expect([paidAgain.status, await idOf(paidAgain)]).toEqual([201, paymentId]);
    expect(await stateOf(f, id)).toEqual(closed);

    const refund = newId();
    const refunded = await settle("refund", refund);
    expect(refunded.status, await refunded.clone().text()).toBe(200);
    const after = await stateOf(f, id);
    expect(after.movements).toHaveLength(closed.movements.length + 1);
    expect(await (await settle("refund", refund)).json()).toEqual(await refunded.json());
    expect(await stateOf(f, id)).toEqual(after);
    expect(await depositOf(f, other)).toMatchObject({ heldMinor: "0" });
  });

  it("a payment sent again after the close is answered with where its money is now", async () => {
    const f = await setup();
    const other = await rental(
      { ...f, vehicleId: await anotherVehicle(f) },
      { from: on("2026-01-05"), to: on("2026-01-20"), rentAmountMinor: "3000000" },
    );
    const id = await rental(f, { months: 2 });
    const requestKey = newId();
    const payIt = async () => {
      const res = await post("/api/payment", f.token, {
        direction: "received",
        partyType: "customer",
        partyId: f.nimal,
        amountMinor: "15000000",
        occurredOn: "2026-02-12",
        method: "cash",
        requestKey,
      });
      expect(res.status, await res.clone().text()).toBe(201);
      const answer: { id: string; allocations: unknown; unallocatedMinor: string } =
        await res.json();
      return answer;
    };
    const on5Jan = { obligationId: await dueAt(other, 1), kind: "rent", dueOn: "2026-01-05" };
    const on12Jan = { obligationId: await dueAt(id, 1), kind: "rent", dueOn: "2026-01-12" };
    const on12Feb = { obligationId: await dueAt(id, 2), kind: "rent", dueOn: "2026-02-12" };
    const first = await payIt();
    ctx.trackCreatedPayment(first.id);
    expect([first.allocations, first.unallocatedMinor]).toEqual([
      [
        { ...on5Jan, amountMinor: "3000000", status: "paid" },
        { ...on12Jan, amountMinor: "7000000", status: "paid" },
        { ...on12Feb, amountMinor: "5000000", status: "part_paid" },
      ],
      "0",
    ]);

    // 50,000 comes off February: 15,000 of it pays the other rental's late fee,
    // in a new entry for its due (W-50), and 35,000 is credit.
    await adjust(f, on5Jan.obligationId, "late_fee", "1500000", 1);
    await close(f, id, LAST_OF_FIRST_MONTH);
    const closed = await stateOf(f, id);
    const again = await payIt();
    expect([again.id, again.allocations, again.unallocatedMinor]).toEqual([
      first.id,
      [
        { ...on5Jan, amountMinor: "4500000", status: "paid" },
        { ...on12Jan, amountMinor: "7000000", status: "paid" },
      ],
      "3500000",
    ]);
    expect(await credit(f)).toBe(3_500_000n);
    expect(await stateOf(f, id)).toEqual(closed);
  });

  it("a deposit used for it in a month since closed cannot be put back: refused whole", async () => {
    const f = await setup({ periodStart: "2026-01-01", periodEnd: "2026-02-28" });
    const id = await rental(f, { months: 2 });
    await useDeposit(f, id, await dueAt(id, 2), "2000000");
    await pay(f, "8000000");
    await nextMonth(f, "2026-03-01", "2026-03-31");
    ctx.trackCreatedLease(id);
    const before = await stateOf(f, id);
    const res = await tryClose(f, id, LAST_OF_FIRST_MONTH);
    expect(res.status).toBe(409);
    const said: { code: string; error: string } = await res.json();
    expect(said.code).toBe("PERIOD_CLOSED");
    expect(said.error).toContain("Some of the deposit was used for rent after this closing date");
    expect(await stateOf(f, id)).toEqual(before);
  });

  it("a write-off on it stands, even one in a month since closed, and only the rest goes", async () => {
    const f = await setup({ periodStart: "2026-01-01", periodEnd: "2026-02-28" });
    const id = await rental(f, { months: 2 });
    const writeOffId = await writeOff(f, await dueAt(id, 2), "3000000");
    const [february, march] = [f.periodId, await nextMonth(f, "2026-03-01", "2026-03-31")];
    ctx.trackCreatedLease(id);
    ctx.trackCreatedWriteOff(writeOffId);
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer).toMatchObject({
      laterRentNotOwed: { periodCount: 1, amountMinor: "4000000" },
      laterRentWrittenOffMinor: "3000000",
    });
    expect(await amounts(id)).toEqual([RENT, 3_000_000n]);
    expect(await unpaid(f, id)).toBe("7000000");
    // 30,000 of rent earned and the same 30,000 lost, for a month the customer never had.
    expect(await month(f, february)).toMatchObject({
      earnedMinor: "10000000",
      costsMinor: "3000000",
    });
    expect(["0", undefined]).toContain(await earned(f, march));
  });

  it("all of it written off: there is nothing left to take off, and the close goes through", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    const writeOffId = await writeOff(f, await dueAt(id, 2), "7000000");
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer).not.toHaveProperty("laterRentNotOwed");
    expect(answer.laterRentWrittenOffMinor).toBe("7000000");
    // The way to be rid of the loss is to undo it. The rent does not come back with it.
    const undone = await post(`/api/write-off/${writeOffId}/void`, f.token, { reason: "Mistake" });
    expect(undone.status, await undone.clone().text()).toBe(200);
    expect(await amounts(id)).toEqual([RENT, 0n]);
    expect(await unpaid(f, id)).toBe("7000000");
  });

  it("undoing a write-off on it brings no rent back, and nothing else on it can be undone", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    await adjust(f, await dueAt(id, 2), "waiver", "1000000", -1);
    const writeOffId = await writeOff(f, await dueAt(id, 2), "3000000");
    await close(f, id, LAST_OF_FIRST_MONTH);
    expect(await amounts(id)).toEqual([RENT, 4_000_000n]);
    const before = await entriesOf(f);
    const undone = await post(`/api/write-off/${writeOffId}/void`, f.token, { reason: "Mistake" });
    expect(undone.status, await undone.clone().text()).toBe(200);

    const after = await stateOf(f, id);
    expect(after.dues[1]).toMatchObject({ amount: 1_000_000n, waived: 1_000_000n });
    expect(await unpaid(f, id)).toBe("7000000");
    const known = new Set(before.map((e) => e.id));
    expect(after.entries.filter((e) => !known.has(e.id))).toEqual([
      expect.objectContaining({
        adjustmentType: "agreed_discount",
        amountMinor: 3_000_000n,
        sign: -1,
        occurredOn: businessToday(),
        reason: "The rental ended on 2026-02-11, before this month of it began",
      }),
    ]);
    for (const entry of after.entries) {
      const res = await post(`/api/adjustment/${entry.id}/void`, f.token, { reason: "Mistake" });
      expect(res.status).toBe(400);
    }
    expect(await stateOf(f, id)).toEqual(after);
    expect(await month(f, f.periodId)).toMatchObject({ earnedMinor: "7000000", costsMinor: "0" });
  });

  it("undoing a write-off on a rental closed before this takes off what was written off, no more", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    const writeOffId = await writeOff(f, await dueAt(id, 2), "3000000");
    // As closing left it before GAP-310: ended, with 40,000 of the next month still due.
    await db
      .update(lease)
      .set({ status: "closing", endDate: LAST_OF_FIRST_MONTH })
      .where(eq(lease.id, id));
    expect(await unpaid(f, id)).toBe("11000000");
    const undone = await post(`/api/write-off/${writeOffId}/void`, f.token, { reason: "Mistake" });
    expect(undone.status, await undone.clone().text()).toBe(200);
    expect(await amounts(id)).toEqual([RENT, 4_000_000n]);
    expect(await unpaid(f, id)).toBe("11000000");
    expect((await entriesOf(f)).map((e) => [e.adjustmentType, e.amountMinor])).toEqual([
      ["agreed_discount", 3_000_000n],
    ]);
  });

  it("undoing a write-off on a month the customer had makes it owed again, as before", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    const writeOffId = await writeOff(f, await dueAt(id, 1), "3000000");
    await close(f, id, LAST_OF_FIRST_MONTH);
    expect(await unpaid(f, id)).toBe("4000000");
    await post(`/api/write-off/${writeOffId}/void`, f.token, { reason: "Mistake" });
    expect(await unpaid(f, id)).toBe("7000000");
  });

  it("a write-off that names no vehicle is a cost in no vehicle's month", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    await writeOff(f, await dueAt(id, 2), "3000000", null);
    await close(f, id, LAST_OF_FIRST_MONTH);
    expect(await month(f, f.periodId)).toMatchObject({ earnedMinor: "10000000", costsMinor: "0" });
  });

  it("a payment for it corrected in full as a loss stays as it is, and is nobody's credit", async () => {
    const f = await setup();
    const id = await rental(f, { months: 2 });
    await pay(f, "7000000");
    const second = await pay(f, "7000000");
    await takeTheLoss(f, second, "7000000");
    expect(await settled(id)).toEqual([RENT, RENT]);
    const before = await stateOf(f, id);
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer.laterRentLostMinor).toBe("7000000");
    expect(answer).not.toHaveProperty("keptAsCreditMinor");
    expect(answer).not.toHaveProperty("laterRentNotOwed");
    const after = await stateOf(f, id);
    expect([after.dues, after.payments, after.uses]).toEqual([
      before.dues,
      before.payments,
      before.uses,
    ]);
    expect(await credit(f)).toBe(0n);
    expect(await earned(f, f.periodId)).toBe("14000000");
  });

  it("a payment corrected in part as a loss: the money that came is credit, the rest stays lost", async () => {
    const f = await setup();
    const id = await rental(f, { months: 3 });
    // 210,000 taken as paid for three months, and 80,000 of it never came.
    await takeTheLoss(f, await pay(f, "21000000"), "8000000");
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer).toMatchObject({
      laterRentNotOwed: { periodCount: 1, amountMinor: "6000000" },
      keptAsCreditMinor: "6000000",
      laterRentLostMinor: "8000000",
    });
    // 130,000 really came: 70,000 for the month they had, and 60,000 of credit.
    expect(await credit(f)).toBe(6_000_000n);
    expect((await amounts(id)).reduce((sum, a) => sum + a, 0n)).toBe(RENT + 8_000_000n);
    expect(await unpaid(f, id)).toBe("0");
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

const read = (f: Setup, leaseId: string, readingKm: number, readOn: string) =>
  post("/api/mileage-assessment", f.token, { leaseId, readingKm, readOn, source: "in_person" });

describe("money given back pays what the customer still owes", SLOW, () => {
  /** Paid two months, the second billed since. */
  async function paidAhead() {
    const f = await setup();
    const id = await rental(f);
    await pay(f, "14000000");
    await billNextMonth(f, id);
    return { f, id };
  }
  /** The deposit step has nothing to take, and nobody is shown as owing. */
  async function expectNothingOwed(f: Setup, id: string) {
    expect(await unpaid(f, id)).toBe("0");
    expect(await getJson<unknown[]>(f, "/api/reports/receivables")).toEqual([]);
    const applied = await post(`/api/lease/${id}/settle-deposit`, f.token, {
      action: "apply",
      occurredOn: "2026-02-12",
    });
    expect(applied.status).toBe(400);
    expect(await depositOf(f, id)).toMatchObject({ heldMinor: "2000000", status: "held" });
  }

  it("a mileage charge ends the same whether read before the close or with it", async () => {
    const ends = [];
    for (const readFirst of [true, false]) {
      const { f, id } = await paidAhead();
      // 3,400 driven in 31 days at 100: 300 km at 50.
      if (readFirst) {
        expect((await read(f, id, 4400, "2026-02-12")).status).toBe(201);
        expect(await unpaid(f, id)).toBe("1500000");
      }
      const answer = await close(
        f,
        id,
        LAST_OF_FIRST_MONTH,
        readFirst ? {} : { closingOdometerKm: 4400, odometerSource: "at_return" },
      );
      await expectNothingOwed(f, id);
      ends.push({
        used: answer.creditUsedMinor,
        kept: answer.keptAsCreditMinor,
        credit: await credit(f),
        amounts: await amounts(id),
        settled: await settled(id),
      });
    }
    const end = {
      used: "1500000",
      kept: "5500000",
      credit: 5_500_000n,
      amounts: [RENT, 0n],
      settled: [RENT, 0n],
    };
    expect(ends).toEqual([end, end]);
  });

  it("a late fee on the first month is paid by the payment that paid the rest of it", async () => {
    const { f, id } = await paidAhead();
    await adjust(f, await dueAt(id, 1), "late_fee", "500000", 1);
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer).toMatchObject({ creditUsedMinor: "500000", keptAsCreditMinor: "6500000" });
    expect(await settled(id)).toEqual([7_500_000n, 0n]);
    expect(await credit(f)).toBe(6_500_000n);
    const { uses } = await stateOf(f, id);
    const live = uses.filter(({ row }) => row.voidedAt === null);
    expect(live.map(({ row }) => row.amountMinor)).toEqual([7_500_000n]);
    await expectNothingOwed(f, id);
  });

  it("more of the same payment on a due is a new entry, and the one before it is kept", async () => {
    const { f, id } = await paidAhead();
    const first = await dueAt(id, 1);
    const usesOfFirst = async () =>
      (await stateOf(f, id)).uses.map(({ row }) => row).filter((u) => u.obligationId === first);
    const [before] = await usesOfFirst();
    expect(before).toMatchObject({ amountMinor: RENT, allocatedOn: "2026-02-12", voidedAt: null });
    await close(f, id, LAST_OF_FIRST_MONTH, {
      finalPeriodMode: "agreed",
      agreedAmountMinor: "8000000",
    });
    const [kept, added, ...more] = await usesOfFirst();
    expect(kept?.voidedAt).toBeTruthy();
    expect(kept).toEqual({
      ...before,
      voidedAt: kept?.voidedAt,
      voidedBy: f.userId,
      voidedReason: "More of this payment was put here when the rental was closed on 2026-02-11",
    });
    expect(added).toMatchObject({
      paymentId: before?.paymentId,
      amountMinor: 8_000_000n,
      allocatedOn: businessToday(),
      voidedAt: null,
    });
    expect(more).toEqual([]);
  });

  it("a due partly written off is paid only what is still owed on it", async () => {
    const { f, id } = await paidAhead();
    await adjust(f, await dueAt(id, 1), "late_fee", "500000", 1);
    await writeOff(f, await dueAt(id, 1), "200000");
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer).toMatchObject({ creditUsedMinor: "300000", keptAsCreditMinor: "6700000" });
    expect(await settled(id)).toEqual([7_300_000n, 0n]);
    await expectNothingOwed(f, id);
  });

  it("a final month agreed above the rent is paid too", async () => {
    const { f, id } = await paidAhead();
    const how = { finalPeriodMode: "agreed", agreedAmountMinor: "8000000" };
    const answer = await close(f, id, LAST_OF_FIRST_MONTH, how);
    expect(answer).toMatchObject({
      finalPeriod: { amountMinor: "8000000" },
      creditUsedMinor: "1000000",
      keptAsCreditMinor: "6000000",
    });
    expect([await settled(id), await credit(f)]).toEqual([[8_000_000n, 0n], 6_000_000n]);
    await expectNothingOwed(f, id);
  });

  it("reaches the same customer's other rental, oldest due first, and nobody else's", async () => {
    const { f, id } = await paidAhead();
    const other = await rental(
      { ...f, vehicleId: await anotherVehicle(f) },
      { from: on("2026-02-20"), months: 1 },
    );
    const hers = await rental(
      { ...f, vehicleId: await anotherVehicle(f, "TEST-THIRD"), nimal: f.kamala },
      { from: on("2026-01-15") },
    );
    // 2,000 of it is owed on this rental, and older.
    await adjust(f, await dueAt(id, 1), "late_fee", "200000", 1);
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer.creditUsedMinor).toBe("7000000");
    expect(answer).not.toHaveProperty("keptAsCreditMinor");
    expect([await settled(id), await settled(other), await settled(hers)]).toEqual([
      [7_200_000n, 0n],
      [6_800_000n],
      [0n],
    ]);
    expect(await credit(f)).toBe(0n);
    expect(await unpaid(f, id)).toBe("200000");
  });

  it("credit they had before is used with it, and only what the close gave back is reported", async () => {
    const { f, id } = await paidAhead();
    await pay(f, "1000000"); // nothing owed, so it waits
    await adjust(f, await dueAt(id, 1), "late_fee", "7500000", 1);
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer).toMatchObject({ creditUsedMinor: "7500000", keptAsCreditMinor: "500000" });
    expect(await credit(f)).toBe(500_000n);
    expect(await unpaid(f, id)).toBe("0");
  });

  it("credit they had before is not counted in what the close gave back", async () => {
    const { f, id } = await paidAhead();
    await pay(f, "1000000");
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer.keptAsCreditMinor).toBe("7000000");
    expect(answer).not.toHaveProperty("creditUsedMinor");
    expect(await credit(f)).toBe(8_000_000n);
  });

  it("credit they had before that pays the closing reading's charge is reported with the rest", async () => {
    const f = await setup();
    const id = await rental(f);
    await pay(f, "14500000");
    await billNextMonth(f, id);
    expect(await credit(f)).toBe(500_000n);
    // 300 km at 50, as above: 5,000 from before and 10,000 of the month given back.
    const answer = await close(f, id, LAST_OF_FIRST_MONTH, {
      closingOdometerKm: 4400,
      odometerSource: "at_return",
    });
    // Together what they had and what came back: 5,000 and 70,000.
    expect(answer).toMatchObject({ creditUsedMinor: "1500000", keptAsCreditMinor: "6000000" });
    expect(await credit(f)).toBe(6_000_000n);
    await expectNothingOwed(f, id);
  });

  it("a closing reading with nothing to charge uses no credit", async () => {
    const { f, id } = await paidAhead();
    await pay(f, "500000");
    // 3,100 driven in 31 days at 100: nothing over.
    const answer = await close(f, id, LAST_OF_FIRST_MONTH, {
      closingOdometerKm: 4100,
      odometerSource: "at_return",
    });
    expect(answer.keptAsCreditMinor).toBe("7000000");
    expect(answer).not.toHaveProperty("creditUsedMinor");
  });

  it("a close that gives nothing back moves no credit", async () => {
    const f = await setup();
    const id = await rental(f);
    await pay(f, "8000000");
    await adjust(f, await dueAt(id, 1), "late_fee", "500000", 1);
    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(Object.keys(answer)).toEqual(["finalPeriod"]);
    expect([await credit(f), await unpaid(f, id)]).toEqual([1_000_000n, "500000"]);
  });

  it("a close that gives nothing back says nothing of credit its closing reading used", async () => {
    const f = await setup();
    const id = await rental(f);
    await pay(f, "8000000");
    const how = { closingOdometerKm: 4400, odometerSource: "at_return" };
    const answer = await close(f, id, LAST_OF_FIRST_MONTH, how);
    expect(Object.keys(answer)).toEqual(["finalPeriod"]);
    expect([await credit(f), await unpaid(f, id)]).toEqual([0n, "500000"]);
  });

  it("a closing reading that is refused refuses the close, and nothing is changed", async () => {
    const { f, id } = await paidAhead();
    const before = await stateOf(f, id);
    const low = { closingOdometerKm: 500, odometerSource: "at_return" };
    const res = await tryClose(f, id, LAST_OF_FIRST_MONTH, low);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("lower than the last one recorded");
    expect(await stateOf(f, id)).toEqual(before);
    await close(f, id, LAST_OF_FIRST_MONTH);
  });

  it("a closing reading that cannot be taken says to close without one", async () => {
    const f = await setup();
    const free = await rental(f, {
      mileageDailyLimitKm: undefined,
      mileageExcessRateMinor: undefined,
    });
    const how = { closingOdometerKm: 4400, odometerSource: "at_return" };
    const noLimit = await tryClose(f, free, LAST_OF_FIRST_MONTH, how);
    expect(noLimit.status).toBe(400);
    expect(await noLimit.text()).toContain("no mileage limit, so no reading is needed");
    await close(f, free, LAST_OF_FIRST_MONTH);

    const other = await rental({ ...f, vehicleId: await anotherVehicle(f) });
    const twice = await tryClose(f, other, FIRST, how); // the handover reading's own date
    expect(twice.status).toBe(400);
    expect(await twice.text()).toContain("close it without a reading");
    await close(f, other, FIRST);
  });
});

describe("money back on a written-off debt (INV-15) is nobody's credit", SLOW, () => {
  /** An older rental of the same customer at 30,000, written off and since paid back. */
  async function paidBack(f: Setup) {
    const old = await rental(
      { ...f, vehicleId: await anotherVehicle(f) },
      { from: on("2026-01-05"), to: on("2026-01-20"), rentAmountMinor: "3000000" },
    );
    const writeOffId = await writeOff(f, await dueAt(old, 1), "3000000", null);
    const recover = async () => {
      const res = await post(`/api/write-off/${writeOffId}/recovery`, f.token, {
        amountMinor: "3000000",
        occurredOn: "2026-02-12",
      });
      expect(res.status, await res.clone().text()).toBe(201);
      const { id: recoveryId, paymentId }: { id: string; paymentId: string } = await res.json();
      return { writeOffId, recoveryId, paymentId };
    };
    return { recover };
  }
  const owedTo = async (f: Setup) => {
    const rows = await getJson<{ outstandingMinor: string }[]>(f, "/api/reports/receivables");
    return rows.map((row) => row.outstandingMinor);
  };

  it("a close does not spend it: what it cannot pay is still owed", async () => {
    const f = await setup();
    const { recover } = await paidBack(f);
    const id = await rental(f);
    await pay(f, "14000000");
    await billNextMonth(f, id);
    await recover();
    await adjust(f, await dueAt(id, 1), "late_fee", "9000000", 1);

    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer.creditUsedMinor).toBe("7000000");
    expect(answer).not.toHaveProperty("keptAsCreditMinor");
    expect(await settled(id)).toEqual([14_000_000n, 0n]);
    expect(await unpaid(f, id)).toBe("2000000");
    expect(await owedTo(f)).toEqual(["2000000"]);
    // The 30,000 is where it was, and it is the whole of what is on no due.
    expect(await credit(f)).toBe(3_000_000n);
  });

  it("the next month's rent does not spend it either, nor does one that was undone", async () => {
    const f = await setup();
    const { recover } = await paidBack(f);
    const id = await rental(f);
    const { writeOffId, recoveryId } = await recover();
    await billNextMonth(f, id);
    expect(await settled(id)).toEqual([0n, 0n]);
    expect(await unpaid(f, id)).toBe("14000000");

    const undone = await post(`/api/write-off/${writeOffId}/recovery/${recoveryId}/void`, f.token, {
      reason: "Entered twice",
    });
    expect(undone.status, await undone.clone().text()).toBe(200);
    await billNextMonth(f, id);
    expect(await settled(id)).toEqual([0n, 0n, 0n]);

    // What the customer pays himself still goes to the next month by itself.
    await pay(f, "22000000");
    await billNextMonth(f, id);
    expect(await settled(id)).toEqual([RENT, RENT, RENT, 1_000_000n]);
  });

  it("already spent on a later month before this: taken off it, and not called their credit", async () => {
    const f = await setup();
    const { recover } = await paidBack(f);
    const id = await rental(f, { months: 2 });
    const { paymentId } = await recover();
    const later = await dueAt(id, 2);
    // As the nightly job left it: 30,000 of the month paid with money already counted once.
    await db.insert(paymentAllocation).values({
      id: newId(),
      paymentId,
      obligationId: later,
      amountMinor: 3_000_000n,
      allocatedOn: "2026-02-12",
    });
    await db
      .update(obligation)
      .set({ settledMinor: 3_000_000n, status: "part_paid" })
      .where(eq(obligation.id, later));

    const answer = await close(f, id, LAST_OF_FIRST_MONTH);
    expect(answer.laterRentNotOwed).toEqual({ periodCount: 1, amountMinor: "7000000" });
    for (const silent of ["keptAsCreditMinor", "creditUsedMinor", "laterRentLostMinor"]) {
      expect(answer).not.toHaveProperty(silent);
    }
    expect([await amounts(id), await settled(id)]).toEqual([
      [RENT, 0n],
      [0n, 0n],
    ]);
    expect(await unpaid(f, id)).toBe("7000000");
  });
});

describe("mileage", SLOW, () => {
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
    // Handed over at 1,000 km, so 6,100 driven against 31 days at 100: the figures F-2.3 gives.
    const res = await read(f, id, 7100, "2026-04-15");
    expect(res.status, await res.clone().text()).toBe(201);
    const body: Assessed = await res.json();
    expect(body).toMatchObject({
      combinedAllowanceKm: 3100,
      excessKm: 3000,
      excessAmountMinor: "15000000",
    });
    expect(body.splits).toEqual([]);
    expect(await unpaid(f, id)).toBe("22000000");
  });

  it("a second reading after the last day is refused, and says why", async () => {
    const f = await setup();
    const id = await rental(f, { months: 3 });
    expect((await read(f, id, 4000, "2026-02-12")).status).toBe(201);
    await close(f, id, LAST_OF_FIRST_MONTH);
    const res = await read(f, id, 9000, "2026-04-15");
    expect(res.status).toBe(400);
    const said = await res.text();
    expect(said).toContain("This rental ended on 2026-02-11 and its mileage up to then");
    expect(said).toContain("add it as a late charge");
    expect(said).not.toContain("yet");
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

    await pay(f, "12000000"); // the first month, and 50,000 of the second
    const { keptAsCreditMinor } = await close(f, id, LAST_OF_FIRST_MONTH);
    expect([keptAsCreditMinor, await credit(f)]).toEqual(["5000000", 5_000_000n]);
    expect((await entriesOf(f)).map((e) => [e.postedPeriodId, e.belongsToPeriodId])).toEqual([
      [march, null],
      [march, null],
    ]);
    expect(await earned(f, f.periodId)).toBe("7000000");
    expect(["0", undefined]).toContain(await earned(f, february));
    expect(["0", undefined]).toContain(await earned(f, march));

    // The year's file still lists each month's charge, at what it came to.
    const file = await request(
      "/api/reports/export?from=2026-01-01&to=2026-12-31",
      bearer(f.token),
    );
    expect(file.status).toBe(200);
    const lines = (await file.text()).split(/\r?\n/).filter((l) => /rent/i.test(l));
    expect(lines.map((l) => l.match(/\d+\.\d\d/)?.[0])).toEqual(["70000.00", "0.00", "0.00"]);

    const owing = await getJson<{ outstandingMinor: string }[]>(f, "/api/reports/receivables");
    expect(owing).toEqual([]);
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
    await pay(f, "20000000");
    await useDeposit(f, id, await dueAt(id, 3), "1000000");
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
