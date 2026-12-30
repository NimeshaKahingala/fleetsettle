import { asBusinessDate, type Minor } from "@fleetsettle/shared";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer, type Tx } from "../../src/db/client.js";
import {
  deposit,
  depositMovement,
  obligation,
  offsetAllocation,
  offsetRecord,
} from "../../src/db/schema.js";
import { createOffset } from "../../src/domain/offset.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { request } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

const bearer = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

function post(path: string, token: string, body: unknown) {
  return request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...bearer(token).headers },
    body: JSON.stringify(body),
  });
}

function get(path: string, token: string) {
  return request(path, bearer(token));
}

/**
 * A business with an open accounting period, one driver, and an owner's
 * token — the fixture every advance/deposit/offset test here opens with.
 * Extracted 31 Aug 2026: the block appeared nine times, so SonarCloud flags
 * the tenth copy a new test adds.
 */
async function setupDriverFixture(ctx: TestContext, db: ReturnType<typeof writer>) {
  const businessId = await ctx.createBusiness();
  const periodId = await ctx.createOpenPeriod(businessId);
  const driverId = await ctx.createDriver(businessId);
  const owner = await mintUser(db, ctx, businessId, "owner");
  const token = await signAccessToken(owner.asgardeoSub);
  return { businessId, periodId, driverId, owner, token };
}

/**
 * `POST /api/deposit` for this driver, tracked for cleanup — the opening of
 * nearly every deposit test here. Extracted 23 Dec 2026 for the same reason
 * `setupDriverFixture` was: SonarCloud's new-code duplication gate.
 */
async function takeDeposit(
  ctx: TestContext,
  token: string,
  driverId: string,
  amountMinor: string,
  occurredOn = "2026-07-01",
): Promise<{ id: string }> {
  const res = await post("/api/deposit", token, { driverId, amountMinor, occurredOn });
  expect(res.status).toBe(201);
  const taken: { id: string } = await res.json();
  ctx.trackCreatedDeposit(taken.id);
  return taken;
}

describe("driver advances (P4, F-6.3/UC-53)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  it("happy path — issue, part-settle, then settle in full: the advance closes at zero", async () => {
    const ctx = new TestContext(db);
    const { driverId, token } = await setupDriverFixture(ctx, db);

    const issueRes = await post("/api/advance", token, {
      driverId,
      amountMinor: "500000",
      issuedOn: "2026-07-15",
    });
    expect(issueRes.status).toBe(201);
    const issued: { id: string; status: string } = await issueRes.json();
    expect(issued.status).toBe("open");
    ctx.trackCreatedAdvance(issued.id);

    const partRes = await post(`/api/advance/${issued.id}/settle`, token, {
      kind: "spent",
      amountMinor: "300000",
      occurredOn: "2026-07-16",
    });
    expect(partRes.status).toBe(200);
    expect(await partRes.json()).toMatchObject({ status: "part_settled", settledMinor: "300000" });

    const fullRes = await post(`/api/advance/${issued.id}/settle`, token, {
      kind: "returned",
      amountMinor: "200000",
      occurredOn: "2026-07-16",
    });
    expect(fullRes.status).toBe(200);
    expect(await fullRes.json()).toMatchObject({ status: "settled", settledMinor: "500000" });

    await ctx.cleanup();
  });

  it("400 — settling more than the advance's original amount", async () => {
    const ctx = new TestContext(db);
    const { driverId, token } = await setupDriverFixture(ctx, db);

    const issueRes = await post("/api/advance", token, {
      driverId,
      amountMinor: "100000",
      issuedOn: "2026-07-15",
    });
    const issued: { id: string } = await issueRes.json();
    ctx.trackCreatedAdvance(issued.id);

    const res = await post(`/api/advance/${issued.id}/settle`, token, {
      kind: "returned",
      amountMinor: "200000",
      occurredOn: "2026-07-16",
    });
    expect(res.status).toBe(400);

    await ctx.cleanup();
  });

  it("404 — the advance belongs to another business", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    await ctx.createOpenPeriod(otherBusinessId);
    const otherDriverId = await ctx.createDriver(otherBusinessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);
    const otherOwner = await mintUser(db, ctx, otherBusinessId, "owner");
    const otherToken = await signAccessToken(otherOwner.asgardeoSub);

    const issueRes = await post("/api/advance", otherToken, {
      driverId: otherDriverId,
      amountMinor: "100000",
      issuedOn: "2026-07-15",
    });
    const issued: { id: string } = await issueRes.json();
    ctx.trackCreatedAdvance(issued.id);

    const res = await post(`/api/advance/${issued.id}/settle`, token, {
      kind: "returned",
      amountMinor: "1000",
      occurredOn: "2026-07-16",
    });
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  it("401 — missing Authorization header", async () => {
    const res = await post("/api/advance", "", {});
    expect(res.status).toBe(401);
  });
});

describe("GET /api/advance/{id}/settlement (GAP-147)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  it("happy path — every settlement against this advance, newest first", async () => {
    const ctx = new TestContext(db);
    const { driverId, token } = await setupDriverFixture(ctx, db);

    const issueRes = await post("/api/advance", token, {
      driverId,
      amountMinor: "500000",
      issuedOn: "2026-07-15",
    });
    const issued: { id: string } = await issueRes.json();
    ctx.trackCreatedAdvance(issued.id);

    const firstRes = await post(`/api/advance/${issued.id}/settle`, token, {
      kind: "spent",
      amountMinor: "300000",
      occurredOn: "2026-07-16",
    });
    expect(firstRes.status).toBe(200);
    const secondRes = await post(`/api/advance/${issued.id}/settle`, token, {
      kind: "returned",
      amountMinor: "200000",
      occurredOn: "2026-07-20",
    });
    expect(secondRes.status).toBe(200);

    const res = await get(`/api/advance/${issued.id}/settlement`, token);
    expect(res.status).toBe(200);
    const body: Array<{
      id: string;
      advanceId: string;
      kind: string;
      amountMinor: string;
      occurredOn: string;
      voidedAt: string | null;
      voidedReason: string | null;
    }> = await res.json();
    expect(body).toHaveLength(2);
    // Newest first — the 20th before the 16th.
    expect(body[0]).toMatchObject({
      advanceId: issued.id,
      kind: "returned",
      amountMinor: "200000",
      occurredOn: "2026-07-20",
      voidedAt: null,
    });
    expect(body[1]).toMatchObject({
      kind: "spent",
      amountMinor: "300000",
      occurredOn: "2026-07-16",
    });

    await ctx.cleanup();
  });

  it("a voided settlement stays in the list, struck through with its reason (W-50)", async () => {
    const ctx = new TestContext(db);
    const { driverId, token } = await setupDriverFixture(ctx, db);

    const issueRes = await post("/api/advance", token, {
      driverId,
      amountMinor: "500000",
      issuedOn: "2026-07-15",
    });
    const issued: { id: string } = await issueRes.json();
    ctx.trackCreatedAdvance(issued.id);

    const settleRes = await post(`/api/advance/${issued.id}/settle`, token, {
      kind: "spent",
      amountMinor: "300000",
      occurredOn: "2026-07-16",
    });
    const settled: { settlementId: string } = await settleRes.json();

    const voidRes = await post(
      `/api/advance/${issued.id}/settlement/${settled.settlementId}/void`,
      token,
      { reason: "Entered against the wrong advance" },
    );
    expect(voidRes.status).toBe(200);

    const res = await get(`/api/advance/${issued.id}/settlement`, token);
    const body: Array<{ voidedAt: string | null; voidedReason: string | null }> = await res.json();
    expect(body).toHaveLength(1);
    expect(body[0]?.voidedAt).not.toBeNull();
    expect(body[0]?.voidedReason).toBe("Entered against the wrong advance");

    await ctx.cleanup();
  });

  it("404 — an advance belonging to another business", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    await ctx.createOpenPeriod(otherBusinessId);
    const otherDriverId = await ctx.createDriver(otherBusinessId);
    const otherOwner = await mintUser(db, ctx, otherBusinessId, "owner");
    const otherToken = await signAccessToken(otherOwner.asgardeoSub);
    const issueRes = await post("/api/advance", otherToken, {
      driverId: otherDriverId,
      amountMinor: "100000",
      issuedOn: "2026-07-15",
    });
    const issued: { id: string } = await issueRes.json();
    ctx.trackCreatedAdvance(issued.id);

    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await get(`/api/advance/${issued.id}/settlement`, token);
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  it("401 — missing Authorization header", async () => {
    const res = await get("/api/advance/11111111-1111-4111-8111-111111111111/settlement", "");
    expect(res.status).toBe(401);
  });

  it("403 — a linked driver cannot view advance settlements (W-49)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const driverId = await ctx.createDriver(businessId);
    const linked = await mintLinkedDriver(db, ctx, driverId);
    const token = await signAccessToken(linked.asgardeoSub);

    const res = await get("/api/advance/11111111-1111-4111-8111-111111111111/settlement", token);
    expect(res.status).toBe(403);

    await ctx.cleanup();
  });
});

describe("driver deposits (P4, F-6.7/UC-58/W-8)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  it("happy path — take, top up, then refund in full: the balance is the SUM of movements", async () => {
    const ctx = new TestContext(db);
    const { driverId, token } = await setupDriverFixture(ctx, db);

    const takeRes = await post("/api/deposit", token, {
      driverId,
      amountMinor: "1000000",
      occurredOn: "2026-07-01",
    });
    expect(takeRes.status).toBe(201);
    const taken: { id: string; heldMinor: string } = await takeRes.json();
    expect(taken.heldMinor).toBe("1000000");
    ctx.trackCreatedDeposit(taken.id);

    const topUpRes = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "topped_up",
      amountMinor: "200000",
      occurredOn: "2026-07-10",
    });
    expect(topUpRes.status).toBe(200);
    expect(await topUpRes.json()).toMatchObject({ heldMinor: "1200000", status: "held" });

    const refundRes = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "refunded",
      amountMinor: "1200000",
      occurredOn: "2026-07-20",
    });
    expect(refundRes.status).toBe(200);
    expect(await refundRes.json()).toMatchObject({ heldMinor: "0", status: "released" });

    await ctx.cleanup();
  });

  it("M-10 — a second 'taken' deposit while one is already held is refused, directing the manager to the top-up movement", async () => {
    const ctx = new TestContext(db);
    const { driverId, token } = await setupDriverFixture(ctx, db);

    const first = await post("/api/deposit", token, {
      driverId,
      amountMinor: "2000000",
      occurredOn: "2026-07-01",
    });
    expect(first.status).toBe(201);
    const firstBody: { id: string } = await first.json();
    ctx.trackCreatedDeposit(firstBody.id);

    // Both taps are plausible for the same real intent — "he handed me
    // another 1,000,000" — but the *take* endpoint mints a whole new
    // deposit rather than adding to the one already held.
    const second = await post("/api/deposit", token, {
      driverId,
      amountMinor: "1000000",
      occurredOn: "2026-07-05",
    });
    expect(second.status).toBe(409);
    const secondBody: { code: string; error: string } = await second.json();
    expect(secondBody.code).toBe("DRIVER_ALREADY_HOLDING_DEPOSIT");
    expect(secondBody.error).toMatch(/top-up/i);

    // The one deposit that does exist is unaffected by the refused attempt.
    const heldRows = await db
      .select({ status: deposit.status })
      .from(deposit)
      .where(eq(deposit.partyDriverId, driverId));
    expect(heldRows).toHaveLength(1);
    expect(heldRows[0]).toMatchObject({ status: "held" });

    await ctx.cleanup();
  });

  it("400 — a movement that would draw the deposit below zero", async () => {
    const ctx = new TestContext(db);
    const { driverId, token } = await setupDriverFixture(ctx, db);

    const taken = await takeDeposit(ctx, token, driverId, "50000");

    const res = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "reduced",
      amountMinor: "60000",
      occurredOn: "2026-07-10",
    });
    expect(res.status).toBe(400);

    await ctx.cleanup();
  });

  it("400 — a movement against a deposit that is no longer held", async () => {
    const ctx = new TestContext(db);
    const { driverId, token } = await setupDriverFixture(ctx, db);

    const taken = await takeDeposit(ctx, token, driverId, "50000");

    const retainRes = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "retained",
      amountMinor: "50000",
      occurredOn: "2026-07-10",
    });
    expect(retainRes.status).toBe(200);
    expect(await retainRes.json()).toMatchObject({ status: "retained" });

    const res = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "topped_up",
      amountMinor: "1000",
      occurredOn: "2026-07-11",
    });
    expect(res.status).toBe(400);

    await ctx.cleanup();
  });

  /**
   * GAP-232: keeping or paying back *part* of a deposit is not the end of it.
   * The rest is still his money in your hands — it must stay `held`, stay on
   * his own view and in the cash position, and stay movable.
   */
  it("GAP-232 — a partial retain or partial refund leaves the rest held, visible and movable", async () => {
    const ctx = new TestContext(db);
    const { driverId, token } = await setupDriverFixture(ctx, db);

    const taken = await takeDeposit(ctx, token, driverId, "50000");

    const retainRes = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "retained",
      amountMinor: "10000",
      reason: "Cracked mirror",
      occurredOn: "2026-07-10",
    });
    expect(retainRes.status).toBe(200);
    expect(await retainRes.json()).toMatchObject({ status: "held", heldMinor: "40000" });

    const refundRes = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "refunded",
      amountMinor: "15000",
      occurredOn: "2026-07-11",
    });
    expect(refundRes.status).toBe(200);
    expect(await refundRes.json()).toMatchObject({ status: "held", heldMinor: "25000" });

    const viewRes = await get(`/api/driver/${driverId}/view?from=2026-07-01&to=2026-07-31`, token);
    expect(viewRes.status).toBe(200);
    const view: { deposit: { id: string; heldMinor: string } | null } = await viewRes.json();
    expect(view.deposit).toMatchObject({ id: taken.id, heldMinor: "25000" });

    const cashRes = await get("/api/reports/cash-position", token);
    expect(cashRes.status).toBe(200);
    expect(await cashRes.json()).toMatchObject({ depositsHeldMinor: "25000" });

    // Retaining exactly what is left settles it.
    const finalRes = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "retained",
      amountMinor: "25000",
      reason: "Unreturned uniform",
      occurredOn: "2026-07-12",
    });
    expect(finalRes.status).toBe(200);
    expect(await finalRes.json()).toMatchObject({ status: "retained", heldMinor: "0" });

    await ctx.cleanup();
  });

  /**
   * GAP-232 follow-up: whichever draw empties a deposit finishes it — the
   * order of a retain and an apply must not decide whether a Rs 0 deposit
   * stays `held` forever (and, through `deposit_one_held_per_driver`, blocks
   * every new deposit for the driver).
   */
  it("GAP-232 — retain part then apply the rest: the emptying apply finishes it, and a new deposit can be taken", async () => {
    const ctx = new TestContext(db);
    const { businessId, periodId, driverId, token } = await setupDriverFixture(ctx, db);
    const obligationId = await ctx.createObligation(businessId, periodId, {
      direction: "owed_to_us",
      driverId,
      amountMinor: 40_000n,
      dueOn: "2026-07-05",
    });

    const taken = await takeDeposit(ctx, token, driverId, "50000");

    const retainRes = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "retained",
      amountMinor: "10000",
      reason: "Cracked mirror",
      occurredOn: "2026-07-10",
    });
    expect(await retainRes.json()).toMatchObject({ status: "held", heldMinor: "40000" });

    const applyRes = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "applied",
      amountMinor: "40000",
      occurredOn: "2026-07-11",
      obligationId,
    });
    expect(applyRes.status).toBe(200);
    expect(await applyRes.json()).toMatchObject({ status: "applied", heldMinor: "0" });

    const viewRes = await get(`/api/driver/${driverId}/view?from=2026-07-01&to=2026-07-31`, token);
    // Second-round review (1): a finished deposit stays visible, labelled,
    // with its history — never shown as money held, never simply gone.
    const view: {
      deposit: { id: string; status: string; heldMinor: string; movements: unknown[] } | null;
    } = await viewRes.json();
    expect(view.deposit).toMatchObject({ id: taken.id, status: "applied", heldMinor: "0" });
    expect(view.deposit?.movements).toHaveLength(3);

    const secondRes = await post("/api/deposit", token, {
      driverId,
      amountMinor: "20000",
      occurredOn: "2026-07-12",
    });
    expect(secondRes.status).toBe(201);
    const second: { id: string } = await secondRes.json();
    ctx.trackCreatedDeposit(second.id);

    // Once he holds a new deposit, that is the one his view shows.
    const after: { deposit: { id: string; status: string } | null } = await (
      await get(`/api/driver/${driverId}/view?from=2026-07-01&to=2026-07-31`, token)
    ).json();
    expect(after.deposit).toMatchObject({ id: second.id, status: "held" });

    // Second-round review (2): voiding the apply would reopen the first
    // deposit as `held` beside the newer one — refused in words he can act
    // on, naming the deposit he holds, never a raw 500.
    const firstMovements: { movements: { id: string; movementType: string }[] } = {
      movements: await db
        .select({ id: depositMovement.id, movementType: depositMovement.movementType })
        .from(depositMovement)
        .where(eq(depositMovement.depositId, taken.id)),
    };
    const applyMovement = firstMovements.movements.find((m) => m.movementType === "applied");
    const voidRes = await post(
      `/api/deposit/${taken.id}/movement/${applyMovement!.id}/void`,
      token,
      { reason: "applied to the wrong arrears" },
    );
    expect(voidRes.status).toBe(409);
    const voidBody: {
      code: string;
      error: string;
      details: { blocking: { kind: string; id: string }[] };
    } = await voidRes.json();
    expect(voidBody.code).toBe("VOID_BLOCKED");
    expect(voidBody.error).toContain("another deposit");
    expect(voidBody.details.blocking).toEqual([
      expect.objectContaining({ kind: "deposit", id: second.id }),
    ]);

    // Third-round review: the held one is not always the newer one. Finish
    // the second deposit, reopen the first by voiding its apply, then try to
    // reopen the second — the deposit in the way is now the *older* one, so
    // the words must not claim which is newer.
    const refundSecond = await post(`/api/deposit/${second.id}/movement`, token, {
      movementType: "refunded",
      amountMinor: "20000",
      occurredOn: "2026-07-13",
    });
    expect(await refundSecond.json()).toMatchObject({ status: "released", heldMinor: "0" });
    const reopenFirst = await post(
      `/api/deposit/${taken.id}/movement/${applyMovement!.id}/void`,
      token,
      { reason: "applied to the wrong arrears" },
    );
    expect(reopenFirst.status).toBe(200);
    const [secondRefund] = await db
      .select({ id: depositMovement.id })
      .from(depositMovement)
      .where(
        and(eq(depositMovement.depositId, second.id), eq(depositMovement.movementType, "refunded")),
      );
    const blockedByOlder = await post(
      `/api/deposit/${second.id}/movement/${secondRefund?.id ?? ""}/void`,
      token,
      { reason: "refunded by mistake" },
    );
    expect(blockedByOlder.status).toBe(409);
    const olderBody: { error: string; details: { blocking: { id: string }[] } } =
      await blockedByOlder.json();
    expect(olderBody.error).not.toContain("newer");
    expect(olderBody.details.blocking).toEqual([expect.objectContaining({ id: taken.id })]);

    await ctx.cleanup();
  });

  it("GAP-232 — reducing a deposit to nothing finishes it as released", async () => {
    const ctx = new TestContext(db);
    const { driverId, token } = await setupDriverFixture(ctx, db);

    const taken = await takeDeposit(ctx, token, driverId, "10000");

    const res = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "reduced",
      amountMinor: "10000",
      occurredOn: "2026-07-10",
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "released", heldMinor: "0" });

    await ctx.cleanup();
  });

  it("404 — the deposit belongs to another business", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    await ctx.createOpenPeriod(otherBusinessId);
    const otherDriverId = await ctx.createDriver(otherBusinessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);
    const otherOwner = await mintUser(db, ctx, otherBusinessId, "owner");
    const otherToken = await signAccessToken(otherOwner.asgardeoSub);

    const taken = await takeDeposit(ctx, otherToken, otherDriverId, "50000");

    const res = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "topped_up",
      amountMinor: "1000",
      occurredOn: "2026-07-10",
    });
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  it("GAP-6 — applied against an obligation settles it directly, no payment row minted", async () => {
    const ctx = new TestContext(db);
    const { businessId, periodId, driverId, token } = await setupDriverFixture(ctx, db);

    const obligationId = await ctx.createObligation(businessId, periodId, {
      direction: "owed_to_us",
      driverId,
      amountMinor: 50_000n,
      dueOn: "2026-07-05",
    });

    const taken = await takeDeposit(ctx, token, driverId, "30000");

    const res = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "applied",
      amountMinor: "30000",
      occurredOn: "2026-07-10",
      obligationId,
    });
    expect(res.status).toBe(200);
    // GAP-232 follow-up: the apply that empties the deposit finishes it.
    expect(await res.json()).toMatchObject({ heldMinor: "0", status: "applied" });

    const [obRow] = await db.select().from(obligation).where(eq(obligation.id, obligationId));
    expect(obRow).toMatchObject({ settledMinor: 30_000n, status: "part_paid" });

    await ctx.cleanup();
  });

  it("400 — applied with no obligationId", async () => {
    const ctx = new TestContext(db);
    const { driverId, token } = await setupDriverFixture(ctx, db);

    const taken = await takeDeposit(ctx, token, driverId, "30000");

    const res = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "applied",
      amountMinor: "30000",
      occurredOn: "2026-07-10",
    });
    expect(res.status).toBe(400);

    await ctx.cleanup();
  });

  it("400 — obligationId given for a movementType other than 'applied'", async () => {
    const ctx = new TestContext(db);
    const { businessId, periodId, driverId, token } = await setupDriverFixture(ctx, db);

    const obligationId = await ctx.createObligation(businessId, periodId, {
      direction: "owed_to_us",
      driverId,
      amountMinor: 50_000n,
    });

    const taken = await takeDeposit(ctx, token, driverId, "30000");

    const res = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "topped_up",
      amountMinor: "1000",
      occurredOn: "2026-07-10",
      obligationId,
    });
    expect(res.status).toBe(400);

    await ctx.cleanup();
  });

  it("400 — the named obligation belongs to a different party than the deposit", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId);
    const driverId = await ctx.createDriver(businessId);
    const otherDriverId = await ctx.createDriver(businessId, { name: "Someone Else" });
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const obligationId = await ctx.createObligation(businessId, periodId, {
      direction: "owed_to_us",
      driverId: otherDriverId,
      amountMinor: 50_000n,
    });

    const taken = await takeDeposit(ctx, token, driverId, "30000");

    const res = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "applied",
      amountMinor: "30000",
      occurredOn: "2026-07-10",
      obligationId,
    });
    expect(res.status).toBe(400);

    await ctx.cleanup();
  });

  it("400 — the named obligation is owed_by_us, not owed_to_us", async () => {
    const ctx = new TestContext(db);
    const { businessId, periodId, driverId, token } = await setupDriverFixture(ctx, db);

    const obligationId = await ctx.createObligation(businessId, periodId, {
      direction: "owed_by_us",
      driverId,
      amountMinor: 50_000n,
    });

    const taken = await takeDeposit(ctx, token, driverId, "30000");

    const res = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "applied",
      amountMinor: "30000",
      occurredOn: "2026-07-10",
      obligationId,
    });
    expect(res.status).toBe(400);

    await ctx.cleanup();
  });

  it("400 — the application would exceed what remains outstanding on the obligation", async () => {
    const ctx = new TestContext(db);
    const { businessId, periodId, driverId, token } = await setupDriverFixture(ctx, db);

    const obligationId = await ctx.createObligation(businessId, periodId, {
      direction: "owed_to_us",
      driverId,
      amountMinor: 10_000n,
    });

    const taken = await takeDeposit(ctx, token, driverId, "30000");

    const res = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "applied",
      amountMinor: "30000",
      occurredOn: "2026-07-10",
      obligationId,
    });
    expect(res.status).toBe(400);

    await ctx.cleanup();
  });

  it("404 — the named obligation belongs to another business", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const driverId = await ctx.createDriver(businessId);
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    const otherPeriodId = await ctx.createOpenPeriod(otherBusinessId);
    const otherDriverId = await ctx.createDriver(otherBusinessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const otherObligationId = await ctx.createObligation(otherBusinessId, otherPeriodId, {
      direction: "owed_to_us",
      driverId: otherDriverId,
      amountMinor: 50_000n,
    });

    const taken = await takeDeposit(ctx, token, driverId, "30000");

    const res = await post(`/api/deposit/${taken.id}/movement`, token, {
      movementType: "applied",
      amountMinor: "30000",
      occurredOn: "2026-07-10",
      obligationId: otherObligationId,
    });
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });
});

describe("offset and the two-balances query (P4, F-6.4/UC-56/W-2)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  it("happy path — never netted: two separate figures, and only an explicit offset moves both (INV-3)", async () => {
    const ctx = new TestContext(db);
    const { businessId, periodId, driverId, token } = await setupDriverFixture(ctx, db);

    // He owes 8,000 (a shortfall); we owe him 12,000 (an unpaid trip fee) — §6.4's own walkthrough.
    await ctx.createObligation(businessId, periodId, {
      direction: "owed_to_us",
      driverId,
      amountMinor: 8_000n,
      dueOn: "2026-07-14",
    });
    await ctx.createObligation(businessId, periodId, {
      direction: "owed_by_us",
      driverId,
      amountMinor: 12_000n,
      dueOn: "2026-07-20",
    });

    const before = await get(`/api/driver/${driverId}/balances`, token);
    expect(await before.json()).toMatchObject({ owedToUsMinor: "8000", owedByUsMinor: "12000" });

    const offsetRes = await post("/api/offset", token, {
      driverId,
      amountMinor: "8000",
      occurredOn: "2026-07-21",
      note: "Settling his shortfalls against the unpaid trip fee",
    });
    expect(offsetRes.status).toBe(201);
    const offsetBody: { id: string } = await offsetRes.json();
    ctx.trackCreatedOffset(offsetBody.id);

    const after = await get(`/api/driver/${driverId}/balances`, token);
    expect(await after.json()).toMatchObject({ owedToUsMinor: "0", owedByUsMinor: "4000" });

    await ctx.cleanup();
  });

  /** Three dues each way, the newest created first, so neither id order nor insertion order can stand in for the date. */
  async function threeDuesEachWay(ctx: TestContext) {
    const fixture = await setupDriverFixture(ctx, db);
    const { businessId, periodId, driverId } = fixture;
    const ids: Record<"owed_to_us" | "owed_by_us", string[]> = { owed_to_us: [], owed_by_us: [] };
    for (const direction of ["owed_to_us", "owed_by_us"] as const) {
      for (const dueOn of ["2026-07-16", "2026-07-15", "2026-07-14"]) {
        ids[direction].unshift(
          await ctx.createObligation(businessId, periodId, {
            direction,
            driverId,
            amountMinor: 5_000n,
            dueOn,
          }),
        );
      }
    }
    const settled = async () => {
      const rows = await db.select().from(obligation).where(eq(obligation.businessId, businessId));
      const of = (id: string) => rows.find((row) => row.id === id)?.settledMinor;
      return { owedToUs: ids.owed_to_us.map(of), owedByUs: ids.owed_by_us.map(of) };
    };
    return { ...fixture, settled };
  }

  it("§6.5 — an offset pays the oldest due first on both sides, and as much on each (GAP-263)", async () => {
    const ctx = new TestContext(db);
    const { driverId, token, settled } = await threeDuesEachWay(ctx);

    const res = await post("/api/offset", token, {
      driverId,
      amountMinor: "7000",
      occurredOn: "2026-07-21",
    });
    expect(res.status).toBe(201);
    const { id }: { id: string } = await res.json();
    ctx.trackCreatedOffset(id);

    expect(await settled()).toEqual({
      owedToUs: [5_000n, 2_000n, 0n],
      owedByUs: [5_000n, 2_000n, 0n],
    });

    await ctx.cleanup();
  }, 60_000);

  it("GAP-178/B11 — when a due is paid after the balances were checked, nothing is offset at all", async () => {
    const ctx = new TestContext(db);
    const { businessId, driverId, owner, settled } = await threeDuesEachWay(ctx);

    // What a payment landing between the unlocked check and the locked read
    // does, made certain rather than raced: the check has passed by the time
    // the offset's own row is written.
    const paidMeanwhile = new Proxy(db, {
      get(target, prop) {
        if (prop !== "transaction") return Reflect.get(target, prop, target) as unknown;
        return (run: (tx: Tx) => Promise<unknown>) =>
          target.transaction((tx) =>
            run(
              new Proxy(tx, {
                get(inner, name) {
                  const value = Reflect.get(inner, name, inner) as unknown;
                  if (name !== "insert") {
                    return typeof value === "function" ? (value.bind(inner) as unknown) : value;
                  }
                  return (table: typeof offsetRecord) => ({
                    values: async (row: typeof offsetRecord.$inferInsert) => {
                      if (table === offsetRecord) {
                        await inner
                          .update(obligation)
                          .set({ settledMinor: 5_000n, status: "paid" })
                          .where(
                            and(
                              eq(obligation.businessId, businessId),
                              eq(obligation.direction, "owed_by_us"),
                              eq(obligation.dueOn, "2026-07-14"),
                            ),
                          );
                      }
                      await inner.insert(table).values(row);
                    },
                  });
                },
              }),
            ),
          );
      },
    });

    // 12,000 of 15,000 passed the check; only 10,000 is left on our side.
    await expect(
      createOffset(paidMeanwhile, {
        businessId,
        driverId,
        amountMinor: 12_000n as Minor,
        occurredOn: asBusinessDate("2026-07-21"),
        userId: owner.userId,
      }),
    ).rejects.toThrow(/could not be fully allocated/);

    expect(await settled()).toEqual({ owedToUs: [0n, 0n, 0n], owedByUs: [0n, 0n, 0n] });
    const offsets = await db.select().from(offsetRecord).where(eq(offsetRecord.driverId, driverId));
    expect(offsets).toHaveLength(0);

    await ctx.cleanup();
  }, 60_000);

  it("400 — an offset exceeding what the driver owes", async () => {
    const ctx = new TestContext(db);
    const { businessId, periodId, driverId, token } = await setupDriverFixture(ctx, db);

    await ctx.createObligation(businessId, periodId, {
      direction: "owed_to_us",
      driverId,
      amountMinor: 1_000n,
    });
    await ctx.createObligation(businessId, periodId, {
      direction: "owed_by_us",
      driverId,
      amountMinor: 50_000n,
    });

    const res = await post("/api/offset", token, {
      driverId,
      amountMinor: "5000",
      occurredOn: "2026-07-21",
    });
    expect(res.status).toBe(400);

    await ctx.cleanup();
  });

  it("400 — an offset exceeding what the business owes the driver", async () => {
    const ctx = new TestContext(db);
    const { businessId, periodId, driverId, token } = await setupDriverFixture(ctx, db);

    await ctx.createObligation(businessId, periodId, {
      direction: "owed_to_us",
      driverId,
      amountMinor: 50_000n,
    });
    await ctx.createObligation(businessId, periodId, {
      direction: "owed_by_us",
      driverId,
      amountMinor: 1_000n,
    });

    const res = await post("/api/offset", token, {
      driverId,
      amountMinor: "5000",
      occurredOn: "2026-07-21",
    });
    expect(res.status).toBe(400);

    await ctx.cleanup();
  });

  it("GAP-5a — two concurrent offsets against one obligation never both allocate past its own amount", async () => {
    const ctx = new TestContext(db);
    const { businessId, periodId, driverId, token } = await setupDriverFixture(ctx, db);

    const owedToUsId = await ctx.createObligation(businessId, periodId, {
      direction: "owed_to_us",
      driverId,
      amountMinor: 10_000n,
      dueOn: "2026-07-14",
    });
    await ctx.createObligation(businessId, periodId, {
      direction: "owed_by_us",
      driverId,
      amountMinor: 20_000n,
      dueOn: "2026-07-20",
    });

    const body = { driverId, amountMinor: "10000", occurredOn: "2026-07-21" };
    const [r1, r2] = await Promise.all([
      post("/api/offset", token, body),
      post("/api/offset", token, body),
    ]);

    // GAP-178/B11 changed what the loser does, and the change is the point.
    //
    // Before: both returned 201, and this test asserted `totalAllocated` was
    // 10,000 — which is to say the second offset created an `offset_record`
    // for 10,000 carrying **no allocations at all** on the owed_to_us side.
    // The obligation was correctly protected from over-allocation, and the
    // phantom offset was tolerated. But INV-3/W-2 is that an offset moves the
    // *same amount on both* of a driver's balances, so a record claiming
    // 10,000 with nothing behind it on one side breaks the one invariant the
    // whole mechanism exists for, silently and permanently.
    //
    // Now: the winner allocates in full, the loser finds nothing outstanding
    // once it holds the lock, and is refused rather than writing a record it
    // cannot back. One 201, one 400.
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 400]);

    const created = r1.status === 201 ? r1 : r2;
    const { id: offsetId }: { id: string } = await created.json();
    ctx.trackCreatedOffset(offsetId);

    const [obRow] = await db.select().from(obligation).where(eq(obligation.id, owedToUsId));
    const allocRows = await db
      .select()
      .from(offsetAllocation)
      .where(eq(offsetAllocation.obligationId, owedToUsId));
    const totalAllocated = allocRows.reduce((sum, a) => sum + a.amountMinor, 0n);

    // Unchanged and still the heart of GAP-5a: the obligation is never
    // allocated past its own amount.
    expect(totalAllocated).toBe(10_000n);
    expect(obRow?.settledMinor).toBe(10_000n);
    expect(obRow?.settledMinor).toBe(totalAllocated);

    // GAP-178/B11: and no offset_record stands without allocations behind it.
    const liveOffsets = await db
      .select({ id: offsetRecord.id, amountMinor: offsetRecord.amountMinor })
      .from(offsetRecord)
      .where(and(eq(offsetRecord.driverId, driverId), isNull(offsetRecord.voidedAt)));
    expect(liveOffsets).toHaveLength(1);

    await ctx.cleanup();
  });

  it("404 — the driver belongs to another business (balances read)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    const otherDriverId = await ctx.createDriver(otherBusinessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await get(`/api/driver/${otherDriverId}/balances`, token);
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  it("401 — missing Authorization header", async () => {
    const res = await get("/api/driver/00000000-0000-0000-0000-000000000000/balances", "");
    expect(res.status).toBe(401);
  });
});
