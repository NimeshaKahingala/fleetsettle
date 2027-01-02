import { newId } from "@fleetsettle/shared";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import {
  bankingEvent,
  businessMember,
  customer,
  expense,
  obligation,
  odometerReading,
  payment,
  vehicle,
} from "../../src/db/schema.js";
import {
  findDuesPaidByPayment,
  findPaymentAllocationsForPayment,
  voidPaymentAllocation,
} from "../../src/queries/payment.js";
import { mintUser, signAccessToken } from "../support/auth.js";
import { request } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

async function post(path: string, token: string, body: unknown) {
  return request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

async function created(res: Response): Promise<{ id: string }> {
  const body: unknown = await res.json();
  return body as { id: string };
}

/** Sends one request twice, one after the other, with `between` in the gap. */
async function postTwice(
  path: string,
  token: string,
  sent: unknown,
  between: () => Promise<unknown> = () => Promise.resolve(),
) {
  const first = await post(path, token, sent);
  const firstBody = await created(first);
  await between();
  const second = await post(path, token, sent);
  const secondBody: unknown = await second.json();
  return { statuses: [first.status, second.status], firstBody, secondBody };
}

/**
 * GAP-274/GAP-271. A repeated request records its money once and is answered
 * with what the first one recorded; the same key with different details is
 * refused. The guard is migration 0043's unique indexes, so every case here
 * goes through the real database.
 */
describe("a repeated money write is recorded once (GAP-274, migration 0043)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  async function setup(ctx: TestContext) {
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId);
    const customerId = await ctx.createCustomer(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    return {
      businessId,
      periodId,
      customerId,
      userId: owner.userId,
      token: await signAccessToken(owner.asgardeoSub),
    };
  }
  type Setup = Awaited<ReturnType<typeof setup>>;

  /** One row per money path: what to send, details to change, how to cancel it, and how to count and tear down what it wrote. */
  const PATHS = [
    {
      path: "/api/payment",
      body: (s: Setup) => ({
        partyType: "customer",
        partyId: s.customerId,
        amountMinor: "70000",
        occurredOn: "2026-07-15",
      }),
      changed: [{ amountMinor: "80000" }, { occurredOn: "2026-07-16" }],
      cancel: async (ctx: TestContext, token: string, id: string) => {
        const res = await post(`/api/payment/${id}/correct`, token, {
          differenceMinor: "70000",
          bearer: "back_to_arrears",
          reason: "Entered by mistake",
          correctedOn: "2026-07-20",
        });
        const corrected: unknown = await res.json();
        ctx.trackCreatedPaymentCorrection((corrected as { correctionId: string }).correctionId);
        return res;
      },
      ids: (businessId: string) =>
        db.select({ id: payment.id }).from(payment).where(eq(payment.businessId, businessId)),
      track: (ctx: TestContext, id: string) => {
        ctx.trackCreatedPayment(id);
      },
    },
    {
      path: "/api/expense",
      body: () => ({ category: "office", amountMinor: "50000", spentOn: "2026-07-15" }),
      changed: [{ amountMinor: "60000" }, { note: "Printer paper" }],
      cancel: (_ctx: TestContext, token: string, id: string) =>
        post(`/api/expense/${id}/void`, token, { reason: "Entered by mistake" }),
      ids: (businessId: string) =>
        db.select({ id: expense.id }).from(expense).where(eq(expense.businessId, businessId)),
      track: (ctx: TestContext, id: string) => {
        ctx.trackCreatedExpense(id);
      },
    },
    {
      path: "/api/banking-event",
      body: () => ({
        amountRecordedMinor: "100000",
        amountCountedMinor: "90000",
        discrepancyBearer: "unattributed",
        bankedOn: "2026-07-15",
        destination: "BOC",
      }),
      changed: [{ amountCountedMinor: "80000" }, { destination: "HNB" }],
      cancel: (_ctx: TestContext, token: string, id: string) =>
        post(`/api/banking-event/${id}/void`, token, { reason: "Entered by mistake" }),
      ids: (businessId: string) =>
        db
          .select({ id: bankingEvent.id })
          .from(bankingEvent)
          .where(eq(bankingEvent.businessId, businessId)),
      track: (ctx: TestContext, id: string) => {
        ctx.trackCreatedBankingEvent(id);
      },
    },
  ];

  describe.each(PATHS)("POST $path", ({ path, body, changed, cancel, ids, track }) => {
    async function start() {
      const ctx = new TestContext(db);
      const s = await setup(ctx);
      return { ctx, s, sent: { ...body(s), requestKey: newId() } };
    }

    /** Tears down every row the business holds, so a failing case (two rows where one was due) still cleans up. */
    async function finish(ctx: TestContext, ...businessIds: string[]) {
      for (const businessId of businessIds) {
        for (const row of await ids(businessId)) track(ctx, row.id);
      }
      await ctx.cleanup();
    }

    it("the same key twice — one row, and the same answer both times", async () => {
      const { ctx, s, sent } = await start();

      const { statuses, firstBody, secondBody } = await postTwice(path, s.token, sent);
      const rows = await ids(s.businessId);
      await finish(ctx, s.businessId);

      expect(statuses).toEqual([201, 201]);
      expect(secondBody).toEqual(firstBody);
      expect(rows).toHaveLength(1);
    });

    it("the same key twice at once — one row, both answered with it", async () => {
      const { ctx, s, sent } = await start();

      const both = await Promise.all([post(path, s.token, sent), post(path, s.token, sent)]);
      const answers = (await Promise.all(both.map((res) => res.json()))) as { id: string }[];
      const rows = await ids(s.businessId);
      await finish(ctx, s.businessId);

      expect(both.map((res) => res.status)).toEqual([201, 201]);
      expect(rows).toHaveLength(1);
      expect(answers.map((a) => a.id)).toEqual([rows[0]?.id, rows[0]?.id]);
    });

    it("two keys, or no key at all, are separate writes", async () => {
      const ctx = new TestContext(db);
      const s = await setup(ctx);

      const statuses: number[] = [];
      for (const key of [{ requestKey: newId() }, { requestKey: newId() }, {}, {}]) {
        statuses.push((await post(path, s.token, { ...body(s), ...key })).status);
      }
      const rows = await ids(s.businessId);
      await finish(ctx, s.businessId);

      expect(statuses).toEqual([201, 201, 201, 201]);
      expect(rows).toHaveLength(4);
    });

    it("409 REQUEST_KEY_REUSED — the same key with any detail changed is never answered as saved", async () => {
      const { ctx, s, sent } = await start();

      const first = await post(path, s.token, sent);
      const answers: unknown[] = [];
      for (const change of changed) {
        const res = await post(path, s.token, { ...sent, ...change });
        answers.push({ status: res.status, body: await res.json() });
      }
      const rows = await ids(s.businessId);
      await finish(ctx, s.businessId);

      expect(first.status).toBe(201);
      const refused = { status: 409, body: { code: "REQUEST_KEY_REUSED" } };
      expect(answers).toMatchObject(changed.map(() => refused));
      expect(rows).toHaveLength(1);
    });

    it("409 REQUEST_KEY_REUSED — a repeat of a record since cancelled is neither saved again nor called saved", async () => {
      const { ctx, s, sent } = await start();

      const first = await created(await post(path, s.token, sent));
      // Before `cancel`, whose own row points at this one and must go first.
      track(ctx, first.id);
      const cancelled = await cancel(ctx, s.token, first.id);
      const second = await post(path, s.token, sent);
      const secondBody: unknown = await second.json();
      const rows = await ids(s.businessId);
      for (const row of rows) if (row.id !== first.id) track(ctx, row.id);
      await ctx.cleanup();

      expect(cancelled.status).toBe(200);
      expect(second.status).toBe(409);
      expect(secondBody).toMatchObject({
        code: "REQUEST_KEY_REUSED",
        error: expect.stringContaining("changed or cancelled") as string,
      });
      expect(rows).toEqual([{ id: first.id }]);
    });

    it("a repeat after the month has closed is answered with the first record", async () => {
      const { ctx, s, sent } = await start();

      const { statuses, firstBody, secondBody } = await postTwice(path, s.token, sent, async () => {
        await ctx.closePeriod(s.periodId);
        await ctx.createOpenPeriod(s.businessId, {
          periodStart: "2026-08-01",
          periodEnd: "2026-08-31",
        });
      });
      const rows = await ids(s.businessId);
      await finish(ctx, s.businessId);

      expect(statuses).toEqual([201, 201]);
      expect(secondBody).toEqual(firstBody);
      expect(rows).toHaveLength(1);
    });

    // GAP-288: with no later month open yet, nothing at all can be saved, so
    // the repeat never reaches the unique index.
    it("a repeat after the month has closed, with no later one open, is answered with the first record", async () => {
      const { ctx, s, sent } = await start();

      const { statuses, firstBody, secondBody } = await postTwice(path, s.token, sent, () =>
        ctx.closePeriod(s.periodId),
      );
      const rows = await ids(s.businessId);
      await finish(ctx, s.businessId);

      expect(statuses).toEqual([201, 201]);
      expect(secondBody).toEqual(firstBody);
      expect(rows).toHaveLength(1);
    });

    it("one business's key neither answers nor blocks another's write", async () => {
      const ctx = new TestContext(db);
      const a = await setup(ctx);
      const b = await setup(ctx);
      const requestKey = newId();

      const forA = await post(path, a.token, { ...body(a), requestKey });
      const forB = await post(path, b.token, { ...body(b), requestKey });
      const [rowsA, rowsB] = [await ids(a.businessId), await ids(b.businessId)];
      await finish(ctx, a.businessId, b.businessId);

      expect([forA.status, forB.status]).toEqual([201, 201]);
      expect(rowsA).toHaveLength(1);
      expect(rowsB).toHaveLength(1);
      expect(rowsA[0]?.id).not.toBe(rowsB[0]?.id);
    });

    it("400 — a key that is not a UUID", async () => {
      const ctx = new TestContext(db);
      const s = await setup(ctx);
      const res = await post(path, s.token, { ...body(s), requestKey: "again" });
      const rows = await ids(s.businessId);
      await finish(ctx, s.businessId);

      expect(res.status).toBe(400);
      expect(rows).toHaveLength(0);
    });
  });

  // GAP-288: the archive triggers run before the unique index is looked at, so
  // the index alone let them refuse a repeat of something already saved.
  // Money banked names nobody but whoever sends it, so it has no case here.
  it.each([
    {
      name: "payment from a customer",
      path: "/api/payment",
      body: (s: Setup) => ({
        partyType: "customer",
        partyId: s.customerId,
        amountMinor: "70000",
        occurredOn: "2026-07-15",
      }),
    },
    {
      name: "payment to a partner",
      path: "/api/payment",
      body: (_s: Setup, partnerId: string) => ({
        partyType: "partner",
        partyId: partnerId,
        amountMinor: "70000",
        occurredOn: "2026-07-15",
        direction: "paid",
      }),
    },
    {
      name: "cost borne by a customer, on a vehicle",
      path: "/api/expense",
      body: (s: Setup, partnerId: string, vehicleId: string) => ({
        vehicleId,
        category: "other",
        amountMinor: "50000",
        spentOn: "2026-07-15",
        borneBy: "customer",
        borneByCustomerId: s.customerId,
        paidByUserId: partnerId,
      }),
    },
  ])(
    "a repeat after everyone and everything named was archived is answered with the first record: $name (GAP-288)",
    async ({ path, body }) => {
      const ctx = new TestContext(db);
      const s = await setup(ctx);
      const partner = await mintUser(db, ctx, s.businessId, "owner");
      const vehicleId = await ctx.createVehicle(s.businessId);
      const sent = { ...body(s, partner.userId, vehicleId), requestKey: newId() };

      const { statuses, firstBody, secondBody } = await postTwice(path, s.token, sent, async () => {
        const now = "2026-07-20T06:00:00Z";
        await db
          .update(customer)
          .set({ voidedAt: now, voidedReason: "Gone", voidedBy: partner.userId })
          .where(eq(customer.id, s.customerId));
        await db
          .update(vehicle)
          .set({ lifecycle: "archived", archivedOn: "2026-07-01" })
          .where(eq(vehicle.id, vehicleId));
        await db
          .update(businessMember)
          .set({ revokedAt: now })
          .where(eq(businessMember.userId, partner.userId));
      });
      const unkeyed = await post(path, s.token, { ...sent, requestKey: undefined });
      ctx.trackAllMoneyOf(s.businessId);
      await ctx.cleanup();

      expect(statuses).toEqual([201, 201]);
      expect(secondBody).toEqual(firstBody);
      // The same request as a new one is refused, so it was the key that answered.
      expect(unkeyed.status).toBeGreaterThanOrEqual(400);
    },
  );

  it("a repeated payment settles its dues once, and lists them oldest first as it did the first time", async () => {
    const ctx = new TestContext(db);
    const s = await setup(ctx);
    const due = (dueOn: string) =>
      ctx.createObligation(s.businessId, s.periodId, {
        partyType: "customer",
        customerId: s.customerId,
        amountMinor: 70_000n,
        dueOn,
      });
    const older = await due("2026-06-12");
    const newer = await due("2026-07-12");
    const sent = {
      partyType: "customer",
      partyId: s.customerId,
      amountMinor: "100000",
      occurredOn: "2026-07-15",
      requestKey: newId(),
    };

    const first = await created(await post("/api/payment", s.token, sent));
    ctx.trackCreatedPayment(first.id);
    const second: unknown = await (await post("/api/payment", s.token, sent)).json();
    const settled = await db
      .select({ id: obligation.id, settledMinor: obligation.settledMinor })
      .from(obligation)
      .where(eq(obligation.businessId, s.businessId));
    await ctx.cleanup();

    expect(second).toEqual(first);
    expect(second).toMatchObject({
      allocations: [
        { obligationId: older, amountMinor: "70000" },
        { obligationId: newer, amountMinor: "30000" },
      ],
      unallocatedMinor: "0",
    });
    expect(new Map(settled.map((o) => [o.id, o.settledMinor]))).toEqual(
      new Map([
        [older, 70_000n],
        [newer, 30_000n],
      ]),
    );
  });

  it("a repeated payment is answered with its own dues, each as it stands by then (GAP-317)", async () => {
    const ctx = new TestContext(db);
    const s = await setup(ctx);
    const due = (kind: "rent" | "mileage_excess", dueOn: string) =>
      ctx.createObligation(s.businessId, s.periodId, {
        partyType: "customer",
        customerId: s.customerId,
        amountMinor: 70_000n,
        kind,
        dueOn,
      });
    const older = await due("rent", "2026-06-12");
    const newer = await due("mileage_excess", "2026-07-12");
    const collect = (amountMinor: string) => ({
      partyType: "customer",
      partyId: s.customerId,
      amountMinor,
      occurredOn: "2026-07-15",
      requestKey: newId(),
    });
    const sent = collect("100000");
    ctx.trackCreatedPayment((await created(await post("/api/payment", s.token, sent))).id);
    // Somebody collects the rest, so neither due is on the list of open ones.
    ctx.trackCreatedPayment(
      (await created(await post("/api/payment", s.token, collect("40000")))).id,
    );
    const repeat: unknown = await (await post("/api/payment", s.token, sent)).json();
    await ctx.cleanup();

    expect(repeat).toMatchObject({
      amountMinor: "100000",
      allocations: [
        {
          obligationId: older,
          amountMinor: "70000",
          kind: "rent",
          dueOn: "2026-06-12",
          status: "paid",
        },
        {
          obligationId: newer,
          amountMinor: "30000",
          kind: "mileage_excess",
          dueOn: "2026-07-12",
          status: "paid",
        },
      ],
      unallocatedMinor: "0",
    });
  });

  describe("what a repeated payment says it settled (GAP-392)", () => {
    /** Rs 1,000 over a rent of Rs 700 due 12 June and one due 12 July. */
    async function paid(ctx: TestContext) {
      const s = await setup(ctx);
      const due = (dueOn: string) =>
        ctx.createObligation(s.businessId, s.periodId, {
          partyType: "customer",
          customerId: s.customerId,
          amountMinor: 70_000n,
          kind: "rent",
          dueOn,
        });
      const dues = { june: await due("2026-06-12"), july: await due("2026-07-12") };
      const sent = {
        partyType: "customer",
        partyId: s.customerId,
        amountMinor: "100000",
        occurredOn: "2026-07-15",
        requestKey: newId(),
      };
      const { id } = await created(await post("/api/payment", s.token, sent));
      ctx.trackCreatedPayment(id);
      const again = async (): Promise<unknown> =>
        (await post("/api/payment", s.token, sent)).json();
      return { ...s, ...dues, id, again };
    }

    it("leaves out a share that was voided since, and holds that money as credit", async () => {
      const ctx = new TestContext(db);
      const p = await paid(ctx);
      const [ofJune, ofJuly] = (await findPaymentAllocationsForPayment(db, p.id)).reverse();
      await voidPaymentAllocation(db, ofJune?.id ?? "", {
        voidedReason: "the due was voided",
        voidedBy: p.userId,
      });
      const repeat = await p.again();
      await ctx.cleanup();

      expect([ofJune?.obligationId, ofJuly?.obligationId]).toEqual([p.june, p.july]);
      expect(repeat).toMatchObject({
        id: p.id,
        allocations: [{ obligationId: p.july, amountMinor: "30000" }],
        unallocatedMinor: "70000",
      });
    });

    it("gives each due its own date, not the day it counts as late from, and how it stands by then", async () => {
      const ctx = new TestContext(db);
      const p = await paid(ctx);
      await db
        .update(obligation)
        .set({ effectiveDueOn: "2026-07-20", waivedMinor: 40_000n, status: "waived" })
        .where(eq(obligation.id, p.july));
      const repeat = await p.again();
      await ctx.cleanup();

      expect(repeat).toMatchObject({
        allocations: [
          { obligationId: p.june, dueOn: "2026-06-12", status: "paid" },
          { obligationId: p.july, dueOn: "2026-07-12", status: "waived" },
        ],
      });
    });

    it("cannot name another business's dues, even given that business's payment", async () => {
      const ctx = new TestContext(db);
      const theirs = await paid(ctx);
      const ours = await setup(ctx);
      const [asked, own] = [
        await findDuesPaidByPayment(db, ours.businessId, theirs.id),
        await findDuesPaidByPayment(db, theirs.businessId, theirs.id),
      ];
      await ctx.cleanup();

      expect(asked).toEqual([]);
      expect(own).toHaveLength(2);
    });
  });

  it("a repeated fuel fill keeps one expense and one odometer reading", async () => {
    const ctx = new TestContext(db);
    const s = await setup(ctx);
    const vehicleId = await ctx.createVehicle(s.businessId);
    const sent = {
      vehicleId,
      category: "fuel",
      amountMinor: "500000",
      spentOn: "2026-07-05",
      litres: 20.55,
      odometerReadingKm: 45000,
      odometerSource: "reported",
      requestKey: newId(),
    };

    const { statuses, firstBody, secondBody } = await postTwice("/api/expense", s.token, sent);
    const { odometerReadingId } = firstBody as { id: string; odometerReadingId?: string };
    ctx.trackCreatedExpense(firstBody.id, odometerReadingId);
    const readings = await db
      .select({ id: odometerReading.id })
      .from(odometerReading)
      .where(eq(odometerReading.vehicleId, vehicleId));
    await ctx.cleanup();

    expect(statuses).toEqual([201, 201]);
    expect(secondBody).toEqual(firstBody);
    expect(readings).toEqual([{ id: odometerReadingId }]);
  });

  it("a repeated replacement is a repeat, not 'already replaced' — it breaks both unique indexes at once", async () => {
    const ctx = new TestContext(db);
    const s = await setup(ctx);
    const cost = { category: "office", amountMinor: "50000", spentOn: "2026-07-15" };
    const mistake = await created(await post("/api/expense", s.token, cost));
    ctx.trackCreatedExpense(mistake.id);
    await post(`/api/expense/${mistake.id}/void`, s.token, { reason: "Wrong amount" });

    const sent = {
      ...cost,
      amountMinor: "55000",
      replacesId: mistake.id,
      requestKey: newId(),
    };
    const { statuses, firstBody, secondBody } = await postTwice("/api/expense", s.token, sent);
    ctx.trackCreatedExpense(firstBody.id);
    await ctx.cleanup();

    expect(statuses).toEqual([201, 201]);
    expect(secondBody).toEqual(firstBody);
  });
});
