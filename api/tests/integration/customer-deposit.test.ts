import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { accountingPeriod, deposit, depositMovement } from "../../src/db/schema.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { get, post, request } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

interface DepositBody {
  id: string;
  partyType: "customer" | "driver";
  partyCustomerId: string | null;
  partyDriverId: string | null;
  status: string;
  heldMinor: string;
  movementId: string;
}

interface VoidBody {
  id: string;
  deposit: Omit<DepositBody, "movementId">;
}

interface CustomerDepositBody {
  id: string;
  leaseId: string | null;
  lease: {
    status: string;
    startDate: string;
    endDate: string | null;
    vehicleRegistration: string;
  } | null;
  status: string;
  heldMinor: string;
  holdReleaseDate: string | null;
  movements: {
    id: string;
    movementType: string;
    amountMinor: string;
    voidedAt: string | null;
    voidedReason: string | null;
  }[];
}

/**
 * GAP-231: a customer's deposit (the one taken at lease handover, DM §10.4's
 * `party_type = 'customer'`) through the generic movement endpoints, and the
 * customer detail screen's own read of its deposits. Before the fix both
 * `recordDepositMovementHandler` and `voidDepositMovementHandler` threw a bare
 * `Error` for any deposit with no `party_driver_id` — a 500 — so a mistaken
 * movement on a customer's deposit had no correction path at all.
 */
describe("a customer's deposit — record, void and read (GAP-231)", () => {
  const db = writer(TEST_DATABASE_URL);
  /** The closure-then-correct sequences below are a dozen requests each against the live branch. */
  const LONG = 90_000;
  afterAll(async () => {
    await db.$client.end();
  });

  async function startLease(token: string, vehicleId: string, customerId: string) {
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
    });
    expect(res.status).toBe(201);
    const body: { id: string; depositId: string | null } = await res.json();
    return { leaseId: body.id, depositId: body.depositId! };
  }

  /** A business, an open 2026 period, a customer, an owner token, and one lease with a 20,000 deposit — `held`, since the lease is never closed. */
  async function setUpCustomerDeposit(ctx: TestContext) {
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId, {
      periodStart: "2026-01-01",
      periodEnd: "2026-12-31",
    });
    const customerId = await ctx.createCustomer(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    let leases = 0;
    const addLease = async () => {
      leases += 1;
      const vehicleId = await ctx.createVehicle(businessId, {
        registration: `GAP231-${String(leases)}-${businessId.slice(-6)}`,
      });
      await ctx.setVehicleArrangement(vehicleId, "A");
      const lease = await startLease(token, vehicleId, customerId);
      ctx.trackCreatedLease(lease.leaseId);
      return lease;
    };
    const { leaseId, depositId } = await addLease();

    return { businessId, periodId, customerId, token, leaseId, depositId, addLease };
  }

  async function topUp(token: string, depositId: string, amountMinor = "5000") {
    return post(`/api/deposit/${depositId}/movement`, token, {
      movementType: "topped_up",
      amountMinor,
      occurredOn: "2026-01-20",
    });
  }

  async function voidMovement(token: string, depositId: string, movementId: string) {
    return post(`/api/deposit/${depositId}/movement/${movementId}/void`, token, {
      reason: "Entered against the wrong lease",
    });
  }

  /** POST, asserted to succeed — every setup step below. */
  async function ok(path: string, token: string, body: unknown = {}) {
    const res = await post(path, token, body);
    expect(res.status).toBe(200);
    return res;
  }

  /** Stop the clock (F-2.6 step 1) — the deposit can be settled only after. */
  async function closeLease(token: string, leaseId: string) {
    await ok(`/api/lease/${leaseId}/close`, token, {
      closingDate: "2026-01-21",
      finalPeriodMode: "full",
    });
  }

  async function settleDeposit(token: string, leaseId: string, action: string, on = "2026-01-21") {
    return ok(`/api/lease/${leaseId}/settle-deposit`, token, { action, occurredOn: on });
  }

  async function movementIdOf(depositId: string, movementType: string) {
    const rows = await db
      .select({ id: depositMovement.id, movementType: depositMovement.movementType })
      .from(depositMovement)
      .where(eq(depositMovement.depositId, depositId));
    const row = rows.find((r) => r.movementType === movementType);
    expect(row).toBeDefined();
    return row!.id;
  }

  /** Close → hold → refund, so the deposit is `released` by a movement a void can reopen. */
  async function closeHoldAndRefund(token: string, leaseId: string, depositId: string) {
    await closeLease(token, leaseId);
    await settleDeposit(token, leaseId, "hold");
    await ok(`/api/deposit/${depositId}/release`, token, {
      action: "refund",
      occurredOn: "2026-01-25",
    });
    return movementIdOf(depositId, "refunded");
  }

  /** Close → refund at closure (no hold) → close out: the lease `closed`, the deposit `released`. */
  async function closeRefundAndCloseOut(token: string, leaseId: string, depositId: string) {
    await closeLease(token, leaseId);
    await settleDeposit(token, leaseId, "refund");
    await ok(`/api/lease/${leaseId}/close-out`, token);
    return movementIdOf(depositId, "refunded");
  }

  async function depositsHeldInCashPosition(token: string) {
    const body: { depositsHeldMinor: string } = await (
      await get("/api/reports/cash-position", token)
    ).json();
    return body.depositsHeldMinor;
  }

  async function releaseListIds(token: string, query = "") {
    const rows: { depositId: string; heldMinor: string }[] = await (
      await get(`/api/home/deposit-releases${query}`, token)
    ).json();
    return rows;
  }

  type DepositSet = Awaited<ReturnType<typeof setUpCustomerDeposit>>;

  /** The closed lease's rent is open money, which archiving refuses — paid, so the customer can be archived. */
  async function payCustomerRent(ctx: TestContext, set: DepositSet) {
    const paid = await post("/api/payment", set.token, {
      partyType: "customer",
      partyId: set.customerId,
      amountMinor: "3100000",
      occurredOn: "2026-01-22",
    });
    expect(paid.status).toBe(201);
    const payment: { id: string } = await paid.json();
    ctx.trackCreatedPayment(payment.id);
    return `/api/customer/${set.customerId}`;
  }

  /** A driver's own deposit of 20,000 in the same business. */
  async function takeDriverDeposit(ctx: TestContext, set: DepositSet) {
    const driverId = await ctx.createDriver(set.businessId);
    const taken = await post("/api/deposit", set.token, {
      driverId,
      amountMinor: "20000",
      occurredOn: "2026-01-20",
    });
    expect(taken.status).toBe(201);
    const takenBody: { id: string } = await taken.json();
    ctx.trackCreatedDeposit(takenBody.id);
    return { depositId: takenBody.id, partyPath: `/api/driver/${driverId}` };
  }

  /** Every movement type recorded against the deposit, voided or not — a refused top-up writes none. */
  async function movementTypesOf(depositId: string) {
    const rows = await db
      .select({ movementType: depositMovement.movementType })
      .from(depositMovement)
      .where(eq(depositMovement.depositId, depositId));
    return rows.map((r) => r.movementType);
  }

  async function expectPartyArchived(res: Response, action: RegExp) {
    expect(res.status).toBe(409);
    const body: { code: string; error: string } = await res.json();
    expect(body.code).toBe("PARTY_ARCHIVED");
    expect(body.error).toMatch(/unarchive them first/);
    expect(body.error).toMatch(action);
  }

  it("record — a movement on a customer's held deposit is a 200 naming the customer, not a 500", async () => {
    const ctx = new TestContext(db);
    const { customerId, token, depositId } = await setUpCustomerDeposit(ctx);

    const res = await topUp(token, depositId);
    expect(res.status).toBe(200);
    const body: DepositBody = await res.json();
    expect(body).toMatchObject({
      id: depositId,
      partyType: "customer",
      partyCustomerId: customerId,
      partyDriverId: null,
      status: "held",
      heldMinor: "25000",
    });

    await ctx.cleanup();
  });

  it("void — voiding a movement on a customer's deposit is a 200 with the balance recomputed, not a 500", async () => {
    const ctx = new TestContext(db);
    const { customerId, token, depositId } = await setUpCustomerDeposit(ctx);
    const topUpBody: DepositBody = await (await topUp(token, depositId)).json();

    const res = await voidMovement(token, depositId, topUpBody.movementId);
    expect(res.status).toBe(200);
    const body: VoidBody = await res.json();
    expect(body.id).toBe(topUpBody.movementId);
    expect(body.deposit).toMatchObject({
      id: depositId,
      partyType: "customer",
      partyCustomerId: customerId,
      partyDriverId: null,
      status: "held",
      heldMinor: "20000",
    });

    await ctx.cleanup();
  });

  it("void — the refund that finished a customer's deposit reopens it to hold_window, through the endpoint", async () => {
    const ctx = new TestContext(db);
    const { token, leaseId, depositId } = await setUpCustomerDeposit(ctx);
    const refundId = await closeHoldAndRefund(token, leaseId, depositId);

    const res = await voidMovement(token, depositId, refundId);
    expect(res.status).toBe(200);
    const body: VoidBody = await res.json();
    expect(body.deposit).toMatchObject({ status: "hold_window", heldMinor: "20000" });

    await ctx.cleanup();
  });

  /**
   * DM §10.4 / migration 0038: the one-held-per-party index is the driver's
   * only (`WHERE party_type = 'driver'`). A customer may hold a deposit on
   * each of two leases, so reopening one to `held` beside another `held` one
   * is not a collision — the void must not invent the driver's refusal for
   * a customer. The first deposit is emptied by a `reduced` on its own (no
   * hold, so no release date), which is the one way its void lands on `held`
   * rather than `hold_window` and so reaches the driver's collision check.
   */
  it("void — reopening a customer's emptied deposit to held beside another held one is allowed (no one-held rule for customers)", async () => {
    const ctx = new TestContext(db);
    const { token, depositId, addLease } = await setUpCustomerDeposit(ctx);
    const emptied = await post(`/api/deposit/${depositId}/movement`, token, {
      movementType: "reduced",
      amountMinor: "20000",
      occurredOn: "2026-01-20",
    });
    expect(emptied.status).toBe(200);
    const emptiedBody: DepositBody = await emptied.json();
    expect(emptiedBody).toMatchObject({ status: "released", heldMinor: "0" });
    await addLease(); // a second lease, its own deposit `held`

    const res = await voidMovement(token, depositId, emptiedBody.movementId);
    expect(res.status).toBe(200);
    const body: VoidBody = await res.json();
    expect(body.deposit).toMatchObject({ status: "held", heldMinor: "20000" });

    await ctx.cleanup();
  });

  it("409 VOID_BLOCKED — voiding a customer deposit's taken after money was drawn out of it (GAP-234 parity)", async () => {
    const ctx = new TestContext(db);
    const { token, depositId } = await setUpCustomerDeposit(ctx);
    const reduced = await post(`/api/deposit/${depositId}/movement`, token, {
      movementType: "reduced",
      amountMinor: "5000",
      occurredOn: "2026-01-20",
    });
    expect(reduced.status).toBe(200);
    const reducedBody: DepositBody = await reduced.json();
    const [taken] = await db
      .select({ id: depositMovement.id })
      .from(depositMovement)
      .where(eq(depositMovement.depositId, depositId))
      .orderBy(depositMovement.id)
      .limit(1);

    const res = await voidMovement(token, depositId, taken!.id);
    expect(res.status).toBe(409);
    const body: { code: string; details: { blocking: { id: string }[] } } = await res.json();
    expect(body.code).toBe("VOID_BLOCKED");
    expect(body.details.blocking.map((b) => b.id)).toEqual([reducedBody.movementId]);

    await ctx.cleanup();
  });

  it("409 PERIOD_CLOSED — voiding a customer deposit's movement after its period closed", async () => {
    const ctx = new TestContext(db);
    const { token, depositId, periodId } = await setUpCustomerDeposit(ctx);
    const topUpBody: DepositBody = await (await topUp(token, depositId)).json();
    await ctx.closePeriod(periodId);

    const res = await voidMovement(token, depositId, topUpBody.movementId);
    expect(res.status).toBe(409);
    const body: { code: string } = await res.json();
    expect(body.code).toBe("PERIOD_CLOSED");

    await db
      .update(accountingPeriod)
      .set({ status: "open" })
      .where(eq(accountingPeriod.id, periodId));
    await ctx.cleanup();
  });

  it(
    "read — GET /api/customer/{id}/deposit lists every deposit with its movements, open ones first, voided movements kept",
    async () => {
      const ctx = new TestContext(db);
      const { customerId, token, leaseId, depositId, addLease } = await setUpCustomerDeposit(ctx);
      await closeHoldAndRefund(token, leaseId, depositId); // first deposit `released`
      const second = await addLease();
      const topUpBody: DepositBody = await (await topUp(token, second.depositId)).json();
      expect((await voidMovement(token, second.depositId, topUpBody.movementId)).status).toBe(200);

      const res = await get(`/api/customer/${customerId}/deposit`, token);
      expect(res.status).toBe(200);
      const body: CustomerDepositBody[] = await res.json();
      expect(body.map((d) => d.id)).toEqual([second.depositId, depositId]);
      expect(body[0]).toMatchObject({
        leaseId: second.leaseId,
        status: "held",
        heldMinor: "20000",
        holdReleaseDate: null,
      });
      expect(body[0]!.movements).toHaveLength(2);
      expect(body[0]!.movements.find((m) => m.id === topUpBody.movementId)).toMatchObject({
        movementType: "topped_up",
        amountMinor: "5000",
        voidedReason: "Entered against the wrong lease",
      });
      expect(body[1]).toMatchObject({ leaseId, status: "released", heldMinor: "0" });
      expect(body[1]!.holdReleaseDate).not.toBeNull();
      expect(body[1]!.movements.map((m) => m.movementType).sort()).toEqual(["refunded", "taken"]);

      await ctx.cleanup();
    },
    LONG,
  );

  it("read — a customer with no deposit is an empty list, never an error", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const customerId = await ctx.createCustomer(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await get(`/api/customer/${customerId}/deposit`, token);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);

    await ctx.cleanup();
  });

  it("401 — missing Authorization header, and a token the verifier rejects, on all three routes", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    const paths: [string, RequestInit][] = [
      [`/api/customer/${id}/deposit`, {}],
      [`/api/deposit/${id}/movement`, { method: "POST" }],
      [`/api/deposit/${id}/movement/${id}/void`, { method: "POST" }],
    ];
    for (const [path, init] of paths) {
      expect((await request(path, init)).status).toBe(401);
      const bad = await request(path, {
        ...init,
        headers: { Authorization: "Bearer not-a-real-jwt" },
      });
      expect(bad.status).toBe(401);
    }
  });

  it(
    "404 — another business's customer deposit: read, record and void all look like absence",
    async () => {
      const ctx = new TestContext(db);
      const other = new TestContext(db);
      const theirs = await setUpCustomerDeposit(other);
      const theirTopUp: DepositBody = await (await topUp(theirs.token, theirs.depositId)).json();

      const businessId = await ctx.createBusiness();
      await ctx.createOpenPeriod(businessId, {
        periodStart: "2026-01-01",
        periodEnd: "2026-12-31",
      });
      const owner = await mintUser(db, ctx, businessId, "owner");
      const token = await signAccessToken(owner.asgardeoSub);

      expect((await get(`/api/customer/${theirs.customerId}/deposit`, token)).status).toBe(404);
      expect((await topUp(token, theirs.depositId)).status).toBe(404);
      expect((await voidMovement(token, theirs.depositId, theirTopUp.movementId)).status).toBe(404);

      // Nothing moved on their side.
      const theirList: CustomerDepositBody[] = await (
        await get(`/api/customer/${theirs.customerId}/deposit`, theirs.token)
      ).json();
      expect(theirList[0]).toMatchObject({ heldMinor: "25000" });

      await ctx.cleanup();
      await other.cleanup();
    },
    LONG,
  );

  /**
   * W-49/INV-25, the linked-driver class: a driver's token must not reach a
   * customer's deposit by any route — not the customer read, not either
   * write, and not through his own view, which is keyed on his own driver id
   * and so can never return a deposit whose party is a customer.
   */
  it("linked driver — cannot read, record against or void a customer's deposit, and his own view never shows it", async () => {
    const ctx = new TestContext(db);
    const { businessId, customerId, token, depositId } = await setUpCustomerDeposit(ctx);
    const staffTopUp: DepositBody = await (await topUp(token, depositId)).json();
    const driverId = await ctx.createDriver(businessId);
    const linked = await mintLinkedDriver(db, ctx, driverId);
    const driverToken = await signAccessToken(linked.asgardeoSub);

    expect((await get(`/api/customer/${customerId}/deposit`, driverToken)).status).toBe(403);
    expect((await topUp(driverToken, depositId)).status).toBe(403);
    expect((await voidMovement(driverToken, depositId, staffTopUp.movementId)).status).toBe(403);

    const view = await get("/api/driver-view?from=2026-01-01&to=2026-01-31", driverToken);
    expect(view.status).toBe(200);
    const viewBody: { deposit: unknown } = await view.json();
    expect(viewBody.deposit).toBeNull();

    // And nothing he tried moved the customer's money.
    const list: CustomerDepositBody[] = await (
      await get(`/api/customer/${customerId}/deposit`, token)
    ).json();
    expect(list[0]).toMatchObject({ heldMinor: "25000" });
    expect(list[0]!.movements.every((m) => m.voidedAt === null)).toBe(true);

    await ctx.cleanup();
  });

  /**
   * Review of GAP-231 (B1): a closure refund voided after the lease was
   * closed out leaves the deposit `held` on a `closed` lease. The read says
   * which lease, and closure's own settle — which accepts any lease past step
   * 1, `settleLeaseDeposit` — pays it back again, so the void can be redone.
   */
  it(
    "B1 — a closure refund voided after close-out can be settled again, and the cash position follows",
    async () => {
      const ctx = new TestContext(db);
      const { customerId, token, leaseId, depositId } = await setUpCustomerDeposit(ctx);
      const refundId = await closeRefundAndCloseOut(token, leaseId, depositId);
      expect(await depositsHeldInCashPosition(token)).toBe("0");

      const voided: VoidBody = await (await voidMovement(token, depositId, refundId)).json();
      expect(voided.deposit).toMatchObject({ status: "held", heldMinor: "20000" });
      expect(await depositsHeldInCashPosition(token)).toBe("20000");

      const [listed]: CustomerDepositBody[] = await (
        await get(`/api/customer/${customerId}/deposit`, token)
      ).json();
      expect(listed).toMatchObject({
        id: depositId,
        status: "held",
        lease: {
          status: "closed",
          startDate: "2026-01-12",
          endDate: "2026-01-21",
          vehicleRegistration: expect.stringMatching(/^GAP231-1-/) as unknown,
        },
      });

      const again: { status: string; heldMinor: string } = await (
        await settleDeposit(token, leaseId, "refund", "2026-01-26")
      ).json();
      expect(again).toMatchObject({ status: "released", heldMinor: "0" });
      expect(await depositsHeldInCashPosition(token)).toBe("0");

      await ctx.cleanup();
    },
    LONG,
  );

  /**
   * Review of GAP-231 (B1b): the handover amount entered wrongly after the
   * hold began — its `taken` voided — leaves a `hold_window` deposit at Rs 0.
   * It is off both release lists (nothing to release, every action refused),
   * the right amount is recorded again as a top-up, which keeps it on hold,
   * and it is back on the list to release.
   */
  it(
    "B1b — voiding the taken on a deposit on hold: off the release list at Rs 0, the amount recorded again, then released",
    async () => {
      const ctx = new TestContext(db);
      const { token, leaseId, depositId } = await setUpCustomerDeposit(ctx);
      await closeLease(token, leaseId);
      await settleDeposit(token, leaseId, "hold");

      const voided: VoidBody = await (
        await voidMovement(token, depositId, await movementIdOf(depositId, "taken"))
      ).json();
      expect(voided.deposit).toMatchObject({ status: "hold_window", heldMinor: "0" });
      for (const query of ["", "?include=upcoming"]) {
        expect((await releaseListIds(token, query)).map((r) => r.depositId)).not.toContain(
          depositId,
        );
      }

      const reEntered = await topUp(token, depositId, "25000");
      expect(reEntered.status).toBe(200);
      const body: DepositBody = await reEntered.json();
      expect(body).toMatchObject({ status: "hold_window", heldMinor: "25000" });
      expect((await releaseListIds(token)).find((r) => r.depositId === depositId)).toMatchObject({
        heldMinor: "25000",
      });

      const released: { status: string } = await (
        await ok(`/api/deposit/${depositId}/release`, token, {
          action: "refund",
          occurredOn: "2026-01-26",
        })
      ).json();
      expect(released.status).toBe("released");

      await ctx.cleanup();
    },
    LONG,
  );

  /**
   * Review of GAP-231 (F1)/INV-35: an archived party must not end up holding
   * money. The archive guard is `BEFORE INSERT` only, so voiding the refund
   * that finished an archived party's deposit reopened it. Both party types.
   */
  it.each(["customer", "driver"] as const)(
    "409 PARTY_ARCHIVED — voiding the refund that finished an archived %s's deposit is refused",
    async (partyType) => {
      const ctx = new TestContext(db);
      const set = await setUpCustomerDeposit(ctx);
      let partyPath: string;
      let depositId: string;
      let refundId: string;
      if (partyType === "customer") {
        refundId = await closeRefundAndCloseOut(set.token, set.leaseId, set.depositId);
        depositId = set.depositId;
        partyPath = await payCustomerRent(ctx, set);
      } else {
        ({ depositId, partyPath } = await takeDriverDeposit(ctx, set));
        const refunded: DepositBody = await (
          await ok(`/api/deposit/${depositId}/movement`, set.token, {
            movementType: "refunded",
            amountMinor: "20000",
            occurredOn: "2026-01-21",
          })
        ).json();
        expect(refunded.status).toBe("released");
        refundId = refunded.movementId;
      }
      await ok(`${partyPath}/archive`, set.token, { reason: "Left the business" });

      await expectPartyArchived(
        await voidMovement(set.token, depositId, refundId),
        /voiding this would put money back/,
      );
      const [row] = await db
        .select({ status: deposit.status })
        .from(deposit)
        .where(eq(deposit.id, depositId));
      expect(row).toEqual({ status: "released" });

      await ok(`${partyPath}/unarchive`, set.token);
      await ctx.cleanup();
    },
    LONG,
  );
  /**
   * Second review of GAP-231: the void was guarded, the top-up was not. A
   * deposit left open at Rs 0 does not block archiving (INV-35 counts held
   * money), so an archived party's Rs 0 deposit could be topped up and he
   * held money again. Both party types: a customer's on hold, a driver's held.
   */
  it.each(["customer", "driver"] as const)(
    "409 PARTY_ARCHIVED — topping up an archived %s's deposit at Rs 0 is refused",
    async (partyType) => {
      const ctx = new TestContext(db);
      const set = await setUpCustomerDeposit(ctx);
      let partyPath: string;
      let depositId: string;
      if (partyType === "customer") {
        await closeLease(set.token, set.leaseId);
        await settleDeposit(set.token, set.leaseId, "hold");
        depositId = set.depositId;
        partyPath = await payCustomerRent(ctx, set);
      } else {
        ({ depositId, partyPath } = await takeDriverDeposit(ctx, set));
      }
      const emptied: VoidBody = await (
        await voidMovement(set.token, depositId, await movementIdOf(depositId, "taken"))
      ).json();
      expect(emptied.deposit.heldMinor).toBe("0");
      await ok(`${partyPath}/archive`, set.token, { reason: "Left the business" });

      await expectPartyArchived(await topUp(set.token, depositId, "20000"), /nothing can be added/);
      expect(await movementTypesOf(depositId)).not.toContain("topped_up");

      await ok(`${partyPath}/unarchive`, set.token);
      await ctx.cleanup();
    },
    LONG,
  );
});
