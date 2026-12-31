import { newId } from "@fleetsettle/shared";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import {
  adjustment,
  businessMember,
  capitalContribution,
  customer,
  depositMovement,
  driver,
  vehicle,
  vehicleLoan,
} from "../../src/db/schema.js";
import { mintUser, signAccessToken } from "../support/auth.js";
import { post } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/** The ids these endpoints answer with, each naming its own after what it wrote. */
interface Answer {
  id?: string;
  settlementId?: string;
  obligationId?: string;
  deductedFromFeeOffsetId?: string | null;
  adjustmentId?: string;
}

async function bodyOf(res: Response): Promise<Answer> {
  const body: unknown = await res.json();
  return body as Answer;
}

const idOf = async (res: Response) => String((await bodyOf(res)).id);

/**
 * GAP-279, migration 0049: what `idempotency.test.ts` proves for payments,
 * costs and banking, for every other money entry a person can save by hand.
 *
 * Wherever a limit applies, the entry each path sends uses all of it: the
 * whole advance, the whole deposit, the last of the loan. So every repeat here
 * is also a repeat of an entry the limit would now refuse.
 */
describe("a repeated money entry is recorded once (GAP-279, migration 0049)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  async function setup(ctx: TestContext) {
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const partner = await mintUser(db, ctx, businessId, "owner");
    return {
      ctx,
      businessId,
      periodId,
      token: await signAccessToken(owner.asgardeoSub),
      ownerId: owner.userId,
      partnerId: partner.userId,
      driverId: await ctx.createDriver(businessId),
      customerId: await ctx.createCustomer(businessId),
      vehicleId: await ctx.createVehicle(businessId),
    };
  }
  type Setup = Awaited<ReturnType<typeof setup>>;

  /** One entry, ready to send: where, what, details that make it a different entry, and what cancels it once saved. */
  interface Entry {
    path: string;
    body: Record<string, unknown>;
    changed: Record<string, unknown>[];
    cancelPath?: (answer: Answer, key: string) => string | Promise<string>;
  }

  const customerDue = (s: Setup, amountMinor: bigint) =>
    s.ctx.createObligation(s.businessId, s.periodId, {
      partyType: "customer",
      customerId: s.customerId,
      amountMinor,
    });

  async function depositOf(
    s: Setup,
    amountMinor: bigint,
    overrides: Parameters<TestContext["createDeposit"]>[1] = {},
  ) {
    const id = await s.ctx.createDeposit(s.businessId, { customerId: s.customerId, ...overrides });
    await s.ctx.createDepositMovement(s.businessId, s.periodId, id, { amountMinor });
    return id;
  }

  async function cancelMovement(key: string) {
    const [row] = await db
      .select({ id: depositMovement.id, depositId: depositMovement.depositId })
      .from(depositMovement)
      .where(eq(depositMovement.requestKey, key));
    return `/api/deposit/${row?.depositId ?? ""}/movement/${row?.id ?? ""}/void`;
  }

  async function savedLoan(s: Setup, totalRepayableMinor: string) {
    const res = await post("/api/vehicle-loan", s.token, {
      vehicleId: s.vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "100000",
      totalRepayableMinor,
      termMonths: 12,
      startedOn: "2026-07-01",
    });
    return idOf(res);
  }

  /** The three ways a deposit is disposed of in one tap, from the release list and from a rental's closing. */
  const DISPOSALS = (["release", "settle-deposit"] as const).flatMap((from) =>
    (
      [
        { action: "refund", body: {}, changed: [{ occurredOn: "2026-07-16" }] },
        {
          action: "retain",
          body: { amountMinor: "50000", reason: "Dent" },
          changed: [{ amountMinor: "40000" }, { reason: "Scratch" }],
        },
        { action: "apply", body: {}, changed: [{ action: "refund" }] },
      ] as const
    ).map(({ action, body, changed }) => ({
      name: `${from}: ${action}`,
      status: 200,
      prepare: async (s: Setup): Promise<Entry> => {
        // Two dues, so an apply writes two movements for its one key.
        await customerDue(s, 30_000n);
        await customerDue(s, 30_000n);
        let path;
        if (from === "release") {
          path = `/api/deposit/${await depositOf(s, 50_000n, { status: "hold_window" })}/release`;
        } else {
          const leaseId = await s.ctx.createLease(s.businessId, s.vehicleId, s.customerId, {
            status: "closing",
            endDate: "2026-07-14",
          });
          await depositOf(s, 50_000n, { leaseId });
          path = `/api/lease/${leaseId}/settle-deposit`;
        }
        return {
          path,
          body: { action, ...body, occurredOn: "2026-07-15" },
          changed: [...changed],
          cancelPath: (_answer, key) => cancelMovement(key),
        };
      },
    })),
  );

  const PATHS: { name: string; status: number; prepare: (s: Setup) => Promise<Entry> | Entry }[] = [
    {
      name: "advance",
      status: 201,
      prepare: (s) => ({
        path: "/api/advance",
        body: { driverId: s.driverId, amountMinor: "50000", issuedOn: "2026-07-15" },
        changed: [{ amountMinor: "60000" }, { issuedOn: "2026-07-16" }],
        cancelPath: (a) => `/api/advance/${String(a.id)}/void`,
      }),
    },
    {
      name: "advance settled in full",
      status: 200,
      prepare: async (s) => {
        const id = await s.ctx.createAdvance(s.businessId, s.periodId, s.driverId, {
          amountMinor: 50_000n,
        });
        return {
          path: `/api/advance/${id}/settle`,
          body: { kind: "returned", amountMinor: "50000", occurredOn: "2026-07-15" },
          changed: [{ kind: "spent" }, { amountMinor: "40000" }],
          cancelPath: (a) => `/api/advance/${id}/settlement/${String(a.settlementId)}/void`,
        };
      },
    },
    {
      name: "deposit top-up",
      status: 200,
      prepare: async (s) => ({
        path: `/api/deposit/${await depositOf(s, 50_000n)}/movement`,
        body: { movementType: "topped_up", amountMinor: "20000", occurredOn: "2026-07-15" },
        changed: [{ amountMinor: "30000" }, { reason: "Second half" }],
        cancelPath: (_a, key) => cancelMovement(key),
      }),
    },
    {
      name: "whole deposit applied to a due",
      status: 200,
      prepare: async (s) => ({
        path: `/api/deposit/${await depositOf(s, 50_000n)}/movement`,
        body: {
          movementType: "applied",
          amountMinor: "50000",
          occurredOn: "2026-07-15",
          obligationId: await customerDue(s, 50_000n),
        },
        changed: [{ amountMinor: "40000" }, { occurredOn: "2026-07-16" }],
        cancelPath: (_a, key) => cancelMovement(key),
      }),
    },
    {
      name: "whole deposit handed back",
      status: 200,
      prepare: async (s) => ({
        path: `/api/deposit/${await depositOf(s, 50_000n, { partyType: "driver", driverId: s.driverId })}/movement`,
        body: { movementType: "refunded", amountMinor: "50000", occurredOn: "2026-07-15" },
        changed: [{ movementType: "retained" }, { amountMinor: "40000" }],
        cancelPath: (_a, key) => cancelMovement(key),
      }),
    },
    ...DISPOSALS,
    {
      name: "capital contribution",
      status: 201,
      prepare: (s) => ({
        path: "/api/capital-contribution",
        body: {
          vehicleId: s.vehicleId,
          userId: s.partnerId,
          amountMinor: "50000",
          contributedOn: "2026-07-15",
        },
        changed: [{ amountMinor: "60000" }, { note: "New tyres" }],
        cancelPath: (a) => `/api/capital-contribution/${String(a.id)}/void`,
      }),
    },
    {
      name: "partner payout",
      status: 201,
      prepare: (s) => ({
        path: "/api/partner-payout",
        body: {
          userId: s.partnerId,
          amountMinor: "50000",
          kind: "payout",
          occurredOn: "2026-07-15",
        },
        changed: [{ amountMinor: "60000" }, { kind: "partner_settlement" }],
        cancelPath: (a) => `/api/partner-payout/${String(a.id)}/void`,
      }),
    },
    {
      name: "write-off with no due named",
      status: 201,
      prepare: (s) => ({
        path: "/api/write-off",
        body: {
          partyType: "customer",
          partyCustomerId: s.customerId,
          amountMinor: "50000",
          reason: "Left the country",
          writtenOffOn: "2026-07-15",
        },
        changed: [{ amountMinor: "60000" }, { vehicleId: s.vehicleId }],
        cancelPath: (a) => `/api/write-off/${String(a.id)}/void`,
      }),
    },
    {
      name: "write-off of a whole due",
      status: 201,
      prepare: async (s) => ({
        path: "/api/write-off",
        body: {
          obligationId: await customerDue(s, 50_000n),
          partyType: "customer",
          partyCustomerId: s.customerId,
          amountMinor: "50000",
          reason: "Left the country",
          writtenOffOn: "2026-07-15",
        },
        changed: [{ amountMinor: "40000" }, { reason: "Agreed" }],
        cancelPath: (a) => `/api/write-off/${String(a.id)}/void`,
      }),
    },
    {
      name: "write-off recovery",
      status: 201,
      prepare: async (s) => {
        const res = await post("/api/write-off", s.token, {
          partyType: "customer",
          partyCustomerId: s.customerId,
          amountMinor: "50000",
          reason: "Left the country",
          writtenOffOn: "2026-07-10",
        });
        const id = await idOf(res);
        return {
          path: `/api/write-off/${id}/recovery`,
          body: { amountMinor: "50000", occurredOn: "2026-07-15" },
          changed: [{ amountMinor: "40000" }, { occurredOn: "2026-07-16" }],
          cancelPath: (a) => `/api/write-off/${id}/recovery/${String(a.id)}/void`,
        };
      },
    },
    {
      name: "late charge to a customer",
      status: 201,
      prepare: async (s) => ({
        path: "/api/post-closure-charge",
        body: {
          partyType: "customer",
          partyCustomerId: s.customerId,
          sourceType: "lease",
          sourceId: await s.ctx.createLease(s.businessId, s.vehicleId, s.customerId, {
            status: "closed",
            endDate: "2026-07-14",
          }),
          amountMinor: "50000",
          dueOn: "2026-07-15",
        },
        changed: [{ amountMinor: "60000" }, { vehicleId: s.vehicleId }],
        cancelPath: (a) => `/api/obligation/${String(a.obligationId)}/void`,
      }),
    },
    {
      name: "late charge deducted from a driver's fee",
      status: 201,
      prepare: async (s) => {
        await s.ctx.createObligation(s.businessId, s.periodId, {
          direction: "owed_by_us",
          driverId: s.driverId,
          kind: "driver_fee",
          amountMinor: 50_000n,
        });
        return {
          path: "/api/post-closure-charge",
          body: {
            partyType: "driver",
            partyDriverId: s.driverId,
            sourceType: "trip",
            sourceId: await s.ctx.createTrip(s.businessId, s.vehicleId, s.periodId),
            amountMinor: "50000",
            dueOn: "2026-07-15",
            deductFromFee: true,
          },
          changed: [{ amountMinor: "40000" }, { deductFromFee: false }],
          cancelPath: (a) => `/api/offset/${String(a.deductedFromFeeOffsetId)}/void`,
        };
      },
    },
    {
      name: "late fee on a due",
      status: 201,
      prepare: async (s) => ({
        path: "/api/adjustment",
        body: {
          obligationId: await customerDue(s, 50_000n),
          adjustmentType: "late_fee",
          amountMinor: "5000",
          sign: 1,
          occurredOn: "2026-07-15",
        },
        changed: [{ amountMinor: "6000" }, { occurredOn: "2026-07-16" }],
        cancelPath: (a) => `/api/adjustment/${String(a.adjustmentId)}/void`,
      }),
    },
    {
      name: "waiver of a whole due",
      status: 201,
      prepare: async (s) => ({
        path: "/api/adjustment",
        body: {
          obligationId: await customerDue(s, 50_000n),
          adjustmentType: "waiver",
          amountMinor: "50000",
          sign: -1,
          reason: "Good customer",
          occurredOn: "2026-07-15",
        },
        changed: [{ amountMinor: "40000" }, { reason: "Agreed" }],
        cancelPath: (a) => `/api/adjustment/${String(a.adjustmentId)}/void`,
      }),
    },
    {
      name: "vehicle loan with a down payment",
      status: 201,
      prepare: (s) => ({
        path: "/api/vehicle-loan",
        body: {
          vehicleId: s.vehicleId,
          lender: "Peoples Leasing",
          principalMinor: "100000",
          totalRepayableMinor: "150000",
          termMonths: 12,
          downPaymentMinor: "20000",
          downPaymentByUserId: s.partnerId,
          purchaseCostMinor: "120000",
          startedOn: "2026-07-15",
        },
        changed: [
          { principalMinor: "90000" },
          { downPaymentMinor: "30000" },
          { downPaymentMinor: undefined, downPaymentByUserId: undefined },
          { purchaseCostMinor: "130000" },
          { paymentDay: 5 },
        ],
        // The loan itself has no way to be cancelled; its down payment does.
        cancelPath: async (_a, key) => {
          const [row] = await db
            .select({ id: capitalContribution.id })
            .from(capitalContribution)
            .where(eq(capitalContribution.requestKey, key));
          return `/api/capital-contribution/${row?.id ?? ""}/void`;
        },
      }),
    },
    {
      name: "last payment on a vehicle loan",
      status: 201,
      prepare: async (s) => {
        const loanId = await savedLoan(s, "150000");
        return {
          path: `/api/vehicle-loan/${loanId}/payment`,
          body: { amountMinor: "150000", paidOn: "2026-07-15" },
          changed: [{ amountMinor: "140000" }, { note: "Last one" }],
          cancelPath: (a) => `/api/vehicle-loan/${loanId}/payment/${String(a.id)}/void`,
        };
      },
    },
    {
      name: "offset of everything owed both ways",
      status: 201,
      prepare: async (s) => {
        for (const direction of ["owed_to_us", "owed_by_us"] as const) {
          await s.ctx.createObligation(s.businessId, s.periodId, {
            direction,
            driverId: s.driverId,
            amountMinor: 50_000n,
          });
        }
        return {
          path: "/api/offset",
          body: { driverId: s.driverId, amountMinor: "50000", occurredOn: "2026-07-15" },
          changed: [{ amountMinor: "40000" }, { note: "Agreed" }],
          cancelPath: (a) => `/api/offset/${String(a.id)}/void`,
        };
      },
    },
    {
      // No `cancelPath`: a correction cannot be cancelled.
      name: "correction of a whole payment",
      status: 200,
      prepare: async (s) => {
        await customerDue(s, 50_000n);
        const res = await post("/api/payment", s.token, {
          partyType: "customer",
          partyId: s.customerId,
          amountMinor: "50000",
          occurredOn: "2026-07-10",
        });
        return {
          path: `/api/payment/${await idOf(res)}/correct`,
          body: {
            differenceMinor: "50000",
            bearer: "back_to_arrears",
            reason: "Entered by mistake",
            correctedOn: "2026-07-15",
          },
          changed: [{ differenceMinor: "40000" }, { bearer: "absorbed_loss" }],
        };
      },
    },
  ];

  /** Rows and totals in every table a money entry can write to, so "nothing more was recorded" means nowhere. */
  async function booksOf(businessId: string) {
    const totals = await db.execute(sql`
      SELECT 'advance' AS entry, count(*)::text AS n, sum(amount_minor)::text AS total FROM advance WHERE business_id = ${businessId}
      UNION ALL SELECT 'settlement', count(*)::text, sum(amount_minor)::text FROM advance_settlement WHERE business_id = ${businessId}
      UNION ALL SELECT 'deposit ' || movement_type, count(*)::text, sum(amount_minor)::text FROM deposit_movement WHERE business_id = ${businessId} GROUP BY movement_type
      UNION ALL SELECT 'offset', count(*)::text, sum(amount_minor)::text FROM offset_record WHERE business_id = ${businessId}
      UNION ALL SELECT 'contribution', count(*)::text, sum(amount_minor)::text FROM capital_contribution WHERE business_id = ${businessId}
      UNION ALL SELECT 'payout', count(*)::text, sum(amount_minor)::text FROM partner_payout WHERE business_id = ${businessId}
      UNION ALL SELECT 'write-off', count(*)::text, sum(amount_minor)::text FROM write_off WHERE business_id = ${businessId}
      UNION ALL SELECT 'recovery', count(*)::text, sum(amount_minor)::text FROM write_off_recovery WHERE business_id = ${businessId}
      UNION ALL SELECT 'payment ' || status, count(*)::text, sum(amount_minor)::text FROM payment WHERE business_id = ${businessId} GROUP BY status
      UNION ALL SELECT 'correction', count(*)::text, sum(difference_minor)::text FROM payment_correction WHERE business_id = ${businessId}
      UNION ALL SELECT 'adjustment', count(*)::text, sum(sign * amount_minor)::text FROM adjustment WHERE business_id = ${businessId}
      UNION ALL SELECT 'expense', count(*)::text, sum(amount_minor)::text FROM expense WHERE business_id = ${businessId}
      UNION ALL SELECT 'loan payment', count(*)::text, sum(amount_minor)::text FROM loan_payment WHERE business_id = ${businessId}
      UNION ALL SELECT 'loan', count(*)::text, sum(l.principal_minor)::text FROM vehicle_loan l JOIN vehicle v ON v.id = l.vehicle_id WHERE v.business_id = ${businessId}
      UNION ALL SELECT 'due ' || status, count(*)::text, sum(amount_minor)::text || ' settled ' || sum(settled_minor)::text || ' waived ' || sum(waived_minor)::text || ' written off ' || sum(written_off_minor)::text FROM obligation WHERE business_id = ${businessId} GROUP BY status
      ORDER BY 1`);
    return totals.rows;
  }

  async function answer(res: Response) {
    return { status: res.status, body: await bodyOf(res) };
  }

  async function finish(ctx: TestContext, ...businessIds: string[]) {
    for (const businessId of businessIds) ctx.trackAllMoneyOf(businessId);
    await ctx.cleanup();
  }

  describe.each(PATHS)("$name", ({ status, prepare }) => {
    /** Sends the entry, lets `between` change the world, sends it again. */
    async function sendTwice(between: (s: Setup) => Promise<unknown> = () => Promise.resolve()) {
      const ctx = new TestContext(db);
      const s = await setup(ctx);
      const entry = await prepare(s);
      const sent = { ...entry.body, requestKey: newId() };
      const before = await booksOf(s.businessId);
      const first = await answer(await post(entry.path, s.token, sent));
      const saved = await booksOf(s.businessId);
      await between(s);
      const second = await answer(await post(entry.path, s.token, sent));
      const after = await booksOf(s.businessId);
      await finish(ctx, s.businessId);
      return { before, first, saved, second, after };
    }

    function expectOneEntry(r: Awaited<ReturnType<typeof sendTwice>>) {
      expect(r.first.status).toBe(status);
      expect(r.saved).not.toEqual(r.before);
      expect(r.second).toEqual(r.first);
      expect(r.after).toEqual(r.saved);
    }

    it("the same key twice — recorded once, and the same answer both times", async () => {
      expectOneEntry(await sendTwice());
    });

    // Closed with no later month open yet, so nothing at all can be saved.
    it("a repeat after the month has closed is answered with the first entry", async () => {
      expectOneEntry(await sendTwice(({ ctx, periodId }) => ctx.closePeriod(periodId)));
    });

    it("a repeat after everyone and everything named was archived is answered with the first entry", async () => {
      expectOneEntry(
        await sendTwice(async (s) => {
          const now = "2026-07-20T06:00:00Z";
          const gone = { voidedAt: now, voidedReason: "Gone", voidedBy: s.ownerId };
          await db.update(driver).set(gone).where(eq(driver.id, s.driverId));
          await db.update(customer).set(gone).where(eq(customer.id, s.customerId));
          await db
            .update(vehicle)
            .set({ lifecycle: "archived", archivedOn: "2026-07-01" })
            .where(eq(vehicle.id, s.vehicleId));
          await db
            .update(businessMember)
            .set({ revokedAt: now })
            .where(
              and(
                eq(businessMember.businessId, s.businessId),
                eq(businessMember.userId, s.partnerId),
              ),
            );
        }),
      );
    });

    // Two real requests at once only where the database takes more than one
    // connection: the in-memory harness queues them.
    it("the same key twice at once — recorded once, both answered with it", async () => {
      const ctx = new TestContext(db);
      const [alone, together] = [await setup(ctx), await setup(ctx)];
      const [one, two] = [await prepare(alone), await prepare(together)];
      const requestKey = newId();

      await post(one.path, alone.token, one.body);
      const sent = { ...two.body, requestKey };
      const both = await Promise.all([
        post(two.path, together.token, sent),
        post(two.path, together.token, sent),
      ]);
      const answers = await Promise.all(both.map(answer));
      const [expected, books] = [
        await booksOf(alone.businessId),
        await booksOf(together.businessId),
      ];
      await finish(ctx, alone.businessId, together.businessId);

      expect(answers.map((a) => a.status)).toEqual([status, status]);
      expect(answers[1]?.body).toEqual(answers[0]?.body);
      expect(books).toEqual(expected);
    });

    it("409 REQUEST_KEY_REUSED — the same key with any detail changed is never answered as saved", async () => {
      const ctx = new TestContext(db);
      const s = await setup(ctx);
      const { path, body, changed } = await prepare(s);
      const sent = { ...body, requestKey: newId() };

      const first = await post(path, s.token, sent);
      const saved = await booksOf(s.businessId);
      const answers = [];
      for (const change of changed) {
        answers.push(await answer(await post(path, s.token, { ...sent, ...change })));
      }
      const after = await booksOf(s.businessId);
      await finish(ctx, s.businessId);

      expect(first.status).toBe(status);
      const refused = { status: 409, body: { code: "REQUEST_KEY_REUSED" } };
      expect(answers).toMatchObject(changed.map(() => refused));
      expect(after).toEqual(saved);
    });

    it("409 REQUEST_KEY_REUSED — a repeat of an entry since cancelled is neither saved again nor called saved", async () => {
      const ctx = new TestContext(db);
      const s = await setup(ctx);
      const { path, body, cancelPath } = await prepare(s);
      if (cancelPath === undefined) {
        await finish(ctx, s.businessId);
        return;
      }
      const requestKey = newId();
      const sent = { ...body, requestKey };

      const first = await answer(await post(path, s.token, sent));
      const cancelled = await post(await cancelPath(first.body, requestKey), s.token, {
        reason: "Entered by mistake",
      });
      const saved = await booksOf(s.businessId);
      const second = await answer(await post(path, s.token, sent));
      const after = await booksOf(s.businessId);
      await finish(ctx, s.businessId);

      expect(cancelled.status).toBe(200);
      expect(second).toMatchObject({
        status: 409,
        body: {
          code: "REQUEST_KEY_REUSED",
          error: expect.stringContaining("changed or cancelled") as string,
        },
      });
      expect(after).toEqual(saved);
    });

    it("one business's key neither answers nor blocks another's entry", async () => {
      const ctx = new TestContext(db);
      const [a, b] = [await setup(ctx), await setup(ctx)];
      const [forA, forB] = [await prepare(a), await prepare(b)];
      const requestKey = newId();

      const answerA = await answer(await post(forA.path, a.token, { ...forA.body, requestKey }));
      const answerB = await answer(await post(forB.path, b.token, { ...forB.body, requestKey }));
      // A's own entry, sent by B with the key it was saved under.
      const probe = await answer(await post(forA.path, b.token, { ...forA.body, requestKey }));
      const [booksA, booksB] = [await booksOf(a.businessId), await booksOf(b.businessId)];
      await finish(ctx, a.businessId, b.businessId);

      expect([answerA.status, answerB.status]).toEqual([status, status]);
      expect(answerB.body).not.toEqual(answerA.body);
      expect(booksB).toEqual(booksA);
      // B's key names B's own, different entry, or A's record does not exist to it.
      expect([404, 409]).toContain(probe.status);
      expect(JSON.stringify(probe.body)).not.toContain(a.businessId);
    });

    it("no key, or a second key, is a separate entry, subject to every limit as before", async () => {
      const run = async (keys: [object, object]) => {
        const ctx = new TestContext(db);
        const s = await setup(ctx);
        const { path, body } = await prepare(s);
        const first = await post(path, s.token, { ...body, ...keys[0] });
        const saved = await booksOf(s.businessId);
        const second = await post(path, s.token, { ...body, ...keys[1] });
        const after = await booksOf(s.businessId);
        await finish(ctx, s.businessId);
        return { statuses: [first.status, second.status], saved, after };
      };

      const unkeyed = await run([{}, {}]);
      const twoKeys = await run([{ requestKey: newId() }, { requestKey: newId() }]);

      expect(unkeyed.statuses[0]).toBe(status);
      // Recorded again, or refused by its limit: never quietly answered as saved.
      if (unkeyed.statuses[1] === status) expect(unkeyed.after).not.toEqual(unkeyed.saved);
      else expect(unkeyed.after).toEqual(unkeyed.saved);
      expect(twoKeys).toEqual(unkeyed);
    });

    it("400 — a key that is not a UUID", async () => {
      const ctx = new TestContext(db);
      const s = await setup(ctx);
      const { path, body } = await prepare(s);
      const before = await booksOf(s.businessId);
      const res = await post(path, s.token, { ...body, requestKey: "again" });
      const after = await booksOf(s.businessId);
      await finish(ctx, s.businessId);

      expect(res.status).toBe(400);
      expect(after).toEqual(before);
    });
  });

  it("an advance settled since its first save is answered as it stands now, not as it was", async () => {
    const ctx = new TestContext(db);
    const s = await setup(ctx);
    const sent = {
      driverId: s.driverId,
      amountMinor: "50000",
      issuedOn: "2026-07-15",
      requestKey: newId(),
    };

    const first = await answer(await post("/api/advance", s.token, sent));
    await post(`/api/advance/${String(first.body.id)}/settle`, s.token, {
      kind: "returned",
      amountMinor: "20000",
      occurredOn: "2026-07-16",
    });
    const second = await answer(await post("/api/advance", s.token, sent));
    await finish(ctx, s.businessId);

    expect(first.body).toMatchObject({ status: "open", settledMinor: "0" });
    expect(second).toEqual({
      status: 201,
      body: { ...first.body, status: "part_settled", settledMinor: "20000" },
    });
  });

  it("a late fee sent with no date is still the same entry when the repeat arrives the next day", async () => {
    const ctx = new TestContext(db);
    const s = await setup(ctx);
    const sent = {
      obligationId: await customerDue(s, 50_000n),
      adjustmentType: "late_fee",
      amountMinor: "5000",
      sign: 1,
      requestKey: newId(),
    };

    const first = await answer(await post("/api/adjustment", s.token, sent));
    // Saved yesterday, as far as the repeat can tell.
    await db
      .update(adjustment)
      .set({ occurredOn: "2026-07-20" })
      .where(eq(adjustment.id, String(first.body.adjustmentId)));
    const second = await answer(await post("/api/adjustment", s.token, sent));
    const dated = await answer(
      await post("/api/adjustment", s.token, { ...sent, occurredOn: "2026-07-19" }),
    );
    await finish(ctx, s.businessId);

    expect(first.status).toBe(201);
    expect(second).toEqual(first);
    expect(dated).toMatchObject({ status: 409, body: { code: "REQUEST_KEY_REUSED" } });
  });

  it("a late charge his credit covered in full repeats as itself, with nothing deducted from his fee", async () => {
    const ctx = new TestContext(db);
    const s = await setup(ctx);
    await post("/api/payment", s.token, {
      partyType: "driver",
      partyId: s.driverId,
      amountMinor: "50000",
      occurredOn: "2026-07-10",
    });
    const sent = {
      partyType: "driver",
      partyDriverId: s.driverId,
      sourceType: "trip",
      sourceId: await s.ctx.createTrip(s.businessId, s.vehicleId, s.periodId),
      amountMinor: "50000",
      dueOn: "2026-07-15",
      deductFromFee: true,
      requestKey: newId(),
    };

    const first = await answer(await post("/api/post-closure-charge", s.token, sent));
    const saved = await booksOf(s.businessId);
    const second = await answer(await post("/api/post-closure-charge", s.token, sent));
    const after = await booksOf(s.businessId);
    await finish(ctx, s.businessId);

    expect(first).toMatchObject({
      status: 201,
      body: { status: "paid", deductedFromFeeOffsetId: null },
    });
    expect(second).toEqual(first);
    expect(after).toEqual(saved);
  });

  it("409 REQUEST_KEY_REUSED — a loan's key sent again for another vehicle", async () => {
    const ctx = new TestContext(db);
    const s = await setup(ctx);
    const sent = {
      vehicleId: s.vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "100000",
      totalRepayableMinor: "150000",
      termMonths: 12,
      startedOn: "2026-07-15",
      requestKey: newId(),
    };

    const first = await post("/api/vehicle-loan", s.token, sent);
    const saved = await booksOf(s.businessId);
    const second = await answer(
      await post("/api/vehicle-loan", s.token, {
        ...sent,
        vehicleId: await ctx.createVehicle(s.businessId, { registration: "SECOND-1" }),
      }),
    );
    const after = await booksOf(s.businessId);
    await finish(ctx, s.businessId);

    expect(first.status).toBe(201);
    expect(second).toMatchObject({ status: 409, body: { code: "REQUEST_KEY_REUSED" } });
    expect(after).toEqual(saved);
  });

  it("only the entry itself carries the key, plus the row that makes up a two-part entry", async () => {
    const ctx = new TestContext(db);
    const s = await setup(ctx);
    const requestKey = newId();
    await post("/api/vehicle-loan", s.token, {
      vehicleId: s.vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "100000",
      totalRepayableMinor: "150000",
      termMonths: 12,
      downPaymentMinor: "20000",
      downPaymentByUserId: s.partnerId,
      startedOn: "2026-07-15",
      requestKey,
    });
    const [loans, contributions] = [
      await db
        .select({ key: vehicleLoan.requestKey })
        .from(vehicleLoan)
        .where(eq(vehicleLoan.vehicleId, s.vehicleId)),
      await db
        .select({ key: capitalContribution.requestKey })
        .from(capitalContribution)
        .where(eq(capitalContribution.businessId, s.businessId)),
    ];
    await finish(ctx, s.businessId);

    expect(loans).toEqual([{ key: requestKey }]);
    expect(contributions).toEqual([{ key: requestKey }]);
  });
});
