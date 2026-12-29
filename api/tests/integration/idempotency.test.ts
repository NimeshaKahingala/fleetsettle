import { newId } from "@fleetsettle/shared";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import {
  bankingEvent,
  expense,
  obligation,
  odometerReading,
  payment,
} from "../../src/db/schema.js";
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
    /** Tears down every row the business holds, so a failing case (two rows where one was due) still cleans up. */
    async function finish(ctx: TestContext, ...businessIds: string[]) {
      for (const businessId of businessIds) {
        for (const row of await ids(businessId)) track(ctx, row.id);
      }
      await ctx.cleanup();
    }

    it("the same key twice — one row, and the same answer both times", async () => {
      const ctx = new TestContext(db);
      const s = await setup(ctx);
      const sent = { ...body(s), requestKey: newId() };

      const first = await post(path, s.token, sent);
      const firstBody: unknown = await first.json();
      const second = await post(path, s.token, sent);
      const secondBody: unknown = await second.json();
      const rows = await ids(s.businessId);
      await finish(ctx, s.businessId);

      expect([first.status, second.status]).toEqual([201, 201]);
      expect(secondBody).toEqual(firstBody);
      expect(rows).toHaveLength(1);
    });

    it("the same key twice at once — one row, both answered with it", async () => {
      const ctx = new TestContext(db);
      const s = await setup(ctx);
      const sent = { ...body(s), requestKey: newId() };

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
      const ctx = new TestContext(db);
      const s = await setup(ctx);
      const sent = { ...body(s), requestKey: newId() };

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
      const ctx = new TestContext(db);
      const s = await setup(ctx);
      const sent = { ...body(s), requestKey: newId() };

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
        message: expect.stringContaining("changed or cancelled") as string,
      });
      expect(rows).toEqual([{ id: first.id }]);
    });

    it("a repeat after the month has closed is answered with the first record", async () => {
      const ctx = new TestContext(db);
      const s = await setup(ctx);
      const sent = { ...body(s), requestKey: newId() };

      const first = await post(path, s.token, sent);
      const firstBody: unknown = await first.json();
      await ctx.closePeriod(s.periodId);
      await ctx.createOpenPeriod(s.businessId, {
        periodStart: "2026-08-01",
        periodEnd: "2026-08-31",
      });
      const second = await post(path, s.token, sent);
      const secondBody: unknown = await second.json();
      const rows = await ids(s.businessId);
      await finish(ctx, s.businessId);

      expect([first.status, second.status]).toEqual([201, 201]);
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

    const first = await post("/api/expense", s.token, sent);
    const answer: unknown = await first.json();
    const firstBody = answer as { id: string; odometerReadingId: string };
    ctx.trackCreatedExpense(firstBody.id, firstBody.odometerReadingId);
    const second = await post("/api/expense", s.token, sent);
    const secondBody: unknown = await second.json();
    const readings = await db
      .select({ id: odometerReading.id })
      .from(odometerReading)
      .where(eq(odometerReading.vehicleId, vehicleId));
    await ctx.cleanup();

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(secondBody).toEqual(firstBody);
    expect(readings).toEqual([{ id: firstBody.odometerReadingId }]);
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
    const first = await post("/api/expense", s.token, sent);
    const firstBody = await created(first);
    ctx.trackCreatedExpense(firstBody.id);
    const second = await post("/api/expense", s.token, sent);
    const secondBody: unknown = await second.json();
    await ctx.cleanup();

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(secondBody).toEqual(firstBody);
  });
});
