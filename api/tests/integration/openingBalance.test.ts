import { and, eq, ne, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { customer, deposit, depositMovement, driver } from "../../src/db/schema.js";
import {
  insertBatch,
  insertEntries,
  markBatchCommitted,
} from "../../src/queries/opening-balance.js";
import { newId } from "@fleetsettle/shared";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { request } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

const bearer = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

async function putOpeningBalance(token: string, body: unknown) {
  return request("/api/opening-balance", {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...bearer(token).headers },
    body: JSON.stringify(body),
  });
}

async function getOpeningBalance(token: string) {
  return request("/api/opening-balance", bearer(token));
}

async function commitOpeningBalance(token: string) {
  return request("/api/opening-balance/commit", { method: "POST", ...bearer(token) });
}

async function getReceivables(token: string) {
  return request("/api/reports/receivables", bearer(token));
}

async function getCashPosition(token: string) {
  return request("/api/reports/cash-position", bearer(token));
}

async function getDriverBalances(token: string, driverId: string) {
  return request(`/api/driver/${driverId}/balances`, bearer(token));
}

/**
 * A business with one open January period, one driver and an owner's token —
 * the start of all three M-10 deposit tests. Extracted 1 September 2026:
 * written out three times it was 22.3% duplicated new code by SonarCloud's
 * reckoning, which it was.
 */
async function setupDepositOpeningBalanceBusiness(
  ctx: TestContext,
  db: ReturnType<typeof writer>,
): Promise<{ driverId: string; token: string }> {
  const businessId = await ctx.createBusiness();
  await ctx.createOpenPeriod(businessId, { periodStart: "2026-01-01", periodEnd: "2026-01-31" });
  const driverId = await ctx.createDriver(businessId);
  const owner = await mintUser(db, ctx, businessId, "owner");
  const token = await signAccessToken(owner.asgardeoSub);
  return { driverId, token };
}

/** Saves (and tracks) a one-entry `deposit_held` batch for `driverId`. */
async function saveDepositOpeningBalance(
  ctx: TestContext,
  token: string,
  driverId: string,
  amountMinor: string,
): Promise<void> {
  const saveRes = await putOpeningBalance(token, {
    goLiveDate: "2026-01-01",
    entries: [{ kind: "deposit_held", partyDriverId: driverId, amountMinor }],
  });
  expect(saveRes.status).toBe(200);
  const savedBatch: { id: string } = await saveRes.json();
  ctx.trackCreatedOpeningBalance(savedBatch.id);
}

/**
 * A business holding a committed 20,000 opening-balance deposit for one
 * driver; returns that deposit's id. Extracted 23 Dec 2026 (SonarCloud's
 * new-code duplication gate): every deposit-correction test opens with it.
 */
async function commitOpeningDeposit(
  ctx: TestContext,
  db: ReturnType<typeof writer>,
): Promise<{ driverId: string; token: string; depositId: string }> {
  const { driverId, token } = await setupDepositOpeningBalanceBusiness(ctx, db);
  await saveDepositOpeningBalance(ctx, token, driverId, "2000000");
  expect((await commitOpeningBalance(token)).status).toBe(200);
  const [dep] = await db
    .select({ id: deposit.id })
    .from(deposit)
    .where(eq(deposit.partyDriverId, driverId));
  expect(dep).toBeDefined();
  return { driverId, token, depositId: dep?.id ?? "" };
}

/**
 * F-0.2 / UC-09 test matrix. Only `opening_balance_batch` and its entries
 * are written (DM §10.6) — the vehicle/lease/daily-lease terms UC-09 also
 * mentions are entered through F-1.1/F-2.1/F-1.7's own endpoints with a
 * backdated `startDate`, not through this one (route-defs/opening-balance.ts).
 * `manageOpeningBalances` is owners-only (policy.ts) — the same blast-radius
 * class as closing a period, not the STAFF-wide `manageEntities`.
 */
describe("go live mid-stream — opening balances (P2, F-0.2/UC-09)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  it("happy path — save a draft, correct it, then confirm (idempotently)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    // GAP-103: commit now materialises into obligation/deposit/advance/payment,
    // which needs a real accounting period to post to — the same period a real
    // business always already has by the time it can reach this screen
    // (domain/setup.ts creates one in the same transaction as the business
    // itself; this factory doesn't, so the test supplies it explicitly).
    await ctx.createOpenPeriod(businessId, { periodStart: "2026-01-01", periodEnd: "2026-01-31" });
    const vehicleId = await ctx.createVehicle(businessId);
    const customerId = await ctx.createCustomer(businessId);
    const driverId = await ctx.createDriver(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const saveRes = await putOpeningBalance(token, {
      goLiveDate: "2026-01-01",
      entries: [
        { kind: "customer_due", partyCustomerId: customerId, amountMinor: "1200000" },
        { kind: "driver_arrears", partyDriverId: driverId, amountMinor: "500000" },
        { kind: "owed_to_driver", partyDriverId: driverId, amountMinor: "300000" },
        { kind: "deposit_held", partyDriverId: driverId, amountMinor: "1000000" },
        { kind: "advance_outstanding", partyDriverId: driverId, amountMinor: "200000" },
        { kind: "cash_held", partyUserId: owner.userId, amountMinor: "5000000" },
      ],
    });
    expect(saveRes.status).toBe(200);
    const saved: { id: string; status: string; entries: unknown[] } = await saveRes.json();
    expect(saved).toMatchObject({ goLiveDate: "2026-01-01", status: "draft", committedAt: null });
    expect(saved.entries).toHaveLength(6);
    ctx.trackCreatedOpeningBalance(saved.id);

    const getRes = await getOpeningBalance(token);
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toMatchObject({ id: saved.id, status: "draft" });

    // A vehicle-scoped correction, replacing the whole set — same call as the
    // initial draft save (domain/opening-balance.ts's full-replace design).
    const correctedRes = await putOpeningBalance(token, {
      goLiveDate: "2026-01-02",
      entries: [{ kind: "customer_due", partyCustomerId: customerId, amountMinor: "999900" }],
    });
    expect(correctedRes.status).toBe(200);
    const corrected: { id: string; entries: { amountMinor: string }[] } = await correctedRes.json();
    expect(corrected.id).toBe(saved.id);
    expect(corrected.entries).toHaveLength(1);
    expect(corrected.entries[0]).toMatchObject({ amountMinor: "999900" });

    const commitRes = await commitOpeningBalance(token);
    expect(commitRes.status).toBe(200);
    const committed: { status: string; committedAt: string | null } = await commitRes.json();
    expect(committed.status).toBe("committed");
    expect(committed.committedAt).not.toBeNull();

    // GAP-103: the commit that just happened materialised the sole
    // surviving entry (customer_due, 999900) into a real obligation —
    // "Who owes us" is the report that was blind to it before this fix.
    const receivablesAfterCommit: { partyId: string; outstandingMinor: string }[] = await (
      await getReceivables(token)
    ).json();
    expect(receivablesAfterCommit).toContainEqual(
      expect.objectContaining({ partyId: customerId, outstandingMinor: "999900" }),
    );

    // Confirm is idempotent (CLAUDE.md → Writes) — a retry is a no-op, not a failure.
    const secondCommitRes = await commitOpeningBalance(token);
    expect(secondCommitRes.status).toBe(200);
    const secondCommitted: { status: string; committedAt: string | null } =
      await secondCommitRes.json();
    expect(secondCommitted.status).toBe("committed");
    expect(secondCommitted.committedAt).toBe(committed.committedAt);

    // A retried commit must not double the receivable — still exactly 999900,
    // not 1999800, and still exactly one row for this customer.
    const receivablesAfterRetry: { partyId: string; outstandingMinor: string }[] = await (
      await getReceivables(token)
    ).json();
    expect(receivablesAfterRetry.filter((r) => r.partyId === customerId)).toEqual([
      expect.objectContaining({ partyId: customerId, outstandingMinor: "999900" }),
    ]);

    // The Alternates clause: a correction after commit, before the first
    // period closes, is still just a save — this business has vehicle_id in
    // the mix too, exercised once here.
    const postCommitCorrection = await putOpeningBalance(token, {
      goLiveDate: "2026-01-02",
      entries: [{ kind: "customer_due", partyCustomerId: customerId, amountMinor: "1", vehicleId }],
    });
    expect(postCommitCorrection.status).toBe(200);
    expect(await postCommitCorrection.json()).toMatchObject({ status: "committed" });

    // GAP-103's correction path: the prior commit's obligation (999900) is
    // reversed, not left standing beside the new one — the receivable for
    // this customer is now exactly the corrected figure, never both.
    const receivablesAfterCorrection: { partyId: string; outstandingMinor: string }[] = await (
      await getReceivables(token)
    ).json();
    expect(receivablesAfterCorrection.filter((r) => r.partyId === customerId)).toEqual([
      expect.objectContaining({ partyId: customerId, outstandingMinor: "1" }),
    ]);

    await ctx.cleanup();
  });

  it("GAP-103: commit materialises all six entry kinds into the real tables their own reports read", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId, { periodStart: "2026-01-01", periodEnd: "2026-01-31" });
    const customerId = await ctx.createCustomer(businessId);
    const driverId = await ctx.createDriver(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const saveRes = await putOpeningBalance(token, {
      goLiveDate: "2026-01-01",
      entries: [
        { kind: "customer_due", partyCustomerId: customerId, amountMinor: "1200000" },
        { kind: "driver_arrears", partyDriverId: driverId, amountMinor: "500000" },
        { kind: "owed_to_driver", partyDriverId: driverId, amountMinor: "300000" },
        { kind: "deposit_held", partyDriverId: driverId, amountMinor: "1000000" },
        { kind: "advance_outstanding", partyDriverId: driverId, amountMinor: "200000" },
        { kind: "cash_held", partyUserId: owner.userId, amountMinor: "5000000" },
      ],
    });
    expect(saveRes.status).toBe(200);
    const saved: { id: string } = await saveRes.json();
    ctx.trackCreatedOpeningBalance(saved.id);

    const commitRes = await commitOpeningBalance(token);
    expect(commitRes.status).toBe(200);

    // customer_due → obligation, owed_to_us/customer — "Who owes us".
    const receivables: { partyId: string; outstandingMinor: string }[] = await (
      await getReceivables(token)
    ).json();
    expect(receivables).toContainEqual(
      expect.objectContaining({ partyId: customerId, outstandingMinor: "1200000" }),
    );

    // driver_arrears (owed_to_us) and owed_to_driver (owed_by_us) →
    // obligation, both sides — CLAUDE.md's "never net the driver's two
    // balances" means both must be independently visible.
    const balances: { owedToUsMinor: string; owedByUsMinor: string } = await (
      await getDriverBalances(token, driverId)
    ).json();
    expect(balances).toMatchObject({ owedToUsMinor: "500000", owedByUsMinor: "300000" });

    // deposit_held → deposit + deposit_movement, advance_outstanding →
    // advance, cash_held → payment — all three read by one report (UC-75).
    const cashPosition: {
      partners: { userId: string; heldMinor: string }[];
      depositsHeldMinor: string;
      driverAdvances: { driverId: string; outstandingMinor: string }[];
    } = await (await getCashPosition(token)).json();
    expect(cashPosition.depositsHeldMinor).toBe("1000000");
    expect(cashPosition.driverAdvances).toContainEqual(
      expect.objectContaining({ driverId, outstandingMinor: "200000" }),
    );
    expect(cashPosition.partners).toContainEqual(
      expect.objectContaining({ userId: owner.userId, heldMinor: "5000000" }),
    );

    await ctx.cleanup();
  });

  it("M-10: correcting a committed batch releases the old deposit instead of leaving a second one held", async () => {
    const ctx = new TestContext(db);
    const { driverId, token } = await setupDepositOpeningBalanceBusiness(ctx, db);
    await saveDepositOpeningBalance(ctx, token, driverId, "2000000");
    expect((await commitOpeningBalance(token)).status).toBe(200);

    // The correction. `reverseOpeningBalancePostings` refunds the old deposit
    // in full, then `materializeOpeningBalanceEntries` inserts a fresh one for
    // the same driver — so before this fix the driver held two deposits at
    // once, and with migration 0038's unique index live this call came back
    // 500 on an unhandled 23505 rather than 200.
    const correctionRes = await putOpeningBalance(token, {
      goLiveDate: "2026-01-01",
      entries: [{ kind: "deposit_held", partyDriverId: driverId, amountMinor: "1500000" }],
    });
    expect(correctionRes.status).toBe(200);

    // One held deposit, not two. The reversed one is `released` — the status
    // `recordDepositMovementTx`'s `depositStatusFor` would have set had this path gone
    // through it, which is the invariant 0038's repair restored for rows
    // written before this fix existed.
    const rows = await db
      .select({ status: deposit.status })
      .from(deposit)
      .where(eq(deposit.partyDriverId, driverId));
    expect(rows.filter((r) => r.status === "held")).toHaveLength(1);
    expect(rows.filter((r) => r.status === "released")).toHaveLength(1);

    // And the money the business believes it is holding is the corrected
    // figure alone — never the old one standing beside it.
    const cashPosition: { depositsHeldMinor: string } = await (await getCashPosition(token)).json();
    expect(cashPosition.depositsHeldMinor).toBe("1500000");

    await ctx.cleanup();
  });

  it("M-10: a topped-up opening-balance deposit is not released out of the cash position", async () => {
    const ctx = new TestContext(db);
    const { driverId, token, depositId } = await commitOpeningDeposit(ctx, db);

    // The driver hands over another 10,000 on top of the opening figure.
    const topUp = await request(`/api/deposit/${depositId}/movement`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...bearer(token).headers },
      body: JSON.stringify({
        movementType: "topped_up",
        amountMinor: "1000000",
        occurredOn: "2026-01-10",
      }),
    });
    expect(topUp.status).toBe(200);

    // Correcting the batch refunds only the original 2,000,000 posting, so
    // 1,000,000 of the driver's money is still genuinely held. Releasing the
    // deposit here would drop it out of `sumDepositsHeld`, which filters on
    // status — so the correction is refused instead.
    const correctionRes = await putOpeningBalance(token, {
      goLiveDate: "2026-01-01",
      entries: [{ kind: "deposit_held", partyDriverId: driverId, amountMinor: "1500000" }],
    });
    expect(correctionRes.status).toBe(409);
    expect(await correctionRes.json()).toMatchObject({ code: "DRIVER_ALREADY_HOLDING_DEPOSIT" });

    // The money is still visible and the deposit still usable — the whole
    // point of refusing rather than releasing.
    const rows = await db
      .select({ status: deposit.status })
      .from(deposit)
      .where(eq(deposit.partyDriverId, driverId));
    expect(rows).toEqual([{ status: "held" }]);

    const cash: { depositsHeldMinor: string } = await (await getCashPosition(token)).json();
    expect(cash.depositsHeldMinor).toBe("3000000");

    await ctx.cleanup();
  });

  /**
   * Second-round review of GAP-232 (5): the correction refunds the original
   * posting's amount. If that money has already been retained (or applied,
   * refunded, reduced), refunding it again would leave the deposit at
   * −20,000 and flip its status to `released` — so it is refused, naming the
   * draws (INV-36), the same rule GAP-234 gives a void.
   */
  it("409 — correcting a committed batch whose deposit has already been retained is refused, naming the retain", async () => {
    const ctx = new TestContext(db);
    const { driverId, token, depositId } = await commitOpeningDeposit(ctx, db);
    const retain = await request(`/api/deposit/${depositId}/movement`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...bearer(token).headers },
      body: JSON.stringify({
        movementType: "retained",
        amountMinor: "2000000",
        reason: "Left without notice",
        occurredOn: "2026-01-10",
      }),
    });
    expect(retain.status).toBe(200);

    const correctionRes = await putOpeningBalance(token, {
      goLiveDate: "2026-01-01",
      entries: [{ kind: "deposit_held", partyDriverId: driverId, amountMinor: "1500000" }],
    });
    expect(correctionRes.status).toBe(409);
    const body: { code: string; error: string; details: { blocking: { kind: string }[] } } =
      await correctionRes.json();
    expect(body.code).toBe("VOID_BLOCKED");
    expect(body.details.blocking).toEqual([expect.objectContaining({ kind: "deposit_movement" })]);
    // The words name what to void, not only the details payload.
    expect(body.error).toContain("retained Rs 20,000");

    const rows = await db
      .select({ status: deposit.status })
      .from(deposit)
      .where(eq(deposit.partyDriverId, driverId));
    expect(rows).toEqual([{ status: "retained" }]);

    await ctx.cleanup();
  });

  /**
   * Third-round review of GAP-232: the refusal above fired on `held − original
   * < 0`, which is also true when the opening posting's own `taken` was
   * voided — nothing drawn, nothing to void, and every opening figure locked,
   * since a correction reverses the whole batch. The exact probe: commit
   * 20,000, void the `taken` (deposit `held` at Rs 0), then correct — even
   * removing the entry.
   */
  /** `commitOpeningDeposit`, then void that deposit's own opening `taken` through the API — the deposit is left `held` at Rs 0. */
  async function commitThenVoidOpeningTaken(ctx: TestContext) {
    const committed = await commitOpeningDeposit(ctx, db);
    const [taken] = await db
      .select({ id: depositMovement.id })
      .from(depositMovement)
      .where(eq(depositMovement.depositId, committed.depositId));
    const voidRes = await request(
      `/api/deposit/${committed.depositId}/movement/${taken?.id ?? ""}/void`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", ...bearer(committed.token).headers },
        body: JSON.stringify({ reason: "Never actually taken" }),
      },
    );
    expect(voidRes.status).toBe(200);
    return committed;
  }

  /** The old opening deposit after a correction: no reversing refund was written for it (nothing was in it), and it is `released`. */
  async function expectOldDepositReleasedWithoutRefund(depositId: string) {
    const [row] = await db
      .select({ status: deposit.status })
      .from(deposit)
      .where(eq(deposit.id, depositId));
    expect(row).toEqual({ status: "released" });
    const movements = await db
      .select({ type: depositMovement.movementType })
      .from(depositMovement)
      .where(eq(depositMovement.depositId, depositId));
    expect(movements).toEqual([{ type: "taken" }]);
  }

  it("200 — a correction after the opening deposit's own taken was voided goes through, and the dead deposit is released", async () => {
    const ctx = new TestContext(db);
    const { driverId, token, depositId } = await commitThenVoidOpeningTaken(ctx);

    const correctionRes = await putOpeningBalance(token, { goLiveDate: "2026-01-01", entries: [] });
    expect(correctionRes.status).toBe(200);

    // It no longer sits `held` at Rs 0 against his next deposit.
    await expectOldDepositReleasedWithoutRefund(depositId);
    expect(
      await db.select({ id: deposit.id }).from(deposit).where(eq(deposit.partyDriverId, driverId)),
    ).toEqual([{ id: depositId }]);

    await ctx.cleanup();
  });

  /**
   * GAP-232 third review, regression guard: the same voided-`taken` start,
   * but the correction keeps a deposit for him at 15,000. Releasing the dead
   * deposit is what lets the replacement in past `deposit_one_held_per_driver`,
   * and the new money — not the voided 20,000 — is what the cash position holds.
   */
  it("200 — after the opening taken was voided, a correction keeping a 15,000 deposit replaces it", async () => {
    const ctx = new TestContext(db);
    const { driverId, token, depositId } = await commitThenVoidOpeningTaken(ctx);
    const heldBefore: { depositsHeldMinor: string } = await (await getCashPosition(token)).json();
    expect(heldBefore.depositsHeldMinor).toBe("0");

    const correctionRes = await putOpeningBalance(token, {
      goLiveDate: "2026-01-01",
      entries: [{ kind: "deposit_held", partyDriverId: driverId, amountMinor: "1500000" }],
    });
    expect(correctionRes.status).toBe(200);

    await expectOldDepositReleasedWithoutRefund(depositId);
    const [replacement] = await db
      .select({ id: deposit.id, status: deposit.status })
      .from(deposit)
      .where(and(eq(deposit.partyDriverId, driverId), ne(deposit.id, depositId)));
    expect(replacement).toMatchObject({ status: "held" });
    const replacementMovements = await db
      .select({ type: depositMovement.movementType, amountMinor: depositMovement.amountMinor })
      .from(depositMovement)
      .where(eq(depositMovement.depositId, replacement?.id ?? ""));
    expect(replacementMovements).toEqual([{ type: "taken", amountMinor: 1_500_000n }]);
    const heldAfter: { depositsHeldMinor: string } = await (await getCashPosition(token)).json();
    expect(heldAfter.depositsHeldMinor).toBe("1500000");

    await ctx.cleanup();
  });

  it("M-10: 409, not 500, when a deposit_held entry names a driver who already holds one", async () => {
    const ctx = new TestContext(db);
    const { driverId, token } = await setupDepositOpeningBalanceBusiness(ctx, db);

    // A deposit taken the ordinary way, before the opening balance ever names
    // this driver — the case the sibling fix in reverseOpeningBalancePostings
    // does not cover, since there is no earlier batch of this one's own to
    // reverse.
    const takeRes = await request("/api/deposit", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...bearer(token).headers },
      body: JSON.stringify({ driverId, amountMinor: "900000", occurredOn: "2026-01-05" }),
    });
    expect(takeRes.status).toBe(201);
    const taken: { id: string } = await takeRes.json();
    ctx.trackCreatedDeposit(taken.id);

    await saveDepositOpeningBalance(ctx, token, driverId, "2000000");

    // Migration 0038's index makes this unavoidable; the only question is
    // whether the owner is told why. Before this, 23505 escaped insertDeposits
    // as an unhandled 500 on the go-live screen.
    const commitRes = await commitOpeningBalance(token);
    expect(commitRes.status).toBe(409);
    expect(await commitRes.json()).toMatchObject({ code: "DRIVER_ALREADY_HOLDING_DEPOSIT" });

    // And the refusal left nothing half-written — one deposit, the original.
    const rows = await db
      .select({ status: deposit.status })
      .from(deposit)
      .where(eq(deposit.partyDriverId, driverId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "held" });

    await ctx.cleanup();
  });

  it("GAP-109: re-confirming a batch committed before F3 shipped materialises it, and a normal retry after that stays a no-op", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId, { periodStart: "2026-01-01", periodEnd: "2026-01-31" });
    const customerId = await ctx.createCustomer(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    // Reproduces the exact pre-F3 state directly, bypassing the domain
    // function entirely — the whole point of GAP-109 is that this state
    // can no longer be *produced* through the API once the fix lands, only
    // *found*, the same way a real batch confirmed before 11 Aug 2026 sits
    // today: `status: 'committed'`, zero rows in `opening_balance_posting`.
    const batchId = newId();
    await insertBatch(db, { id: batchId, businessId, goLiveDate: "2026-01-01" });
    await insertEntries(db, [
      {
        id: newId(),
        batchId,
        kind: "customer_due",
        partyCustomerId: customerId,
        amountMinor: 750000n,
      },
    ]);
    await markBatchCommitted(db, batchId);
    ctx.trackCreatedOpeningBalance(batchId);

    // The stranded precondition, confirmed rather than assumed (this
    // project's own "make it fail on purpose" discipline) — QA-2026-08-11-01
    // live, reproduced here: a committed customer due that "Who owes us"
    // cannot see.
    const before: { partyId: string; outstandingMinor: string }[] = await (
      await getReceivables(token)
    ).json();
    expect(before.find((r) => r.partyId === customerId)).toBeUndefined();

    const getRes = await getOpeningBalance(token);
    expect(await getRes.json()).toMatchObject({ id: batchId, status: "committed" });

    // GAP-110's own fix is what makes this reachable on a phone — the
    // backend half is this call succeeding, not silently no-op'ing because
    // `status` already said "committed".
    const commitRes = await commitOpeningBalance(token);
    expect(commitRes.status).toBe(200);
    const committed: { status: string } = await commitRes.json();
    expect(committed.status).toBe("committed");

    const after: { partyId: string; outstandingMinor: string }[] = await (
      await getReceivables(token)
    ).json();
    expect(after).toContainEqual(
      expect.objectContaining({ partyId: customerId, outstandingMinor: "750000" }),
    );

    // Now that this batch has real postings, a further retry must go back
    // to being a pure no-op — the exact idempotency the happy-path test
    // already covers for the ordinary case, checked again here because
    // this batch took the GAP-109 recovery path to get there rather than
    // the ordinary one.
    const secondCommitRes = await commitOpeningBalance(token);
    expect(secondCommitRes.status).toBe(200);
    const afterRetry: { partyId: string; outstandingMinor: string }[] = await (
      await getReceivables(token)
    ).json();
    expect(afterRetry.filter((r) => r.partyId === customerId)).toEqual([
      expect.objectContaining({ partyId: customerId, outstandingMinor: "750000" }),
    ]);

    await ctx.cleanup();
  });

  it("401 — missing Authorization header", async () => {
    const putRes = await request("/api/opening-balance", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ goLiveDate: "2026-01-01", entries: [] }),
    });
    expect(putRes.status).toBe(401);
    expect(await putRes.json()).toMatchObject({ code: "MISSING_TOKEN" });

    const commitRes = await request("/api/opening-balance/commit", { method: "POST" });
    expect(commitRes.status).toBe(401);
  });

  it("403 — a manager (not an owner) cannot manage opening balances", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const manager = await mintUser(db, ctx, businessId, "manager");
    const token = await signAccessToken(manager.asgardeoSub);

    const res = await putOpeningBalance(token, { goLiveDate: "2026-01-01", entries: [] });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "FORBIDDEN_CAPABILITY" });

    await ctx.cleanup();
  });

  it("403 — a linked driver cannot manage opening balances", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const driverId = await ctx.createDriver(businessId);
    const linked = await mintLinkedDriver(db, ctx, driverId);
    const token = await signAccessToken(linked.asgardeoSub);

    const res = await putOpeningBalance(token, { goLiveDate: "2026-01-01", entries: [] });
    expect(res.status).toBe(403);

    await ctx.cleanup();
  });

  it("400 — an entry's amount must be positive (DM §10.6's CHECK)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const customerId = await ctx.createCustomer(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await putOpeningBalance(token, {
      goLiveDate: "2026-01-01",
      entries: [{ kind: "customer_due", partyCustomerId: customerId, amountMinor: "0" }],
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION_ERROR" });

    await ctx.cleanup();
  });

  it("404 — a customer_due entry names a customer in another business", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    const otherCustomerId = await ctx.createCustomer(otherBusinessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await putOpeningBalance(token, {
      goLiveDate: "2026-01-01",
      entries: [{ kind: "customer_due", partyCustomerId: otherCustomerId, amountMinor: "100" }],
    });
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  /**
   * GAP-187. `opening_balance_entry` carries no `posted_period_id`, so
   * migration 0031's archive-guard triggers cannot attach to it the way
   * they do on `obligation`/`deposit`/`advance`/`payment` — a *draft* save
   * writes only this table, so nothing guarded fires until the eventual
   * commit, arbitrarily later. `assertOpeningBalancePartiesNotArchived`
   * (domain/opening-balance.ts) closes that gap at save time instead: a
   * `FOR SHARE` lock on the named party's row, checked before any row is
   * written. `findOwnDriverIds`/`findOwnCustomerIds` (the handler's own
   * tenancy check, above) only prove the party belongs to this business —
   * `voided_at` is a separate fact, checked nowhere else on this path.
   *
   * Parameterized over the two party types rather than two near-identical
   * blocks (Sonar flagged the duplication on PR #185, correctly) — only
   * the table, the entry kind and the entry's own party field differ.
   */
  it.each([
    {
      partyKind: "driver_arrears" as const,
      createParty: (ctx: TestContext, businessId: string) => ctx.createDriver(businessId),
      archive: (partyId: string, userId: string) =>
        db
          .update(driver)
          .set({ voidedAt: sql`now()`, voidedReason: "test archive", voidedBy: userId })
          .where(eq(driver.id, partyId)),
      entry: (partyId: string) => ({
        kind: "driver_arrears",
        partyDriverId: partyId,
        amountMinor: "100",
      }),
    },
    {
      partyKind: "customer_due" as const,
      createParty: (ctx: TestContext, businessId: string) => ctx.createCustomer(businessId),
      archive: (partyId: string, userId: string) =>
        db
          .update(customer)
          .set({ voidedAt: sql`now()`, voidedReason: "test archive", voidedBy: userId })
          .where(eq(customer.id, partyId)),
      entry: (partyId: string) => ({
        kind: "customer_due",
        partyCustomerId: partyId,
        amountMinor: "100",
      }),
    },
  ])(
    "409 PARTY_ARCHIVED — a $partyKind entry names an already-archived party, refused at save (GAP-187)",
    async ({ createParty, archive, entry }) => {
      const ctx = new TestContext(db);
      const businessId = await ctx.createBusiness();
      const partyId = await createParty(ctx, businessId);
      const owner = await mintUser(db, ctx, businessId, "owner");
      await archive(partyId, owner.userId);
      const token = await signAccessToken(owner.asgardeoSub);

      const res = await putOpeningBalance(token, {
        goLiveDate: "2026-01-01",
        entries: [entry(partyId)],
      });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ code: "PARTY_ARCHIVED" });

      // Refused, not half-written: no batch, no entry, from this call.
      const getRes = await getOpeningBalance(token);
      expect(getRes.status).toBe(404);

      await ctx.cleanup();
    },
  );

  it("404 — a driver_arrears entry names a driver in another business", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    const otherDriverId = await ctx.createDriver(otherBusinessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await putOpeningBalance(token, {
      goLiveDate: "2026-01-01",
      entries: [{ kind: "driver_arrears", partyDriverId: otherDriverId, amountMinor: "100" }],
    });
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  it("404 — a cash_held entry names a user who is not a member of this business", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    const otherOwner = await mintUser(db, ctx, otherBusinessId, "owner");
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await putOpeningBalance(token, {
      goLiveDate: "2026-01-01",
      entries: [{ kind: "cash_held", partyUserId: otherOwner.userId, amountMinor: "100" }],
    });
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  it("404 — confirming before anything has ever been saved", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await commitOpeningBalance(token);
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  it("404 — reading before anything has ever been saved", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await getOpeningBalance(token);
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  it("409 — once the first accounting period has closed, this is an ordinary adjustment instead (P9/F-0.2 Alternates)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId, {
      periodStart: "2026-07-01",
      periodEnd: "2026-07-31",
    });
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    await ctx.closePeriod(periodId);

    const res = await putOpeningBalance(token, {
      goLiveDate: "2026-01-01",
      entries: [],
    });
    expect(res.status).toBe(409);
    const body: { code: string } = await res.json();
    expect(body).toMatchObject({ code: "OPENING_BALANCE_LOCKED" });

    await ctx.cleanup();
  });
});
