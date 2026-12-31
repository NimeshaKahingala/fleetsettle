import {
  addCalendarMonths,
  addDays,
  asBusinessDate,
  businessToday,
  type BusinessDate,
  type Minor,
} from "@fleetsettle/shared";
import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { writer, type Writer } from "../../src/db/client.js";
import { billingPeriod, obligation, paymentAllocation } from "../../src/db/schema.js";
import {
  generateNextBillingPeriod,
  rollDueBillingPeriods,
} from "../../src/domain/billing-period.js";
import { renewLease } from "../../src/domain/lease.js";
import { closeLease } from "../../src/domain/lease-closure.js";
import type * as ScheduledQueries from "../../src/queries/scheduled.js";
import { mintUser, signAccessToken } from "../support/auth.js";
import { bearer, post, request } from "../support/client.js";
import { outcome, somebodyWaits } from "../support/concurrency.js";
import { day, idOf, SLOW } from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";
import { rentals, type RentalSetup } from "../support/rentals.js";

/**
 * GAP-350, F-2.1: no billing period is created while the latest still covers
 * today. "Latest + 1" on its own made any second call bill a month that had not
 * begun, so its rent was income in the month open now, outlived the rental and
 * used up the customer's credit.
 *
 * The list the nightly job reads is the real one, cut down to this file's own
 * rentals, and `listed` runs once between that read and the first write. That
 * is where a second run stands when the first one overtakes it, so nothing here
 * depends on timing. Two calls to bill at the same instant are in
 * gap-billing-period-seq-concurrency.test.ts.
 */
const job = vi.hoisted(() => ({
  only: [] as string[],
  listed: undefined as (() => Promise<unknown>) | undefined,
}));
vi.mock("../../src/queries/scheduled.js", async (importActual) => {
  const real = await importActual<typeof ScheduledQueries>();
  return {
    ...real,
    listLeasesDueForNextBillingPeriod: async (
      ...args: Parameters<typeof real.listLeasesDueForNextBillingPeriod>
    ) => {
      const due = (await real.listLeasesDueForNextBillingPeriod(...args)).filter((l) =>
        job.only.includes(l.id),
      );
      const { listed } = job;
      job.listed = undefined;
      await listed?.();
      return due;
    },
  };
});

const db = writer(TEST_DATABASE_URL);
const ctx = new TestContext(db);
afterEach(() => {
  job.only = [];
  job.listed = undefined;
});
afterAll(async () => {
  await ctx.cleanup();
  await db.$client.end();
}, 120_000);

const { closeOn, setup, start } = rentals(db, ctx);
const RENT = 7_000_000n;

/** Every month of a rental with the rent due it raised, first month first. */
const monthsOf = (leaseId: string) =>
  db
    .select({
      seq: billingPeriod.seq,
      from: billingPeriod.periodStart,
      to: billingPeriod.periodEnd,
      dueOn: obligation.dueOn,
      amountMinor: obligation.amountMinor,
      settledMinor: obligation.settledMinor,
    })
    .from(billingPeriod)
    .leftJoin(
      obligation,
      and(eq(obligation.sourceId, billingPeriod.id), eq(obligation.sourceType, "billing_period")),
    )
    .where(eq(billingPeriod.leaseId, leaseId))
    .orderBy(billingPeriod.seq, obligation.dueOn);

/** Month `seq` of a rental that began on `began`, billed in full, `settled` of it paid. */
const month = (began: BusinessDate, seq: number, settledMinor = 0n) => {
  const from = addCalendarMonths(began, seq - 1);
  return {
    seq,
    from,
    to: addDays(addCalendarMonths(began, seq), -1),
    dueOn: from,
    amountMinor: RENT,
    settledMinor,
  };
};

const bill = (f: RentalSetup, leaseId: string) =>
  post(`/api/lease/${leaseId}/billing-period`, f.token);

async function billed(res: Response, status: 200 | 201) {
  const said = await res.text();
  expect(res.status, said).toBe(status);
  return JSON.parse(said) as { id: string; seq: number; periodStart: string; periodEnd: string };
}

/** A rental on fixed dates, with nothing billed yet. */
async function rentalFrom(startDate: string) {
  const businessId = await ctx.createBusiness();
  await ctx.createOpenPeriod(businessId, { periodStart: "2026-01-01", periodEnd: "2026-12-31" });
  const vehicleId = await ctx.createVehicle(businessId);
  const customerId = await ctx.createCustomer(businessId);
  const leaseId = await ctx.createLease(businessId, vehicleId, customerId, {
    status: "active",
    startDate,
    rentAmountMinor: RENT,
  });
  ctx.trackCreatedLease(leaseId);
  const generate = (today: string) =>
    generateNextBillingPeriod(db, { businessId, leaseId, today: asBusinessDate(today) });
  return { businessId, customerId, leaseId, generate };
}

describe("asking for the next month's rent by hand", SLOW, () => {
  it("twice: the month that is due, then the same one again", async () => {
    const f = await setup();
    const began = day(-35);
    const id = await start(f, f.nimal, began);

    const first = await billed(await bill(f, id), 201);
    expect(first).toMatchObject({ seq: 2, periodStart: addCalendarMonths(began, 1) });
    const again = await billed(await bill(f, id), 200);
    expect(again).toEqual(first);
    expect(await monthsOf(id)).toEqual([month(began, 1), month(began, 2)]);
  });

  it("in a rental's first month: nothing is added", async () => {
    const f = await setup();
    const began = day(-5);
    const id = await start(f, f.nimal, began);
    expect(await billed(await bill(f, id), 200)).toMatchObject({ seq: 1, periodStart: began });
    expect(await monthsOf(id)).toEqual([month(began, 1)]);
  });

  it("on a rental that has not begun: it keeps its first month and gets no second", async () => {
    const f = await setup();
    const began = day(30);
    const id = await start(f, f.nimal, began);
    expect(await billed(await bill(f, id), 200)).toMatchObject({ seq: 1, periodStart: began });
    expect(await monthsOf(id)).toEqual([month(began, 1)]);
  });

  it("after the nightly job has billed it: the job's month, not the one after", async () => {
    const f = await setup();
    const began = day(-35);
    const id = await start(f, f.nimal, began);
    job.only = [id];
    const { rolled, errors } = await rollDueBillingPeriods(db, businessToday());
    expect({ rolled, errors }).toMatchObject({ rolled: [{ leaseId: id, seq: 2 }], errors: [] });

    const answer = await billed(await bill(f, id), 200);
    expect(answer.id).toBe(rolled[0]?.billingPeriodId);
    expect(await monthsOf(id)).toEqual([month(began, 1), month(began, 2)]);
  });

  it("leaves no month behind that closing the rental would not reach", async () => {
    const f = await setup();
    const began = day(-35);
    const id = await start(f, f.nimal, began);
    await billed(await bill(f, id), 201);
    await billed(await bill(f, id), 200);

    expect((await closeOn(f, id, day(0))).status).toBe(200);
    const res = await request(`/api/lease/${id}/closure-summary`, bearer(f.token));
    const summary: { totalUnpaidMinor: string } = await res.json();
    expect(summary.totalUnpaidMinor).toBe((RENT * 2n).toString());
  });

  it("does not spend what the customer has paid ahead", async () => {
    const f = await setup();
    const began = day(-5);
    const id = await start(f, f.nimal, began);
    const [first] = await db
      .select({ id: obligation.id })
      .from(obligation)
      .where(and(eq(obligation.businessId, f.businessId), eq(obligation.kind, "rent")));
    const paid = await post("/api/payment", f.token, {
      direction: "received",
      partyType: "customer",
      partyId: f.nimal,
      amountMinor: (RENT + 3_000_000n).toString(),
      occurredOn: day(0),
      method: "cash",
    });
    expect(paid.status, await paid.clone().text()).toBe(201);
    const paymentId = await idOf(paid);
    ctx.trackCreatedPayment(paymentId);

    await billed(await bill(f, id), 200);
    expect(await monthsOf(id)).toEqual([month(began, 1, RENT)]);
    // The 3,000,000 over is still his: only the first month's rent was drawn on it.
    expect(
      await db
        .select({ dueId: paymentAllocation.obligationId, amount: paymentAllocation.amountMinor })
        .from(paymentAllocation)
        .where(eq(paymentAllocation.paymentId, paymentId)),
    ).toEqual([{ dueId: first?.id, amount: RENT }]);
  });
});

describe("the day a month's rent is raised", SLOW, () => {
  it("is the day after the latest month ends, not its last day", async () => {
    const { leaseId, generate } = await rentalFrom("2026-03-26");
    expect(await generate("2026-03-26")).toMatchObject({ created: true });
    const first = await generate("2026-04-25");
    expect(first).toMatchObject({
      created: false,
      billingPeriod: { seq: 1, periodStart: "2026-03-26", periodEnd: "2026-04-25" },
    });
    expect(first.obligationId).not.toBeNull();
    expect(await generate("2026-04-26")).toMatchObject({
      created: true,
      billingPeriod: { seq: 2, periodStart: "2026-04-26", periodEnd: "2026-05-25" },
    });
    expect(await generate("2026-05-25")).toMatchObject({ created: false });
    const began = asBusinessDate("2026-03-26");
    expect(await monthsOf(leaseId)).toEqual([month(began, 1), month(began, 2)]);
  });
});

describe("the day it is, over HTTP", SLOW, () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is the business's: the next month is billed from midnight in Colombo, not in London", async () => {
    const { businessId, leaseId, generate } = await rentalFrom("2026-03-26");
    await generate("2026-03-26");
    const owner = await mintUser(db, ctx, businessId, "owner");
    // Only the date is set: the database driver still needs its timers.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-04-25T18:29:59Z") });
    const token = await signAccessToken(owner.asgardeoSub);
    const ask = () => post(`/api/lease/${leaseId}/billing-period`, token);

    expect(await billed(await ask(), 200)).toMatchObject({ seq: 1, periodEnd: "2026-04-25" });
    vi.setSystemTime(new Date("2026-04-25T18:30:00Z"));
    expect(await billed(await ask(), 201)).toMatchObject({ seq: 2, periodStart: "2026-04-26" });
  });
});

/**
 * What the lock on the lease row is for. The other request has done its work
 * and is held just short of its commit until billing is seen waiting for it, or
 * has finished without waiting, which is the failure. No outcome depends on
 * timing. On one connection billing simply runs second, so only CI, with two,
 * can fail these without the lock.
 */
describe("billing while the rental is being changed (two connections)", SLOW, () => {
  const march = asBusinessDate("2026-03-26");
  const secondMonth = "2026-04-26";

  async function billDuring(
    generate: (today: string) => ReturnType<typeof generateNextBillingPeriod>,
    change: (w: Writer) => Promise<unknown>,
  ) {
    const { started } = await db.transaction(async (tx) => {
      await change(tx as unknown as Writer);
      const billing = outcome(() => generate(secondMonth));
      await Promise.race([billing, somebodyWaits(tx)]);
      // Inside an object: returned by itself, it would be awaited before the commit.
      return { started: billing };
    });
    return started;
  }

  it("a rental being closed gets no further month", async () => {
    const { businessId, leaseId, generate } = await rentalFrom(march);
    await generate(march);
    const { userId } = await mintUser(db, ctx, businessId, "owner");
    const result = await billDuring(generate, (w) =>
      closeLease(w, {
        businessId,
        leaseId,
        closingDate: asBusinessDate("2026-04-25"),
        finalPeriodMode: "full",
        userId,
        // The day billing runs, when the second month has begun: only the close stops it.
        today: asBusinessDate(secondMonth),
      }),
    );
    expect(result).toMatchObject({ ok: false, err: { status: 400, code: "VALIDATION_ERROR" } });
    expect(await monthsOf(leaseId)).toEqual([month(march, 1)]);
  });

  it("a rental being renewed is billed at the new amount", async () => {
    const { businessId, leaseId, generate } = await rentalFrom(march);
    await generate(march);
    const result = await billDuring(generate, (w) =>
      renewLease(w, { businessId, leaseId, rentAmountMinor: 8_000_000n as Minor }),
    );
    expect(result).toMatchObject({ ok: true, value: { created: true } });
    expect(await monthsOf(leaseId)).toEqual([
      month(march, 1),
      { ...month(march, 2), amountMinor: 8_000_000n },
    ]);
  });
});

describe("the nightly job", SLOW, () => {
  const march = asBusinessDate("2026-03-26");

  it("brings a rental several months behind up to today and no further", async () => {
    const { leaseId, generate } = await rentalFrom(march);
    await generate(march);
    job.only = [leaseId];
    // The last day of the fourth month: a fifth would begin the day after.
    const today = asBusinessDate("2026-07-25");
    const { rolled, errors } = await rollDueBillingPeriods(db, today);
    expect(rolled.map((r) => r.seq)).toEqual([2, 3, 4]);
    expect(errors).toEqual([]);
    const caughtUp = [1, 2, 3, 4].map((seq) => month(march, seq));
    expect(caughtUp[3]).toMatchObject({ from: "2026-06-26", to: today, dueOn: "2026-06-26" });
    expect(await monthsOf(leaseId)).toEqual(caughtUp);

    expect(await rollDueBillingPeriods(db, today)).toEqual({ rolled: [], errors: [] });
    expect(await generate(today)).toMatchObject({ created: false, billingPeriod: { seq: 4 } });
    expect(await monthsOf(leaseId)).toEqual(caughtUp);
  });

  it("run twice, the second listing its rentals before the first writes, bills each month once", async () => {
    const one = await rentalFrom(march);
    const two = await rentalFrom("2026-04-10");
    await one.generate(march);
    await two.generate("2026-04-10");
    job.only = [one.leaseId, two.leaseId];
    const today = asBusinessDate("2026-05-15");

    let first: Awaited<ReturnType<typeof rollDueBillingPeriods>> | undefined;
    job.listed = async () => {
      first = await rollDueBillingPeriods(db, today);
    };
    const second = await rollDueBillingPeriods(db, today);

    expect(first?.errors).toEqual([]);
    expect(first?.rolled.map((r) => [r.leaseId, r.seq]).sort()).toEqual(
      [
        [one.leaseId, 2],
        [two.leaseId, 2],
      ].sort(),
    );
    expect(second).toEqual({ rolled: [], errors: [] });
    expect(await monthsOf(one.leaseId)).toEqual([month(march, 1), month(march, 2)]);
    const april = asBusinessDate("2026-04-10");
    expect(await monthsOf(two.leaseId)).toEqual([month(april, 1), month(april, 2)]);
  });
});
