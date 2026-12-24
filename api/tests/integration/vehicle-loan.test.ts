import { and, eq, isNull } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { capitalContribution, expense, partnerPayout, vehicle } from "../../src/db/schema.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { request } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

const bearer = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

async function postLoan(token: string, body: unknown) {
  return request("/api/vehicle-loan", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...bearer(token).headers },
    body: JSON.stringify(body),
  });
}

async function getLoan(token: string, loanId: string) {
  return request(`/api/vehicle-loan/${loanId}`, bearer(token));
}

async function postPayment(token: string, loanId: string, body: unknown) {
  return request(`/api/vehicle-loan/${loanId}/payment`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...bearer(token).headers },
    body: JSON.stringify(body),
  });
}

async function listPayments(token: string, loanId: string) {
  return request(`/api/vehicle-loan/${loanId}/payment`, bearer(token));
}

async function postSettle(token: string, loanId: string, body: unknown) {
  return request(`/api/vehicle-loan/${loanId}/settle`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...bearer(token).headers },
    body: JSON.stringify(body),
  });
}

async function postVoidPayment(token: string, loanId: string, paymentId: string, body: unknown) {
  return request(`/api/vehicle-loan/${loanId}/payment/${paymentId}/void`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...bearer(token).headers },
    body: JSON.stringify(body),
  });
}

interface LoanBody {
  id: string;
  vehicleId: string;
  liabilityOwnerUserId: string | null;
  principalMinor: string;
  totalRepayableMinor: string;
  remainingToPayMinor: string;
  behindByMinor: string | null;
  closedOn: string | null;
}

interface PaymentBody {
  id: string;
  loanId: string;
  amountMinor: string;
  isSettlement: boolean;
  waivedMinor: string;
  voidedAt: string | null;
}

/**
 * GAP-185/F-12, UC-106..UC-108, W-68/W-69/W-70, INV-43/44/45 test matrix.
 * The golden fixtures (134,000/15,000/7,500, FL §9.1) are untouched by this
 * feature — no existing money path is changed, only new tables and a new
 * expense category — so they are not re-run here; `npm run check` covers it.
 */
describe("vehicle loans (F-12)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  it("U-2 — saves on lender + principal + total repayable + term alone", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await postLoan(token, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "1000000",
      totalRepayableMinor: "1500000",
      termMonths: 50,
      startedOn: "2026-07-05",
    });
    expect(res.status).toBe(201);
    const body: LoanBody = await res.json();
    expect(body).toMatchObject({
      vehicleId,
      principalMinor: "1000000",
      totalRepayableMinor: "1500000",
      remainingToPayMinor: "1500000",
      behindByMinor: null,
      closedOn: null,
    });
    ctx.trackCreatedVehicleLoan(body.id);

    await ctx.cleanup();
  });

  it("F-12.2/INV-43/44/45 — a payment splits proportionally, the finance share posts as an ordinary expense, principal reduces remaining-to-pay alone", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    // principal 1,000,000 : finance 500,000 == 2 : 1
    const loanRes = await postLoan(token, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "1000000",
      totalRepayableMinor: "1500000",
      termMonths: 50,
      startedOn: "2026-07-05",
    });
    const loan: LoanBody = await loanRes.json();
    ctx.trackCreatedVehicleLoan(loan.id);

    const paymentRes = await postPayment(token, loan.id, {
      amountMinor: "30000",
      paidOn: "2026-07-10",
    });
    expect(paymentRes.status).toBe(201);
    const payment: PaymentBody = await paymentRes.json();
    expect(payment).toMatchObject({ loanId: loan.id, amountMinor: "30000", isSettlement: false });

    // INV-43: the finance third (10,000) is a real expense; the principal
    // two-thirds (20,000) touches no expense/income row at all.
    const expenseRows = await db
      .select({
        amountMinor: expense.amountMinor,
        category: expense.category,
        borneBy: expense.borneBy,
        vehicleId: expense.vehicleId,
      })
      .from(expense)
      .where(eq(expense.vehicleId, vehicleId));
    expect(expenseRows).toHaveLength(1);
    expect(expenseRows[0]).toMatchObject({
      amountMinor: 10_000n,
      category: "finance",
      borneBy: "us",
      vehicleId,
    });

    const afterRes = await getLoan(token, loan.id);
    const after: LoanBody = await afterRes.json();
    expect(after.remainingToPayMinor).toBe("1470000");

    const listRes = await listPayments(token, loan.id);
    const list: PaymentBody[] = await listRes.json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: payment.id, amountMinor: "30000" });

    await ctx.cleanup();
  });

  it("F-12.2 — a payment exceeding what is left to pay is refused, naming the figure", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const loanRes = await postLoan(token, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "100000",
      totalRepayableMinor: "150000",
      termMonths: 12,
      startedOn: "2026-07-05",
    });
    const loan: LoanBody = await loanRes.json();
    ctx.trackCreatedVehicleLoan(loan.id);

    const res = await postPayment(token, loan.id, { amountMinor: "200000", paidOn: "2026-07-10" });
    expect(res.status).toBe(409);
    const body: { code: string; details?: { remainingToPayMinor?: string } } = await res.json();
    expect(body).toMatchObject({ code: "LOAN_PAYMENT_EXCEEDS_REMAINING" });
    // GAP-238 review #8: the figure travels as data, so the client can quote
    // the server's own remaining-to-pay rather than a stale copy of it.
    expect(body.details?.remainingToPayMinor).toBe("150000");

    await ctx.cleanup();
  });

  it("F-12.3/W-69 — settling below principal outstanding writes waivedMinor and no money record for the difference", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const loanRes = await postLoan(token, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "1000000",
      totalRepayableMinor: "1500000",
      termMonths: 50,
      startedOn: "2026-07-05",
    });
    const loan: LoanBody = await loanRes.json();
    ctx.trackCreatedVehicleLoan(loan.id);

    // Settlement of 400,000 against a full 1,000,000 principal outstanding
    // (no ordinary payments yet) — well below outstanding, so the whole
    // difference (600,000) is waived, and no expense/payout is written.
    const settleRes = await postSettle(token, loan.id, {
      settlementAmountMinor: "400000",
      settledOn: "2026-07-15",
    });
    expect(settleRes.status).toBe(201);
    const settlement: PaymentBody = await settleRes.json();
    expect(settlement).toMatchObject({ isSettlement: true, waivedMinor: "600000" });

    const expenseRows = await db
      .select({ id: expense.id })
      .from(expense)
      .where(eq(expense.vehicleId, vehicleId));
    expect(expenseRows).toHaveLength(0);

    const closedRes = await getLoan(token, loan.id);
    const closed: LoanBody = await closedRes.json();
    expect(closed.closedOn).toBe("2026-07-15");
    // GAP-238 review #1: a closed loan has nothing left to pay. Total
    // repayable minus live payments would read 1,100,000 here — the 600,000
    // waived plus the 500,000 of interest an early settlement never incurs.
    expect(closed.remainingToPayMinor).toBe("0");
    const listRes = await request(`/api/vehicle/${vehicleId}/loan`, bearer(token));
    const listed: LoanBody[] = await listRes.json();
    expect(listed.find((l) => l.id === loan.id)?.remainingToPayMinor).toBe("0");

    // A second payment against a closed loan is refused.
    const blockedRes = await postPayment(token, loan.id, {
      amountMinor: "1000",
      paidOn: "2026-07-20",
    });
    expect(blockedRes.status).toBe(409);
    expect(await blockedRes.json()).toMatchObject({ code: "LOAN_CLOSED" });

    // Voiding the settlement reopens the loan.
    const voidRes = await postVoidPayment(token, loan.id, settlement.id, {
      reason: "entered against the wrong loan",
    });
    expect(voidRes.status).toBe(200);
    const reopenedRes = await getLoan(token, loan.id);
    const reopened: LoanBody = await reopenedRes.json();
    expect(reopened.closedOn).toBeNull();
    expect(reopened.remainingToPayMinor).toBe("1500000");

    await ctx.cleanup();
  });

  it("F-12.3/W-69, Copilot review PR #130 — a full-forgiveness settlement (settlementAmountMinor: 0) closes the loan rather than a CHECK violation", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const loanRes = await postLoan(token, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "1000000",
      totalRepayableMinor: "1500000",
      termMonths: 50,
      startedOn: "2026-07-05",
    });
    const loan: LoanBody = await loanRes.json();
    ctx.trackCreatedVehicleLoan(loan.id);

    // The lender forgives the entire 1,000,000 outstanding — the closing
    // loan_payment row itself carries amount_minor: 0, which the ordinary
    // "amount_minor > 0" CHECK every other payment obeys would reject.
    const settleRes = await postSettle(token, loan.id, {
      settlementAmountMinor: "0",
      settledOn: "2026-07-15",
    });
    expect(settleRes.status).toBe(201);
    const settlement: PaymentBody = await settleRes.json();
    expect(settlement).toMatchObject({
      isSettlement: true,
      amountMinor: "0",
      waivedMinor: "1000000",
    });

    const closedRes = await getLoan(token, loan.id);
    const closed: LoanBody = await closedRes.json();
    expect(closed.closedOn).toBe("2026-07-15");

    await ctx.cleanup();
  });

  it("GAP-190/N1 — a settlement exceeding what is left to pay is refused, the same guard recordLoanPayment already carries", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const loanRes = await postLoan(token, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "100000",
      totalRepayableMinor: "150000",
      termMonths: 12,
      startedOn: "2026-07-05",
    });
    const loan: LoanBody = await loanRes.json();
    ctx.trackCreatedVehicleLoan(loan.id);

    // 150,000 total repayable, nothing paid yet — a 200,000 settlement would
    // leave financeMinor computed past the loan's own finance total, with
    // nothing in the schema to catch it (0032's CHECK only compares
    // total_repayable to principal, not to any one payment).
    const res = await postSettle(token, loan.id, {
      settlementAmountMinor: "200000",
      settledOn: "2026-07-10",
    });
    expect(res.status).toBe(409);
    const body: { code: string } = await res.json();
    expect(body).toMatchObject({ code: "LOAN_PAYMENT_EXCEEDS_REMAINING" });

    const stillOpenRes = await getLoan(token, loan.id);
    const stillOpen: LoanBody = await stillOpenRes.json();
    expect(stillOpen.closedOn).toBeNull();

    await ctx.cleanup();
  });

  it("GAP-190/N4 — replacesId is validated against the loan it targets, the same three checks every other W-50 table's own replacesId gets", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    // Explicit registrations — createVehicle's own default derives from a
    // UUIDv7 prefix, which two calls this close together can collide on.
    const vehicleId = await ctx.createVehicle(businessId, { registration: "GAP190-N4-A" });
    const otherVehicleId = await ctx.createVehicle(businessId, { registration: "GAP190-N4-B" });
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const loanRes = await postLoan(token, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "100000",
      totalRepayableMinor: "150000",
      termMonths: 12,
      startedOn: "2026-07-05",
    });
    const loan: LoanBody = await loanRes.json();
    ctx.trackCreatedVehicleLoan(loan.id);

    const otherLoanRes = await postLoan(token, {
      vehicleId: otherVehicleId,
      lender: "Peoples Leasing",
      principalMinor: "100000",
      totalRepayableMinor: "150000",
      termMonths: 12,
      startedOn: "2026-07-05",
    });
    const otherLoan: LoanBody = await otherLoanRes.json();
    ctx.trackCreatedVehicleLoan(otherLoan.id);

    const liveRes = await postPayment(token, loan.id, {
      amountMinor: "10000",
      paidOn: "2026-07-10",
    });
    const live: PaymentBody = await liveRes.json();

    const notVoidedRes = await postPayment(token, loan.id, {
      amountMinor: "10000",
      paidOn: "2026-07-11",
      replacesId: live.id,
    });
    expect(notVoidedRes.status).toBe(409);
    expect(await notVoidedRes.json()).toMatchObject({ code: "REPLACES_TARGET_NOT_VOIDED" });

    await postVoidPayment(token, loan.id, live.id, { reason: "entered wrong amount" });

    const otherLoanPaymentRes = await postPayment(token, otherLoan.id, {
      amountMinor: "10000",
      paidOn: "2026-07-10",
    });
    const otherLoanPayment: PaymentBody = await otherLoanPaymentRes.json();
    await postVoidPayment(token, otherLoan.id, otherLoanPayment.id, { reason: "wrong loan" });

    const wrongLoanRes = await postPayment(token, loan.id, {
      amountMinor: "10000",
      paidOn: "2026-07-12",
      replacesId: otherLoanPayment.id,
    });
    expect(wrongLoanRes.status).toBe(400);

    const correctedRes = await postPayment(token, loan.id, {
      amountMinor: "10000",
      paidOn: "2026-07-13",
      replacesId: live.id,
    });
    expect(correctedRes.status).toBe(201);

    // 0033's own partial unique index: a second replacement naming the same
    // voided payment is refused, not silently accepted alongside the first.
    const secondReplacementRes = await postPayment(token, loan.id, {
      amountMinor: "5000",
      paidOn: "2026-07-14",
      replacesId: live.id,
    });
    expect(secondReplacementRes.status).toBe(409);
    expect(await secondReplacementRes.json()).toMatchObject({
      code: "REPLACES_TARGET_ALREADY_REPLACED",
    });

    await ctx.cleanup();
  });

  it("F-12.1/W-52 — a down payment writes exactly one capital_contribution, by the named owner", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await postLoan(token, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "1000000",
      totalRepayableMinor: "1500000",
      termMonths: 50,
      downPaymentMinor: "2000000",
      downPaymentByUserId: owner.userId,
      purchaseCostMinor: "3000000",
      startedOn: "2026-07-05",
    });
    expect(res.status).toBe(201);
    const loan: LoanBody = await res.json();
    ctx.trackCreatedVehicleLoan(loan.id);

    const contributions = await db
      .select({
        id: capitalContribution.id,
        amountMinor: capitalContribution.amountMinor,
        userId: capitalContribution.userId,
      })
      .from(capitalContribution)
      .where(eq(capitalContribution.vehicleId, vehicleId));
    expect(contributions).toHaveLength(1);
    expect(contributions[0]).toMatchObject({ amountMinor: 2_000_000n, userId: owner.userId });
    ctx.trackCreatedCapitalContribution(contributions[0]!.id);

    const vehicleRows = await db
      .select({ purchaseCostMinor: vehicle.purchaseCostMinor })
      .from(vehicle)
      .where(eq(vehicle.id, vehicleId));
    expect(vehicleRows[0]?.purchaseCostMinor).toBe(3_000_000n);

    await ctx.cleanup();
  });

  it("F-12.1/UC-107 — a named-owner liability writes a loan_on_behalf payout instead of an expense", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const loanRes = await postLoan(token, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "1000000",
      totalRepayableMinor: "1500000",
      termMonths: 50,
      liabilityOwnerUserId: owner.userId,
      startedOn: "2026-07-05",
    });
    const loan: LoanBody = await loanRes.json();
    ctx.trackCreatedVehicleLoan(loan.id);
    expect(loan.liabilityOwnerUserId).toBe(owner.userId);

    const paymentRes = await postPayment(token, loan.id, {
      amountMinor: "30000",
      paidOn: "2026-07-10",
    });
    expect(paymentRes.status).toBe(201);

    const expenseRows = await db
      .select({ id: expense.id })
      .from(expense)
      .where(eq(expense.vehicleId, vehicleId));
    expect(expenseRows).toHaveLength(0);

    const payoutRows = await db
      .select({
        amountMinor: partnerPayout.amountMinor,
        kind: partnerPayout.kind,
        userId: partnerPayout.userId,
      })
      .from(partnerPayout)
      .where(eq(partnerPayout.userId, owner.userId));
    expect(payoutRows).toHaveLength(1);
    // The whole payment (30,000) is a drawing against his own debt — never
    // just the finance third — per the design's own "Liability owner" table.
    expect(payoutRows[0]).toMatchObject({
      amountMinor: 30_000n,
      kind: "loan_on_behalf",
      userId: owner.userId,
    });

    await ctx.cleanup();
  });

  it("GAP-238 review #5/INV-36 — an ordinary payment on a closed loan cannot be voided until the closing payment is", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const loanRes = await postLoan(token, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "1000000",
      totalRepayableMinor: "1500000",
      termMonths: 50,
      startedOn: "2026-07-05",
    });
    const loan: LoanBody = await loanRes.json();
    ctx.trackCreatedVehicleLoan(loan.id);

    const paymentRes = await postPayment(token, loan.id, {
      amountMinor: "30000",
      paidOn: "2026-07-10",
    });
    const ordinary: PaymentBody = await paymentRes.json();
    const settleRes = await postSettle(token, loan.id, {
      settlementAmountMinor: "900000",
      settledOn: "2026-07-15",
    });
    const settlement: PaymentBody = await settleRes.json();

    const blocked = await postVoidPayment(token, loan.id, ordinary.id, { reason: "typo" });
    expect(blocked.status).toBe(409);
    const body: { code: string; details?: { blocking?: Array<{ kind: string; id: string }> } } =
      await blocked.json();
    expect(body.code).toBe("VOID_BLOCKED");
    expect(body.details?.blocking).toEqual([{ kind: "loan_payment", id: settlement.id }]);

    const rows: PaymentBody[] = await (await listPayments(token, loan.id)).json();
    expect(rows.find((p) => p.id === ordinary.id)?.voidedAt).toBeNull();

    // Undone in the order it was done: the closing payment first, then the
    // ordinary one is free to go.
    expect((await postVoidPayment(token, loan.id, settlement.id, { reason: "x" })).status).toBe(
      200,
    );
    expect((await postVoidPayment(token, loan.id, ordinary.id, { reason: "typo" })).status).toBe(
      200,
    );

    await ctx.cleanup();
  });

  // GAP-238 review 3/A, INV-45. Each schedule once drifted under a
  // per-payment split: the first two by ±1 cent, the reviewer's
  // equal-instalment pair by 20 and 16 cents.
  const paidToTermSchedules: Array<{ principal: string; total: string; amounts: string[] }> = [
    { principal: "1000000", total: "1500000", amounts: ["500000", "500000", "500000"] },
    { principal: "1000000", total: "1500000", amounts: ["100", "100", "1499800"] },
    {
      principal: "350000000",
      total: "462000000",
      amounts: Array<string>(60).fill("7700000"),
    },
    {
      principal: "100000000",
      total: "150000000",
      amounts: Array<string>(48).fill("3125000"),
    },
  ];

  it.each(paidToTermSchedules)(
    "GAP-238 review 3/A, INV-45 — $amounts.length payments on $principal/$total: principal parts sum to the amount borrowed, interest to the finance total, and the Rs 0 close is a date record only",
    async (schedule) => {
      const ctx = new TestContext(db);
      const businessId = await ctx.createBusiness();
      await ctx.createOpenPeriod(businessId);
      const v = await ctx.createVehicle(businessId);
      const owner = await mintUser(db, ctx, businessId, "owner");
      const token = await signAccessToken(owner.asgardeoSub);
      const label = `${String(schedule.amounts.length)} payments on ${schedule.principal}/${schedule.total}`;

      const loan: LoanBody = await (
        await postLoan(token, {
          vehicleId: v,
          lender: "Peoples Leasing",
          principalMinor: schedule.principal,
          totalRepayableMinor: schedule.total,
          termMonths: schedule.amounts.length,
          startedOn: "2026-07-05",
        })
      ).json();
      ctx.trackCreatedVehicleLoan(loan.id);
      for (const amountMinor of schedule.amounts) {
        const res = await postPayment(token, loan.id, { amountMinor, paidOn: "2026-07-10" });
        expect(res.status, label).toBe(201);
      }
      const paidOff: LoanBody = await (await getLoan(token, loan.id)).json();
      expect(paidOff.remainingToPayMinor, label).toBe("0");

      // Every interest share the instalments recorded, against the loan's own
      // finance total — exact, not "within a few cents".
      const interest = await db
        .select({ amountMinor: expense.amountMinor })
        .from(expense)
        .where(eq(expense.vehicleId, v));
      const interestTotal = interest.reduce((sum, e) => sum + e.amountMinor, 0n);
      expect(interestTotal, label).toBe(BigInt(schedule.total) - BigInt(schedule.principal));
      expect(
        interest.every((e) => e.amountMinor > 0n),
        label,
      ).toBe(true);

      const settleRes = await postSettle(token, loan.id, {
        settlementAmountMinor: "0",
        settledOn: "2026-07-15",
        expectedRemainingMinor: "0",
      });
      expect(settleRes.status, label).toBe(201);
      const closing: PaymentBody = await settleRes.json();
      expect(closing, label).toMatchObject({
        isSettlement: true,
        amountMinor: "0",
        waivedMinor: "0",
      });
      const after = await db
        .select({ amountMinor: expense.amountMinor })
        .from(expense)
        .where(eq(expense.vehicleId, v));
      expect(after, label).toHaveLength(interest.length);
      await ctx.cleanup();
    },
    // Up to 60 sequential payments against the shared live test database.
    300_000,
  );

  it("GAP-238 review 3/B — closing a loan shown as paid in full is refused once a payment has been voided meanwhile, and nothing is written", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const loan: LoanBody = await (
      await postLoan(token, {
        vehicleId,
        lender: "Peoples Leasing",
        principalMinor: "1000000",
        totalRepayableMinor: "1500000",
        termMonths: 3,
        startedOn: "2026-07-05",
      })
    ).json();
    ctx.trackCreatedVehicleLoan(loan.id);
    const instalments: PaymentBody[] = [];
    for (let i = 0; i < 3; i++) {
      instalments.push(
        await (
          await postPayment(token, loan.id, { amountMinor: "500000", paidOn: "2026-07-10" })
        ).json(),
      );
    }
    // Another device voids one instalment after this one read "paid in full".
    expect(
      (await postVoidPayment(token, loan.id, instalments[1]!.id, { reason: "entered twice" }))
        .status,
    ).toBe(200);
    const expensesBefore = await db
      .select({ id: expense.id })
      .from(expense)
      .where(eq(expense.vehicleId, vehicleId));

    const refused = await postSettle(token, loan.id, {
      settlementAmountMinor: "0",
      settledOn: "2026-07-15",
      expectedRemainingMinor: "0",
    });
    expect(refused.status).toBe(409);
    const body: { code: string; details?: { remainingToPayMinor?: string } } = await refused.json();
    expect(body.code).toBe("LOAN_REMAINING_CHANGED");
    expect(body.details?.remainingToPayMinor).toBe("500000");

    // Nothing written: still open, no closing payment, no new money record.
    const still: LoanBody = await (await getLoan(token, loan.id)).json();
    expect(still.closedOn).toBeNull();
    expect(still.remainingToPayMinor).toBe("500000");
    const rows: PaymentBody[] = await (await listPayments(token, loan.id)).json();
    expect(rows.some((p) => p.isSettlement)).toBe(false);
    const expensesAfter = await db
      .select({ id: expense.id })
      .from(expense)
      .where(eq(expense.vehicleId, vehicleId));
    expect(expensesAfter).toHaveLength(expensesBefore.length);

    // Stated truthfully, the same settlement goes through.
    const ok = await postSettle(token, loan.id, {
      settlementAmountMinor: "500000",
      settledOn: "2026-07-15",
      expectedRemainingMinor: "500000",
    });
    expect(ok.status).toBe(201);
    expect(await ok.json()).toMatchObject({ isSettlement: true, waivedMinor: "0" });

    await ctx.cleanup();
  }, 60_000);

  it("GAP-238 review #11 — a term beyond the schema's ceiling is a validation refusal, never an overflow", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await postLoan(token, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "100000",
      totalRepayableMinor: "150000",
      termMonths: 99999999999,
      startedOn: "2026-07-05",
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION_ERROR" });

    await ctx.cleanup();
  });

  it("GAP-238 review #6 — a down payment dated in a closed month, or before the first month, is recorded as a late fact, not refused", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const july = await ctx.createOpenPeriod(businessId);
    await ctx.closePeriod(july);
    const august = await ctx.createOpenPeriod(businessId, {
      periodStart: "2026-08-01",
      periodEnd: "2026-08-31",
    });
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    for (const startedOn of ["2026-07-05", "2024-01-10"]) {
      const res = await postLoan(token, {
        vehicleId,
        lender: `Peoples Leasing ${startedOn}`,
        principalMinor: "1000000",
        totalRepayableMinor: "1500000",
        termMonths: 50,
        downPaymentMinor: "200000",
        downPaymentByUserId: owner.userId,
        startedOn,
      });
      expect(res.status, startedOn).toBe(201);
      const loan: LoanBody = await res.json();
      ctx.trackCreatedVehicleLoan(loan.id);
    }

    const contributions = await db
      .select({
        id: capitalContribution.id,
        postedPeriodId: capitalContribution.postedPeriodId,
        belongsToPeriodId: capitalContribution.belongsToPeriodId,
        contributedOn: capitalContribution.contributedOn,
      })
      .from(capitalContribution)
      .where(eq(capitalContribution.vehicleId, vehicleId));
    for (const row of contributions) ctx.trackCreatedCapitalContribution(row.id);
    expect(contributions).toHaveLength(2);
    for (const row of contributions) expect(row.postedPeriodId).toBe(august);
    expect(contributions.find((r) => r.contributedOn === "2026-07-05")?.belongsToPeriodId).toBe(
      july,
    );
    expect(
      contributions.find((r) => r.contributedOn === "2024-01-10")?.belongsToPeriodId,
    ).toBeNull();

    await ctx.cleanup();
  });

  it("W-49 — a linked driver gets 403 on every loan route", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const ownerToken = await signAccessToken(owner.asgardeoSub);
    const linked = await mintLinkedDriver(db, ctx, driverId);
    const driverToken = await signAccessToken(linked.asgardeoSub);

    const loan: LoanBody = await (
      await postLoan(ownerToken, {
        vehicleId,
        lender: "Peoples Leasing",
        principalMinor: "100000",
        totalRepayableMinor: "150000",
        termMonths: 12,
        startedOn: "2026-07-05",
      })
    ).json();
    ctx.trackCreatedVehicleLoan(loan.id);
    const payment: PaymentBody = await (
      await postPayment(ownerToken, loan.id, { amountMinor: "10000", paidOn: "2026-07-10" })
    ).json();

    const responses = await Promise.all([
      request(`/api/vehicle/${vehicleId}/loan`, bearer(driverToken)),
      getLoan(driverToken, loan.id),
      listPayments(driverToken, loan.id),
      postPayment(driverToken, loan.id, { amountMinor: "10000", paidOn: "2026-07-10" }),
      postSettle(driverToken, loan.id, { settlementAmountMinor: "1000", settledOn: "2026-07-10" }),
      postVoidPayment(driverToken, loan.id, payment.id, { reason: "x" }),
      postLoan(driverToken, {
        vehicleId,
        lender: "x",
        principalMinor: "100",
        totalRepayableMinor: "100",
        termMonths: 1,
        startedOn: "2026-07-05",
      }),
    ]);
    expect(responses.map((r) => r.status)).toEqual([403, 403, 403, 403, 403, 403, 403]);

    await ctx.cleanup();
  });

  it("404 — voiding another business's loan payment", async () => {
    const ctxA = new TestContext(db);
    const businessA = await ctxA.createBusiness();
    await ctxA.createOpenPeriod(businessA);
    const vehicleA = await ctxA.createVehicle(businessA);
    const ownerA = await mintUser(db, ctxA, businessA, "owner");
    const tokenA = await signAccessToken(ownerA.asgardeoSub);
    const loan: LoanBody = await (
      await postLoan(tokenA, {
        vehicleId: vehicleA,
        lender: "Peoples Leasing",
        principalMinor: "100000",
        totalRepayableMinor: "150000",
        termMonths: 12,
        startedOn: "2026-07-05",
      })
    ).json();
    ctxA.trackCreatedVehicleLoan(loan.id);
    const payment: PaymentBody = await (
      await postPayment(tokenA, loan.id, { amountMinor: "10000", paidOn: "2026-07-10" })
    ).json();

    const ctxB = new TestContext(db);
    const businessB = await ctxB.createBusiness();
    await ctxB.createOpenPeriod(businessB);
    const ownerB = await mintUser(db, ctxB, businessB, "owner");
    const tokenB = await signAccessToken(ownerB.asgardeoSub);

    const res = await postVoidPayment(tokenB, loan.id, payment.id, { reason: "x" });
    expect(res.status).toBe(404);

    await ctxA.cleanup();
    await ctxB.cleanup();
  });

  it("GAP-238 review #9 — a loan payment made in an owner's name cannot be voided from the payouts list", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const loan: LoanBody = await (
      await postLoan(token, {
        vehicleId,
        lender: "Peoples Leasing",
        principalMinor: "1000000",
        totalRepayableMinor: "1500000",
        termMonths: 50,
        liabilityOwnerUserId: owner.userId,
        startedOn: "2026-07-05",
      })
    ).json();
    ctx.trackCreatedVehicleLoan(loan.id);
    const payment: PaymentBody = await (
      await postPayment(token, loan.id, { amountMinor: "30000", paidOn: "2026-07-10" })
    ).json();
    const [payout] = await db
      .select({ id: partnerPayout.id })
      .from(partnerPayout)
      .where(eq(partnerPayout.userId, owner.userId));

    const res = await request(`/api/partner-payout/${payout!.id}/void`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...bearer(token).headers },
      body: JSON.stringify({ reason: "wrong" }),
    });
    expect(res.status).toBe(409);
    const body: { code: string; details?: { blocking?: Array<{ kind: string; id: string }> } } =
      await res.json();
    expect(body.code).toBe("VOID_BLOCKED");
    expect(body.details?.blocking).toEqual([{ kind: "loan_payment", id: payment.id }]);

    const [still] = await db
      .select({ voidedAt: partnerPayout.voidedAt })
      .from(partnerPayout)
      .where(eq(partnerPayout.id, payout!.id));
    expect(still?.voidedAt).toBeNull();

    await ctx.cleanup();
  });

  it("404 — a loan belonging to another business", async () => {
    const ctxA = new TestContext(db);
    const businessA = await ctxA.createBusiness();
    await ctxA.createOpenPeriod(businessA);
    const vehicleA = await ctxA.createVehicle(businessA);
    const ownerA = await mintUser(db, ctxA, businessA, "owner");
    const tokenA = await signAccessToken(ownerA.asgardeoSub);

    const loanRes = await postLoan(tokenA, {
      vehicleId: vehicleA,
      lender: "Peoples Leasing",
      principalMinor: "100000",
      totalRepayableMinor: "150000",
      termMonths: 12,
      startedOn: "2026-07-05",
    });
    const loan: LoanBody = await loanRes.json();
    ctxA.trackCreatedVehicleLoan(loan.id);

    const ctxB = new TestContext(db);
    const businessB = await ctxB.createBusiness();
    const ownerB = await mintUser(db, ctxB, businessB, "owner");
    const tokenB = await signAccessToken(ownerB.asgardeoSub);

    const res = await getLoan(tokenB, loan.id);
    expect(res.status).toBe(404);

    await ctxA.cleanup();
    await ctxB.cleanup();
  });

  it("GAP-238 review 4/3 — 404 settling another business's loan, with or without expectedRemainingMinor, and no figure leaks", async () => {
    const ctxA = new TestContext(db);
    const businessA = await ctxA.createBusiness();
    await ctxA.createOpenPeriod(businessA);
    const vehicleA = await ctxA.createVehicle(businessA);
    const ownerA = await mintUser(db, ctxA, businessA, "owner");
    const tokenA = await signAccessToken(ownerA.asgardeoSub);
    const loan: LoanBody = await (
      await postLoan(tokenA, {
        vehicleId: vehicleA,
        lender: "Peoples Leasing",
        principalMinor: "100000",
        totalRepayableMinor: "150000",
        termMonths: 12,
        startedOn: "2026-07-05",
      })
    ).json();
    ctxA.trackCreatedVehicleLoan(loan.id);

    const ctxB = new TestContext(db);
    const businessB = await ctxB.createBusiness();
    await ctxB.createOpenPeriod(businessB);
    const ownerB = await mintUser(db, ctxB, businessB, "owner");
    const tokenB = await signAccessToken(ownerB.asgardeoSub);

    // A wrong premise ("0") would earn LOAN_REMAINING_CHANGED and the real
    // figure in business A — business B must learn neither.
    for (const premise of [
      {},
      { expectedRemainingMinor: "0" },
      { expectedRemainingMinor: "150000" },
    ]) {
      const res = await postSettle(tokenB, loan.id, {
        settlementAmountMinor: "0",
        settledOn: "2026-07-15",
        ...premise,
      });
      expect(res.status, JSON.stringify(premise)).toBe(404);
      const text = await res.text();
      expect(text, JSON.stringify(premise)).not.toContain("150000");
      expect(text, JSON.stringify(premise)).not.toContain("remainingToPayMinor");
      expect(text, JSON.stringify(premise)).not.toContain("LOAN_REMAINING_CHANGED");
    }

    const still: LoanBody = await (await getLoan(tokenA, loan.id)).json();
    expect(still.closedOn).toBeNull();
    const rows: PaymentBody[] = await (await listPayments(tokenA, loan.id)).json();
    expect(rows).toHaveLength(0);

    await ctxA.cleanup();
    await ctxB.cleanup();
  });

  it("GAP-238 review 4/3, FL INV-45 — the documented residual: voiding an earlier payment leaves the loan's recorded interest one cent short, permanently; the Rs 0 close still waives nothing", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const loan: LoanBody = await (
      await postLoan(token, {
        vehicleId,
        lender: "Peoples Leasing",
        principalMinor: "1000000",
        totalRepayableMinor: "1500000",
        termMonths: 4,
        startedOn: "2026-07-05",
      })
    ).json();
    ctx.trackCreatedVehicleLoan(loan.id);

    const paid: PaymentBody[] = [];
    for (const amountMinor of ["100000", "100000", "500000"]) {
      paid.push(
        await (await postPayment(token, loan.id, { amountMinor, paidOn: "2026-07-10" })).json(),
      );
    }
    // The second payment was recorded on top of the first; the third on top
    // of both. Voiding the second leaves the third's interest split against a
    // running total that no longer stands — and posted records stay (INV-21).
    expect(
      (await postVoidPayment(token, loan.id, paid[1]!.id, { reason: "entered twice" })).status,
    ).toBe(200);
    expect(
      (await postPayment(token, loan.id, { amountMinor: "900000", paidOn: "2026-07-12" })).status,
    ).toBe(201);
    const paidOff: LoanBody = await (await getLoan(token, loan.id)).json();
    expect(paidOff.remainingToPayMinor).toBe("0");

    const liveInterest = async () =>
      (
        await db
          .select({ amountMinor: expense.amountMinor })
          .from(expense)
          .where(and(eq(expense.vehicleId, vehicleId), isNull(expense.voidedAt)))
      ).reduce((sum, e) => sum + e.amountMinor, 0n);
    // 33,333 + 166,666 + 300,000 — one cent under the 500,000 finance total.
    expect(await liveInterest()).toBe(499_999n);

    const closing: PaymentBody = await (
      await postSettle(token, loan.id, {
        settlementAmountMinor: "0",
        settledOn: "2026-07-15",
        expectedRemainingMinor: "0",
      })
    ).json();
    expect(closing).toMatchObject({ isSettlement: true, amountMinor: "0", waivedMinor: "0" });
    expect(await liveInterest()).toBe(499_999n);

    await ctx.cleanup();
  }, 60_000);

  it("404 — voiding a payment through a different loan's own URL, Gitar review PR #130 (a payment that exists but under the wrong loan is indistinguishable from one that doesn't)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const loanARes = await postLoan(token, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "100000",
      totalRepayableMinor: "150000",
      termMonths: 12,
      startedOn: "2026-07-05",
    });
    const loanA: LoanBody = await loanARes.json();
    ctx.trackCreatedVehicleLoan(loanA.id);

    const loanBRes = await postLoan(token, {
      vehicleId,
      lender: "Commercial Leasing",
      principalMinor: "50000",
      totalRepayableMinor: "75000",
      termMonths: 12,
      startedOn: "2026-07-05",
    });
    const loanB: LoanBody = await loanBRes.json();
    ctx.trackCreatedVehicleLoan(loanB.id);

    const paymentRes = await postPayment(token, loanA.id, {
      amountMinor: "10000",
      paidOn: "2026-07-10",
    });
    const payment: PaymentBody = await paymentRes.json();

    // Real payment id, real loan id — just the wrong pairing.
    const res = await postVoidPayment(token, loanB.id, payment.id, { reason: "wrong loan" });
    expect(res.status).toBe(404);

    const stillLive = await listPayments(token, loanA.id);
    const stillLiveBody: PaymentBody[] = await stillLive.json();
    expect(stillLiveBody.find((p) => p.id === payment.id)?.voidedAt).toBeNull();

    await ctx.cleanup();
  });

  it("403 — a manager cannot record a vehicle loan (manageVehicleLoans is owners only)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const manager = await mintUser(db, ctx, businessId, "manager");
    const token = await signAccessToken(manager.asgardeoSub);

    const res = await postLoan(token, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "100000",
      totalRepayableMinor: "150000",
      termMonths: 12,
      startedOn: "2026-07-05",
    });
    expect(res.status).toBe(403);

    await ctx.cleanup();
  });

  it("F-12.2 — a manager can record a payment, and PERIOD_CLOSED is refused with no open period", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const manager = await mintUser(db, ctx, businessId, "manager");
    const ownerToken = await signAccessToken(owner.asgardeoSub);
    const managerToken = await signAccessToken(manager.asgardeoSub);

    const loanRes = await postLoan(ownerToken, {
      vehicleId,
      lender: "Peoples Leasing",
      principalMinor: "100000",
      totalRepayableMinor: "150000",
      termMonths: 12,
      startedOn: "2026-07-05",
    });
    const loan: LoanBody = await loanRes.json();
    ctx.trackCreatedVehicleLoan(loan.id);

    await ctx.closePeriod(periodId);

    const res = await postPayment(managerToken, loan.id, {
      amountMinor: "10000",
      paidOn: "2026-07-10",
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "PERIOD_CLOSED" });

    await ctx.cleanup();
  });
});
