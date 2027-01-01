import { newId, type BusinessDate, type Minor } from "@fleetsettle/shared";
import type {
  IncidentDetailResponse,
  InsuranceClaimResponse,
  PartnerSummaryResponse,
  UtilisationResponse,
} from "@fleetsettle/shared/schemas";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer, type Writer } from "../../src/db/client.js";
import { incidentRecovery, insuranceClaim, ownershipShare } from "../../src/db/schema.js";
import {
  settleInsuranceClaim,
  submitInsuranceClaim,
  voidIncidentRecovery,
} from "../../src/domain/incident.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { bearer, post, request } from "../support/client.js";
import { outcome, somebodyWaits } from "../support/concurrency.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-393. Voiding the insurer's recovery takes the claim submitted with it
 * (INV-36), but nothing said so to the readers of `insurance_claim`: the
 * incident went on showing the voided claim, it could still be settled, and
 * every report added it to the claim that replaced it.
 */
const db = writer(TEST_DATABASE_URL);
const ctx = new TestContext(db);
afterAll(async () => {
  await ctx.cleanup();
  await db.$client.end();
}, 120_000);

const DAY = "2026-07-10";
const REASON = "claimed for the wrong amount";

async function setup() {
  const businessId = await ctx.createBusiness();
  const periodId = await ctx.createOpenPeriod(businessId);
  const vehicleId = await ctx.createVehicle(businessId, { registration: "CLM-393" });
  // In both STAFF and OWNERS, so one token records the claim and reads the reports.
  const { userId, asgardeoSub } = await mintUser(db, ctx, businessId, "owner_manager");
  const shareId = newId();
  await db
    .insert(ownershipShare)
    .values({ id: shareId, vehicleId, userId, shareBp: 10_000, effectiveFrom: "2026-01-01" });
  ctx.trackCreatedOwnershipShares([shareId]);
  const token = await signAccessToken(asgardeoSub);
  const leaseId = await ctx.createLease(
    businessId,
    vehicleId,
    await ctx.createCustomer(businessId),
  );
  const opened = await post("/api/incident", token, {
    vehicleId,
    leaseId,
    occurredOn: "2026-07-08",
  });
  expect(opened.status).toBe(201);
  const { id: incidentId }: { id: string } = await opened.json();
  ctx.trackCreatedIncident(incidentId);
  return { businessId, periodId, vehicleId, userId, token, incidentId };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const submit = (f: Setup, claimedAmountMinor: string, excessBorneMinor: string) =>
  post(`/api/incident/${f.incidentId}/insurance-claim`, f.token, {
    claimedAmountMinor,
    excessBorneMinor,
    claimedOn: "2026-07-09",
  });

async function claimOf(f: Setup, claimed: string, excess: string): Promise<string> {
  const res = await submit(f, claimed, excess);
  expect(res.status).toBe(201);
  const { id }: InsuranceClaimResponse = await res.json();
  return id;
}

const settle = (f: Setup, claimId: string, receivedAmountMinor: string, status?: "rejected") =>
  post(`/api/incident/${f.incidentId}/insurance-claim/${claimId}/settle`, f.token, {
    receivedAmountMinor,
    receivedOn: DAY,
    ...(status !== undefined ? { status } : {}),
  });

async function liveRecoveryId(f: Setup): Promise<string> {
  const rows = await db
    .select({ id: incidentRecovery.id })
    .from(incidentRecovery)
    .where(
      and(
        eq(incidentRecovery.incidentId, f.incidentId),
        eq(incidentRecovery.source, "insurer"),
        isNull(incidentRecovery.voidedAt),
      ),
    );
  if (rows.length !== 1 || rows[0] === undefined) throw new Error("expected one live recovery");
  return rows[0].id;
}

/** Rs 200 agreed with the customer, which is income of July whether or not it has been paid. */
async function contributionOf(f: Setup): Promise<string> {
  const res = await post(`/api/incident/${f.incidentId}/customer-contribution`, f.token, {
    agreedAmountMinor: "20000",
    agreedOn: DAY,
  });
  expect(res.status).toBe(201);
  const { id }: { id: string } = await res.json();
  return id;
}

/** What settling a claim that is not live used to write, and old rows can still hold. */
const putMoneyOn = (f: Setup, claimId: string, receivedAmountMinor: bigint) =>
  db
    .update(insuranceClaim)
    .set({
      status: "settled",
      receivedAmountMinor,
      receivedOn: DAY,
      receivedPeriodId: f.periodId,
    })
    .where(eq(insuranceClaim.id, claimId));

const receive = (f: Setup, recoveryId: string, receivedAmountMinor: string) =>
  post(`/api/incident/${f.incidentId}/recovery/${recoveryId}/receive`, f.token, {
    receivedAmountMinor,
    receivedOn: DAY,
  });

const voidRecovery = (f: Setup, recoveryId: string) =>
  post(`/api/incident/${f.incidentId}/recovery/${recoveryId}/void`, f.token, { reason: REASON });

async function voidLiveRecovery(f: Setup): Promise<void> {
  expect((await voidRecovery(f, await liveRecoveryId(f))).status).toBe(200);
}

async function read<T>(f: Setup, path: string): Promise<T> {
  const res = await request(path, bearer(f.token));
  expect(res.status).toBe(200);
  const body: T = await res.json();
  return body;
}
const incidentOf = (f: Setup) => read<IncidentDetailResponse>(f, `/api/incident/${f.incidentId}`);

/** Every figure a settled claim reaches, each read through its own endpoint. */
async function incomeEverywhere(f: Setup) {
  const month = await read<{ vehicles: { earnedMinor: string }[] }>(
    f,
    `/api/reports/vehicle-month?periodId=${f.periodId}`,
  );
  const year = await read<{ vehicles: { earnedMinor: string }[] }>(
    f,
    "/api/reports/vehicle-year?from=2026-01-01&to=2026-12-31",
  );
  const used = await read<UtilisationResponse>(
    f,
    `/api/reports/utilisation?vehicleId=${f.vehicleId}&from=${DAY}&to=${DAY}`,
  );
  const partner = await read<PartnerSummaryResponse>(f, `/api/partner/${f.userId}`);
  const csv = await request("/api/reports/export?from=2026-01-01&to=2026-12-31", bearer(f.token));
  return {
    month: month.vehicles.map((v) => v.earnedMinor),
    year: year.vehicles.map((v) => v.earnedMinor),
    perAvailableDay: used.revenuePerAvailableDayMinor,
    partnerThisMonth: partner.earned.profitShareMinor,
    partnerAllTime: partner.balanceMinor,
    exported: (await csv.text()).split("\r\n").filter((line) => line.includes("settlement")),
  };
}

describe("a claim whose recovery was voided is not live (GAP-393)", () => {
  it("is replaced: the incident shows the new claim, and only the new one is income", async () => {
    const f = await setup();
    const wrong = await claimOf(f, "75000", "15000");
    await voidLiveRecovery(f);
    const right = await claimOf(f, "40000", "0");

    expect((await incidentOf(f)).insuranceClaim).toMatchObject({
      id: right,
      claimedAmountMinor: "40000",
      status: "submitted",
    });

    const refused = await settle(f, wrong, "40000");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: "INCIDENT_RECOVERY_ALREADY_VOIDED" });
    // Refused means nothing moved, on either claim or on the live recovery.
    expect((await incidentOf(f)).bottomLine).toMatchObject({
      totalRecoveredMinor: "0",
      pendingRecoveryMinor: "40000",
    });

    expect((await settle(f, right, "40000")).status).toBe(200);
    expect((await incidentOf(f)).insuranceClaim).toMatchObject({ id: right, status: "settled" });
    expect((await incidentOf(f)).bottomLine).toMatchObject({
      totalRecoveredMinor: "40000",
      pendingRecoveryMinor: "0",
    });
    expect(await incomeEverywhere(f)).toEqual({
      month: ["40000"],
      year: ["40000"],
      perAvailableDay: "40000",
      partnerThisMonth: "40000",
      partnerAllTime: "40000",
      exported: [`${DAY},CLM-393,Insurance settlement,In,400.00,`],
    });
  });

  it("voided and not replaced: the incident shows no claim, keeps the void in its history, and takes a new one", async () => {
    const f = await setup();
    const wrong = await claimOf(f, "75000", "15000");
    await voidLiveRecovery(f);

    const incident = await incidentOf(f);
    // What the screen reads to decide whether to offer "Submit insurance claim".
    expect(incident.insuranceClaim).toBeNull();
    expect(incident.recoveries).toMatchObject([
      { source: "insurer", agreedAmountMinor: "60000", voidedReason: REASON },
    ]);
    expect((await settle(f, wrong, "60000")).status).toBe(409);
    expect((await submit(f, "40000", "0")).status).toBe(201);
  });

  it("rows already settled twice before this fix are counted once, with nothing to migrate", async () => {
    const f = await setup();
    const wrong = await claimOf(f, "75000", "15000");
    await voidLiveRecovery(f);
    const right = await claimOf(f, "40000", "0");
    expect((await settle(f, right, "40000")).status).toBe(200);
    await putMoneyOn(f, wrong, 40_000n);

    expect(await incomeEverywhere(f)).toEqual({
      month: ["40000"],
      year: ["40000"],
      perAvailableDay: "40000",
      partnerThisMonth: "40000",
      partnerAllTime: "40000",
      exported: [`${DAY},CLM-393,Insurance settlement,In,400.00,`],
    });
  });

  it("a live customer contribution does not keep a voided claim alive", async () => {
    const f = await setup();
    const wrong = await claimOf(f, "75000", "15000");
    await contributionOf(f);
    await voidLiveRecovery(f);
    await putMoneyOn(f, wrong, 60_000n);

    expect((await incidentOf(f)).insuranceClaim).toBeNull();
    // The contribution alone.
    expect((await incomeEverywhere(f)).month).toEqual(["20000"]);
  });

  it("the newest of three is the live one", async () => {
    const f = await setup();
    await claimOf(f, "75000", "15000");
    await voidLiveRecovery(f);
    const second = await claimOf(f, "50000", "0");
    await voidLiveRecovery(f);
    const third = await claimOf(f, "40000", "0");
    expect((await incidentOf(f)).insuranceClaim).toMatchObject({ id: third });
    expect((await settle(f, second, "50000")).status).toBe(409);
    expect((await settle(f, third, "40000")).status).toBe(200);
  });
});

describe("what a void does once the claim has been settled (INV-36)", () => {
  it("is refused while money is recorded as received, and the income stays", async () => {
    const f = await setup();
    const claimId = await claimOf(f, "75000", "15000");
    expect((await settle(f, claimId, "60000")).status).toBe(200);
    const res = await voidRecovery(f, await liveRecoveryId(f));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "VOID_BLOCKED" });
    expect((await incidentOf(f)).insuranceClaim).toMatchObject({ id: claimId, status: "settled" });
    expect((await incomeEverywhere(f)).month).toEqual(["60000"]);
  });

  it("is refused while the claim has money the recovery no longer shows, until the claim itself says 0", async () => {
    const f = await setup();
    const claimId = await claimOf(f, "75000", "15000");
    const recoveryId = await liveRecoveryId(f);
    expect((await settle(f, claimId, "60000")).status).toBe(200);
    // Written directly: the API no longer makes the two disagree, but old rows can.
    await db
      .update(incidentRecovery)
      .set({ receivedAmountMinor: 0n })
      .where(eq(incidentRecovery.id, recoveryId));

    const res = await voidRecovery(f, recoveryId);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: "VOID_BLOCKED",
      error: expect.stringContaining("Settle the insurance claim again at 0 first") as string,
      details: { blocking: [{ kind: "receipt", id: recoveryId, amountMinor: "60000" }] },
    });
    expect((await incomeEverywhere(f)).month).toEqual(["60000"]);

    expect((await settle(f, claimId, "0")).status).toBe(200);
    expect((await voidRecovery(f, recoveryId)).status).toBe(200);
    expect((await incomeEverywhere(f)).month).toEqual(["0"]);
  });

  it("a customer's contribution is voided whatever the insurer has paid", async () => {
    const f = await setup();
    const claimId = await claimOf(f, "75000", "15000");
    const contributionId = await contributionOf(f);
    expect((await settle(f, claimId, "60000")).status).toBe(200);
    expect((await voidRecovery(f, contributionId)).status).toBe(200);
    expect((await incidentOf(f)).insuranceClaim).toMatchObject({ id: claimId, status: "settled" });
    expect((await incomeEverywhere(f)).month).toEqual(["60000"]);
  });

  it("is allowed for a claim the insurer paid nothing on, which then makes room for another", async () => {
    const f = await setup();
    const claimId = await claimOf(f, "75000", "15000");
    expect((await settle(f, claimId, "0", "rejected")).status).toBe(200);
    await voidLiveRecovery(f);
    expect((await incidentOf(f)).insuranceClaim).toBeNull();
    const next = await claimOf(f, "40000", "0");
    expect((await settle(f, next, "40000")).status).toBe(200);
    expect((await incomeEverywhere(f)).month).toEqual(["40000"]);
  });

  it("a settled claim can still be settled again, to correct what was received", async () => {
    const f = await setup();
    const claimId = await claimOf(f, "75000", "15000");
    expect((await settle(f, claimId, "60000")).status).toBe(200);
    expect((await settle(f, claimId, "55000")).status).toBe(200);
    expect((await incomeEverywhere(f)).month).toEqual(["55000"]);
  });
});

describe("an insurer's money is recorded by settling the claim, and only there", () => {
  it("400 — receiving it on the recovery, which the reports never read", async () => {
    const f = await setup();
    const claimId = await claimOf(f, "75000", "15000");
    const recoveryId = await liveRecoveryId(f);
    const res = await receive(f, recoveryId, "60000");
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "VALIDATION_ERROR",
      error: "This money comes from the insurer. Settle the insurance claim to record it",
    });
    expect((await incidentOf(f)).bottomLine).toMatchObject({
      totalRecoveredMinor: "0",
      pendingRecoveryMinor: "60000",
    });

    expect((await settle(f, claimId, "60000")).status).toBe(200);
    expect((await incidentOf(f)).bottomLine).toMatchObject({ totalRecoveredMinor: "60000" });
    expect((await incomeEverywhere(f)).month).toEqual(["60000"]);

    // Still absent, not refused, for another business.
    const theirs = await setup();
    expect((await receive({ ...f, token: theirs.token }, recoveryId, "60000")).status).toBe(404);
  });
});

describe("who may ask about a voided claim", () => {
  it("404 — another business, for a voided claim as for a live one", async () => {
    const f = await setup();
    const theirs = await setup();
    const wrong = await claimOf(f, "75000", "15000");
    await voidLiveRecovery(f);
    const right = await claimOf(f, "40000", "0");

    for (const claimId of [wrong, right]) {
      // Through the real incident, and through one of their own.
      const named = await settle({ ...f, token: theirs.token }, claimId, "40000");
      expect(named.status).toBe(404);
      expect((await settle(theirs, claimId, "40000")).status).toBe(404);
    }
    const incident = await request(`/api/incident/${f.incidentId}`, bearer(theirs.token));
    expect(incident.status).toBe(404);
  });

  it("403 — a linked driver, for the incident and for settling", async () => {
    const f = await setup();
    const claimId = await claimOf(f, "75000", "15000");
    const driverId = await ctx.createDriver(f.businessId);
    const { asgardeoSub } = await mintLinkedDriver(db, ctx, driverId);
    const token = await signAccessToken(asgardeoSub);
    expect((await settle({ ...f, token }, claimId, "60000")).status).toBe(403);
    expect((await request(`/api/incident/${f.incidentId}`, bearer(token))).status).toBe(403);
  });
});

/**
 * The first write is held just before its commit until the second is seen
 * waiting for it, or has finished. **Two database connections are needed.** On
 * one (an in-memory Postgres) the second waits by itself, so these pass there
 * with or without the lock; CI is what proves them.
 */
describe("two at the same moment (two connections)", { timeout: 60_000 }, () => {
  async function during<T>(first: (tx: Writer) => Promise<unknown>, second: () => Promise<T>) {
    const { theirs } = await db.transaction(async (tx) => {
      await first(tx as unknown as Writer);
      const started = outcome(second);
      await Promise.race([started, somebodyWaits(tx)]);
      // Inside an object: returned by itself, it would be awaited before the commit.
      return { theirs: { started } };
    });
    return theirs.started;
  }

  const settling = (f: Setup, claimId: string) => (w: Writer) =>
    settleInsuranceClaim(w, {
      businessId: f.businessId,
      incidentId: f.incidentId,
      claimId,
      receivedAmountMinor: 60_000n as Minor,
      receivedOn: DAY as BusinessDate,
    });
  const voiding = (f: Setup, recoveryId: string) => (w: Writer) =>
    voidIncidentRecovery(w, {
      businessId: f.businessId,
      incidentId: f.incidentId,
      recoveryId,
      reason: REASON,
      userId: f.userId,
    });

  it("a void, then a settle: the settle is refused and the voided claim has no money", async () => {
    const f = await setup();
    const claimId = await claimOf(f, "75000", "15000");
    const second = await during(voiding(f, await liveRecoveryId(f)), () =>
      settling(f, claimId)(db),
    );
    expect(second).toMatchObject({ ok: false, err: { code: "INCIDENT_RECOVERY_ALREADY_VOIDED" } });
    const [claim] = await db.select().from(insuranceClaim).where(eq(insuranceClaim.id, claimId));
    expect(claim).toMatchObject({ status: "submitted", receivedPeriodId: null });
  });

  it("a settle, then a void: the void is refused and the income stays", async () => {
    const f = await setup();
    const claimId = await claimOf(f, "75000", "15000");
    const recoveryId = await liveRecoveryId(f);
    const second = await during(settling(f, claimId), () => voiding(f, recoveryId)(db));
    expect(second).toMatchObject({ ok: false, err: { code: "VOID_BLOCKED" } });
    expect((await incomeEverywhere(f)).month).toEqual(["60000"]);
  });

  it("two claims submitted: one is saved, and the other leaves no row behind", async () => {
    const f = await setup();
    const submitting = (claimed: bigint) => (w: Writer) =>
      submitInsuranceClaim(w, {
        businessId: f.businessId,
        incidentId: f.incidentId,
        claimedAmountMinor: claimed as Minor,
        excessBorneMinor: 0n as Minor,
        claimedOn: "2026-07-09" as BusinessDate,
      });
    const second = await during(submitting(40_000n), () => submitting(75_000n)(db));
    expect(second.ok).toBe(false);
    const claims = await db
      .select({ claimed: insuranceClaim.claimedAmountMinor })
      .from(insuranceClaim)
      .where(eq(insuranceClaim.incidentId, f.incidentId));
    expect(claims).toEqual([{ claimed: 40_000n }]);
  });
});
