import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { depositMovement, obligation } from "../../src/db/schema.js";
import { voidDepositMovement } from "../../src/domain/deposit.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { get, post } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

interface StartLeaseBody {
  id: string;
  depositId: string | null;
}

interface ReleaseResponseBody {
  depositId: string;
  status: "held" | "hold_window" | "released" | "applied" | "retained";
  heldMinor: string;
}

/**
 * GAP-230/F-2.7: a `hold_window` deposit — nothing before this endpoint
 * could ever move money out of one. Every test here starts a lease with a
 * deposit, closes it, then holds it (`action: "hold"`) exactly as
 * `lease-closure.test.ts`'s own settle-deposit suite does, since that is the
 * only way a deposit ever reaches `hold_window` in this system.
 */
describe("release a held deposit (GAP-230, F-2.7)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  async function startLease(
    token: string,
    vehicleId: string,
    customerId: string,
    overrides: Record<string, unknown> = {},
  ): Promise<StartLeaseBody> {
    const res = await post("/api/lease", token, {
      vehicleId,
      customerId,
      startDate: "2026-01-12",
      billingDay: 12,
      rentAmountMinor: "3100000",
      mileageDailyLimitKm: 100,
      mileageExcessRateMinor: "5000",
      odometerReadingKm: 0,
      odometerSource: "in_person",
      depositAmountMinor: "20000",
      ...overrides,
    });
    expect(res.status).toBe(201);
    return res.json();
  }

  /** The scaffolding every test here needs at minimum: a business, an open period, a vehicle on arrangement A, a customer, an owner token, and a started lease with a deposit — extracted once both `setUpHeldDeposit` and the plain-`held` test needed it verbatim (SonarCloud's new-code duplication gate caught the second copy). */
  async function setUpLeaseWithDeposit(ctx: TestContext, db: ReturnType<typeof writer>) {
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId, {
      periodStart: "2026-01-01",
      periodEnd: "2026-12-31",
    });
    const vehicleId = await ctx.createVehicle(businessId);
    await ctx.setVehicleArrangement(vehicleId, "A");
    const customerId = await ctx.createCustomer(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const started = await startLease(token, vehicleId, customerId);
    ctx.trackCreatedLease(started.id);

    return { businessId, periodId, customerId, token, userId: owner.userId, started };
  }

  /** Start → close → hold, the only path that ever puts a deposit into `hold_window`. */
  async function setUpHeldDeposit(
    ctx: TestContext,
    db: ReturnType<typeof writer>,
    options: { depositHoldDays?: number } = {},
  ) {
    const { businessId, periodId, customerId, token, userId, started } =
      await setUpLeaseWithDeposit(ctx, db);
    if (options.depositHoldDays !== undefined) {
      await ctx.setDepositHoldDays(businessId, options.depositHoldDays);
    }

    const closeRes = await post(`/api/lease/${started.id}/close`, token, {
      closingDate: "2026-01-21",
      finalPeriodMode: "full",
    });
    expect(closeRes.status).toBe(200);

    const holdRes = await post(`/api/lease/${started.id}/settle-deposit`, token, {
      action: "hold",
      occurredOn: "2026-01-21",
    });
    expect(holdRes.status).toBe(200);
    const holdBody: { holdReleaseDate: string } = await holdRes.json();

    return {
      businessId,
      periodId,
      customerId,
      leaseId: started.id,
      depositId: started.depositId!,
      token,
      userId,
      holdReleaseDate: holdBody.holdReleaseDate,
    };
  }

  /** The full-refund release call, asserted to succeed — repeated verbatim across several tests below (SonarCloud's new-code duplication gate caught the second copy). */
  async function refundInFull(depositId: string, token: string, occurredOn = "2026-01-25") {
    const res = await post(`/api/deposit/${depositId}/release`, token, {
      action: "refund",
      occurredOn,
    });
    expect(res.status).toBe(200);
    return res;
  }

  it("refund — pays back the full held balance and releases it", async () => {
    const ctx = new TestContext(db);
    const { depositId, token } = await setUpHeldDeposit(ctx, db);

    const res = await refundInFull(depositId, token);
    const body: ReleaseResponseBody = await res.json();
    expect(body).toMatchObject({ depositId, status: "released", heldMinor: "0" });

    await ctx.cleanup();
  });

  it("retain — keeps a portion with only a reason, no linked charge", async () => {
    const ctx = new TestContext(db);
    const { depositId, token } = await setUpHeldDeposit(ctx, db);

    const res = await post(`/api/deposit/${depositId}/release`, token, {
      action: "retain",
      amountMinor: "5000",
      reason: "Scratched bumper",
      occurredOn: "2026-01-25",
    });
    expect(res.status).toBe(200);
    const body: ReleaseResponseBody = await res.json();
    // GAP-232: keeping part is not the end of the deposit — the 15,000 left
    // is still owed back, so the deposit stays in its hold.
    expect(body).toMatchObject({ depositId, status: "hold_window", heldMinor: "15000" });

    await ctx.cleanup();
  });

  /** GAP-232's own shape: retain part, then the rest is still a liability everywhere a reader looks, and still refundable. */
  it("GAP-232 — after a partial retain the rest stays on the release list and in the cash position, and can be refunded", async () => {
    const ctx = new TestContext(db);
    const { depositId, token } = await setUpHeldDeposit(ctx, db);

    const retainRes = await post(`/api/deposit/${depositId}/release`, token, {
      action: "retain",
      amountMinor: "5000",
      reason: "Scratched bumper",
      occurredOn: "2026-01-25",
    });
    expect(retainRes.status).toBe(200);

    const listed: { depositId: string; heldMinor: string }[] = await (
      await get("/api/home/deposit-releases", token)
    ).json();
    expect(listed.find((r) => r.depositId === depositId)).toMatchObject({ heldMinor: "15000" });

    const cashBefore: { depositsHeldMinor: string } = await (
      await get("/api/reports/cash-position", token)
    ).json();
    expect(cashBefore.depositsHeldMinor).toBe("15000");

    const refundRes = await refundInFull(depositId, token, "2026-01-26");
    const body: ReleaseResponseBody = await refundRes.json();
    expect(body).toMatchObject({ depositId, status: "released", heldMinor: "0" });

    const refunds = await db
      .select({ amountMinor: depositMovement.amountMinor })
      .from(depositMovement)
      .where(
        and(eq(depositMovement.depositId, depositId), eq(depositMovement.movementType, "refunded")),
      );
    expect(refunds).toEqual([{ amountMinor: 15_000n }]);

    const cashAfter: { depositsHeldMinor: string } = await (
      await get("/api/reports/cash-position", token)
    ).json();
    expect(cashAfter.depositsHeldMinor).toBe("0");

    await ctx.cleanup();
  });

  it("GAP-232 — retaining exactly what is held settles the deposit as retained and it leaves the release list", async () => {
    const ctx = new TestContext(db);
    const { depositId, token } = await setUpHeldDeposit(ctx, db);

    const res = await post(`/api/deposit/${depositId}/release`, token, {
      action: "retain",
      amountMinor: "20000",
      reason: "Damaged door — the repair cost the whole deposit",
      occurredOn: "2026-01-25",
    });
    expect(res.status).toBe(200);
    const body: ReleaseResponseBody = await res.json();
    expect(body).toMatchObject({ depositId, status: "retained", heldMinor: "0" });

    const listed: { depositId: string }[] = await (
      await get("/api/home/deposit-releases", token)
    ).json();
    expect(listed.map((r) => r.depositId)).not.toContain(depositId);

    await ctx.cleanup();
  });

  it("GAP-232 — voiding the refund that followed a partial retain returns the rest to hold_window, not retained", async () => {
    const ctx = new TestContext(db);
    const { businessId, depositId, token, userId } = await setUpHeldDeposit(ctx, db);

    const retainRes = await post(`/api/deposit/${depositId}/release`, token, {
      action: "retain",
      amountMinor: "5000",
      reason: "Scratched bumper",
      occurredOn: "2026-01-25",
    });
    expect(retainRes.status).toBe(200);
    await refundInFull(depositId, token, "2026-01-26");

    const [refund] = await db
      .select({ id: depositMovement.id })
      .from(depositMovement)
      .where(
        and(eq(depositMovement.depositId, depositId), eq(depositMovement.movementType, "refunded")),
      );
    expect(refund).toBeDefined();

    // GAP-231: called through the domain function, as the GAP-230 void test below does.
    const voided = await voidDepositMovement(db, {
      businessId,
      depositId,
      movementId: refund!.id,
      reason: "Refunded the wrong account, redoing it",
      userId,
    });
    expect(voided.deposit).toMatchObject({ status: "hold_window" });
    expect(voided.heldMinor).toBe(15_000n);

    await ctx.cleanup();
  });

  /**
   * `setUpHeldDeposit`'s own lease closure leaves the full period's rent
   * (3,100,000, `startLease`'s own default) outstanding — settled here first
   * so it is not what the deposit's own apply sweeps into, the same way the
   * pre-existing GAP-6 apply test in `lease-closure.test.ts` deliberately
   * leaves it unpaid to prove the opposite point; these tests are about
   * *this deposit's* own apply, not the lease's unrelated rent. Extracted
   * once a second test needed the identical scaffolding (SonarCloud's
   * new-code duplication gate caught the second copy).
   */
  async function setUpHeldDepositWithDue(
    ctx: TestContext,
    db: ReturnType<typeof writer>,
    dueAmountMinor: bigint,
  ) {
    const { depositId, customerId, businessId, periodId, token } = await setUpHeldDeposit(ctx, db);

    const rentPaymentRes = await post("/api/payment", token, {
      partyType: "customer",
      partyId: customerId,
      amountMinor: "3100000",
      occurredOn: "2026-01-22",
    });
    expect(rentPaymentRes.status).toBe(201);
    const rentPaymentBody: { id: string } = await rentPaymentRes.json();
    ctx.trackCreatedPayment(rentPaymentBody.id);

    const obligationId = await ctx.createObligation(businessId, periodId, {
      direction: "owed_to_us",
      partyType: "customer",
      customerId,
      kind: "post_closure_charge",
      amountMinor: dueAmountMinor,
      dueOn: "2026-01-23",
    });
    // A successful apply below leaves a `deposit_movement.obligation_id`
    // pointing at this obligation — cleared here (LIFO: tracked after
    // `createObligation`, so it runs before that row's own delete) rather
    // than left for the lease's own teardown, which only clears movements
    // for obligations it created itself, not one made directly by this test.
    ctx.track(async () => {
      await db
        .update(depositMovement)
        .set({ obligationId: null })
        .where(eq(depositMovement.obligationId, obligationId));
    });

    return { depositId, obligationId, token };
  }

  it("apply — sweeps the held balance against an outstanding due, oldest-due-first", async () => {
    const ctx = new TestContext(db);
    const { depositId, obligationId, token } = await setUpHeldDepositWithDue(ctx, db, 12_000n);

    const res = await post(`/api/deposit/${depositId}/release`, token, {
      action: "apply",
      occurredOn: "2026-01-25",
    });
    expect(res.status).toBe(200);
    const body: ReleaseResponseBody = await res.json();
    // 'applied' is deliberately not a terminal deposit status (the same
    // shape `settleLeaseDeposit`'s own "apply" already has) — the 8,000 left
    // over stays `hold_window`, available for a follow-up refund.
    expect(body).toMatchObject({ depositId, status: "hold_window", heldMinor: "8000" });

    const [ob] = await db.select().from(obligation).where(eq(obligation.id, obligationId));
    expect(ob).toMatchObject({ settledMinor: 12_000n, status: "paid" });

    await ctx.cleanup();
  });

  /**
   * code-review, 14 Sept 2026, then GAP-232: an apply that drains a
   * deposit to exactly zero now finishes it (`applied`), so a refund after
   * it is refused by status. The zero-balance guard inside the refund itself
   * is covered separately below, by a `hold_window` deposit with nothing in it.
   */
  it("refund — a deposit fully drained to zero by a prior apply is refused cleanly, not a 500", async () => {
    const ctx = new TestContext(db);
    // Exactly the full 20,000 held, so the apply sweep below drains the
    // deposit to precisely zero and finishes it.
    const { depositId, token } = await setUpHeldDepositWithDue(ctx, db, 20_000n);

    const applyRes = await post(`/api/deposit/${depositId}/release`, token, {
      action: "apply",
      occurredOn: "2026-01-25",
    });
    expect(applyRes.status).toBe(200);
    const applyBody: ReleaseResponseBody = await applyRes.json();
    // GAP-232 follow-up: the apply that empties the deposit finishes it — it
    // no longer sits on the release list at Rs 0 with nothing to release.
    expect(applyBody).toMatchObject({ depositId, status: "applied", heldMinor: "0" });
    const listed: { depositId: string }[] = await (
      await get("/api/home/deposit-releases", token)
    ).json();
    expect(listed.map((r) => r.depositId)).not.toContain(depositId);

    const res = await post(`/api/deposit/${depositId}/release`, token, {
      action: "refund",
      occurredOn: "2026-01-26",
    });
    expect(res.status).toBe(400);

    await ctx.cleanup();
  });

  /** The refund's own zero-balance guard (code-review, 14 Sept 2026): a `hold_window` deposit with nothing in it — here its only movement voided — is a clean 400, never a zero-amount insert. */
  it("400 — refunding a hold_window deposit with nothing left in it", async () => {
    const ctx = new TestContext(db);
    const { depositId, token } = await setUpHeldDeposit(ctx, db);
    await db
      .update(depositMovement)
      .set({ voidedAt: sql`now()`, voidedReason: "taken in error" })
      .where(eq(depositMovement.depositId, depositId));

    const res = await post(`/api/deposit/${depositId}/release`, token, {
      action: "refund",
      occurredOn: "2026-01-25",
    });
    expect(res.status).toBe(400);
    const body: { error: string } = await res.json();
    expect(body.error).toBe("Nothing is held on this deposit to refund");

    await ctx.cleanup();
  });

  it("early release — the release date has not come yet, and this still succeeds (the owner's own answer, 13 Sept 2026)", async () => {
    const ctx = new TestContext(db);
    // A 3,650-day hold window pushes `holdReleaseDate` far past this suite's
    // own real-world "today" — every date the requests themselves carry
    // stays a safely historical 2026-01-2x, only the *derived* release date
    // is in the future, which is the one thing this test needs.
    const { depositId, holdReleaseDate, token } = await setUpHeldDeposit(ctx, db, {
      depositHoldDays: 3650,
    });
    expect(holdReleaseDate > "2026-09-13").toBe(true);

    const homeRes = await get("/api/home/deposit-releases", token);
    const homeRows: { depositId: string }[] = await homeRes.json();
    expect(homeRows.map((r) => r.depositId)).not.toContain(depositId);

    // Second-round review (4c): the release screen's own read also lists a
    // deposit on hold whose date has not come, so early release is reachable
    // from the client — while the home alert above stays "due" only.
    const allRes = await get("/api/home/deposit-releases?include=upcoming", token);
    expect(allRes.status).toBe(200);
    const allRows: { depositId: string; holdReleaseDate: string }[] = await allRes.json();
    expect(allRows.find((r) => r.depositId === depositId)).toMatchObject({ holdReleaseDate });

    const res = await refundInFull(depositId, token);
    const body: ReleaseResponseBody = await res.json();
    expect(body).toMatchObject({ depositId, status: "released", heldMinor: "0" });

    await ctx.cleanup();
  });

  it("the deposit leaves the home release list once released", async () => {
    const ctx = new TestContext(db);
    const { depositId, token } = await setUpHeldDeposit(ctx, db);

    const before: { depositId: string }[] = await (
      await get("/api/home/deposit-releases", token)
    ).json();
    expect(before.map((r) => r.depositId)).toContain(depositId);

    await refundInFull(depositId, token);

    const after: { depositId: string }[] = await (
      await get("/api/home/deposit-releases", token)
    ).json();
    expect(after.map((r) => r.depositId)).not.toContain(depositId);

    await ctx.cleanup();
  });

  it("a retried release is refused, not repeated — a second call finds it no longer in hold_window", async () => {
    const ctx = new TestContext(db);
    const { depositId, token } = await setUpHeldDeposit(ctx, db);

    await refundInFull(depositId, token);

    const second = await post(`/api/deposit/${depositId}/release`, token, {
      action: "refund",
      occurredOn: "2026-01-26",
    });
    expect(second.status).toBe(400);

    // Not repeated: still exactly one 'refunded' movement, not two.
    const movements = await db
      .select()
      .from(depositMovement)
      .where(eq(depositMovement.depositId, depositId));
    expect(movements.filter((m) => m.movementType === "refunded")).toHaveLength(1);

    await ctx.cleanup();
  });

  it("400 — a held deposit (not yet hold_window) is refused", async () => {
    const ctx = new TestContext(db);
    const { token, started } = await setUpLeaseWithDeposit(ctx, db);
    // Never closed, never held — the deposit is still plain 'held'.

    const res = await post(`/api/deposit/${started.depositId!}/release`, token, {
      action: "refund",
      occurredOn: "2026-01-25",
    });
    expect(res.status).toBe(400);

    await ctx.cleanup();
  });

  /** GAP-235: a deposit id that exists nowhere must look exactly like another business's — 404 both — or the difference is an existence signal. */
  it("404 — a deposit id that does not exist, the same answer as another business's (GAP-235)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    for (const action of ["refund", "apply"] as const) {
      const res = await post(`/api/deposit/${crypto.randomUUID()}/release`, token, {
        action,
        occurredOn: "2026-01-25",
      });
      expect(res.status).toBe(404);
    }

    await ctx.cleanup();
  });

  it("404 — the deposit belongs to another business", async () => {
    const ctx = new TestContext(db);
    const other = new TestContext(db);
    const { depositId } = await setUpHeldDeposit(other, db);

    const businessId = await ctx.createBusiness();
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await post(`/api/deposit/${depositId}/release`, token, {
      action: "refund",
      occurredOn: "2026-01-25",
    });
    expect(res.status).toBe(404);

    await ctx.cleanup();
    await other.cleanup();
  });

  it("voiding a release movement returns the deposit to hold_window", async () => {
    const ctx = new TestContext(db);
    const { businessId, depositId, token, userId } = await setUpHeldDeposit(ctx, db);

    await refundInFull(depositId, token);

    const [movement] = await db
      .select({ id: depositMovement.id })
      .from(depositMovement)
      .where(
        and(eq(depositMovement.depositId, depositId), eq(depositMovement.movementType, "refunded")),
      );
    expect(movement).toBeDefined();

    // GAP-231: `POST /{id}/movement/{movementId}/void` (`voidDepositMovementHandler`)
    // 500s for any customer deposit — its own response-building assumes
    // every deposit is a driver's and throws when `partyDriverId` is null,
    // a pre-existing defect this release path exposes for the first time
    // (filed, not fixed here — out of GAP-230's own scope). The recompute
    // this test actually cares about lives in the domain function the
    // handler wraps, so it is called directly here instead.
    const voided = await voidDepositMovement(db, {
      businessId,
      depositId,
      movementId: movement!.id,
      reason: "Refunded the wrong account, redoing it",
      userId,
    });
    expect(voided.deposit).toMatchObject({ status: "hold_window" });
    expect(voided.heldMinor).toBe(20_000n);

    await ctx.cleanup();
  });

  it("403 — a linked driver cannot release a deposit (leaseAndTripLifecycle is STAFF-only)", async () => {
    const ctx = new TestContext(db);
    const { depositId, businessId } = await setUpHeldDeposit(ctx, db);
    const driverId = await ctx.createDriver(businessId);
    const linked = await mintLinkedDriver(db, ctx, driverId);
    const token = await signAccessToken(linked.asgardeoSub);

    const res = await post(`/api/deposit/${depositId}/release`, token, {
      action: "refund",
      occurredOn: "2026-01-25",
    });
    expect(res.status).toBe(403);

    await ctx.cleanup();
  });
});
