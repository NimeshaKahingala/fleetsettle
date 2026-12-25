import { addDays, businessToday } from "@fleetsettle/shared";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import {
  businessSettings,
  deposit,
  obligation,
  trip,
  vehicleDocument,
} from "../../src/db/schema.js";
import { findAuditLogForRecord } from "../../src/queries/audit-log.js";
import { mintLinkedDriver, mintUser, signAccessToken, type Role } from "../support/auth.js";
import { bearer, get, post, request } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

const PATH = "/api/business-settings";

const DEFAULTS = {
  autoWaiveThresholdMinor: "0",
  depositHoldDays: 30,
  paperworkWarnDays: 30,
  holdExpiryDays: 7,
};

function patch(token: string, body: unknown) {
  return request(PATH, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...bearer(token).headers },
    body: JSON.stringify(body),
  });
}

/**
 * FL F-1.13 / UC W-75 (GAP-240). Every behavioural test below changes a
 * setting through the real endpoint and then drives the real reader, so the
 * claim under test is the one INV-52 makes: the new figure reaches the next
 * record, and the record already written does not move.
 */
describe("business settings (F-1.13, GAP-240)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  async function readRow(businessId: string) {
    const rows = await db
      .select({
        autoWaiveThresholdMinor: businessSettings.autoWaiveThresholdMinor,
        depositHoldDays: businessSettings.depositHoldDays,
        paperworkWarnDays: businessSettings.paperworkWarnDays,
        holdExpiryDays: businessSettings.holdExpiryDays,
      })
      .from(businessSettings)
      .where(eq(businessSettings.businessId, businessId));
    const row = rows[0];
    if (!row) throw new Error("expected a settings row");
    return { ...row, autoWaiveThresholdMinor: row.autoWaiveThresholdMinor.toString() };
  }

  /** A business with its F-0.1 settings row at the column defaults, and a token for one member in `role`. */
  async function setUp(ctx: TestContext, role: Role = "owner") {
    const businessId = await ctx.createBusiness();
    await ctx.createBusinessSettings(businessId);
    const member = await mintUser(db, ctx, businessId, role);
    const token = await signAccessToken(member.asgardeoSub);
    return { businessId, token, userId: member.userId };
  }

  describe("GET and PATCH /api/business-settings", () => {
    it("an owner reads the defaults F-0.1 applied", async () => {
      const ctx = new TestContext(db);
      const { token } = await setUp(ctx);

      const res = await get(PATH, token);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(DEFAULTS);

      await ctx.cleanup();
    });

    it.each([
      ["the waiver limit", { autoWaiveThresholdMinor: "500000" }],
      ["deposit hold days", { depositHoldDays: 10 }],
      ["paperwork warning days", { paperworkWarnDays: 14 }],
      ["trip hold days", { holdExpiryDays: 3 }],
    ])("changes %s and nothing else", async (_label, body) => {
      const ctx = new TestContext(db);
      const { businessId, token } = await setUp(ctx);

      const res = await patch(token, body);
      expect(res.status).toBe(200);
      const expected = { ...DEFAULTS, ...body };
      expect(await res.json()).toEqual(expected);
      expect(await readRow(businessId)).toEqual(expected);

      await ctx.cleanup();
    });

    it("an owner-manager may change them too (FL §2.3)", async () => {
      const ctx = new TestContext(db);
      const { businessId, token } = await setUp(ctx, "owner_manager");

      const res = await patch(token, { depositHoldDays: 45, holdExpiryDays: 10 });
      expect(res.status).toBe(200);
      expect(await readRow(businessId)).toEqual({
        ...DEFAULTS,
        depositHoldDays: 45,
        holdExpiryDays: 10,
      });

      await ctx.cleanup();
    });

    it.each([
      ["zero days", { depositHoldDays: 0 }],
      ["more than a year", { paperworkWarnDays: 366 }],
      ["a fraction of a day", { holdExpiryDays: 2.5 }],
      ["a negative waiver limit", { autoWaiveThresholdMinor: "-100" }],
      ["a waiver limit above Rs 100,000", { autoWaiveThresholdMinor: "10000001" }],
      ["a waiver limit sent as a number", { autoWaiveThresholdMinor: 5000 }],
      ["a timezone (W-54)", { timezone: "Europe/London" }],
      ["one good field alongside one bad one", { depositHoldDays: 10, paperworkWarnDays: 0 }],
    ])("refuses %s with 400 and writes nothing", async (_label, body) => {
      const ctx = new TestContext(db);
      const { businessId, token } = await setUp(ctx);

      const res = await patch(token, body);
      expect(res.status).toBe(400);
      expect(await readRow(businessId)).toEqual(DEFAULTS);

      await ctx.cleanup();
    });

    it('a body naming no setting answers "Nothing to change"', async () => {
      const ctx = new TestContext(db);
      const { token } = await setUp(ctx);

      const res = await patch(token, {});
      expect(res.status).toBe(400);
      const body: { error: string; code: string } = await res.json();
      expect(body).toMatchObject({ error: "Nothing to change", code: "VALIDATION_ERROR" });

      await ctx.cleanup();
    });

    it("a body sent without a JSON Content-Type is still validated, never written", async () => {
      const ctx = new TestContext(db);
      const { businessId, token } = await setUp(ctx);

      const res = await request(PATH, {
        method: "PATCH",
        headers: bearer(token).headers,
        body: JSON.stringify({ depositHoldDays: -5 }),
      });
      expect(res.status).toBe(400);
      expect(await readRow(businessId)).toEqual(DEFAULTS);

      await ctx.cleanup();
    });

    it("changes only the caller's business — another business's row is untouched, even when the body names it", async () => {
      const ctx = new TestContext(db);
      const { businessId, token } = await setUp(ctx);
      const otherBusinessId = await ctx.createBusiness();
      await ctx.createBusinessSettings(otherBusinessId);

      const named = await patch(token, { businessId: otherBusinessId, depositHoldDays: 5 });
      expect(named.status).toBe(400);

      const res = await patch(token, { depositHoldDays: 5, autoWaiveThresholdMinor: "9000" });
      expect(res.status).toBe(200);
      expect(await readRow(businessId)).toMatchObject({
        depositHoldDays: 5,
        autoWaiveThresholdMinor: "9000",
      });
      expect(await readRow(otherBusinessId)).toEqual(DEFAULTS);

      await ctx.cleanup();
    });

    it("404 when the business has no settings row", async () => {
      const ctx = new TestContext(db);
      const businessId = await ctx.createBusiness();
      const owner = await mintUser(db, ctx, businessId, "owner");
      const token = await signAccessToken(owner.asgardeoSub);

      expect((await get(PATH, token)).status).toBe(404);
      expect((await patch(token, { depositHoldDays: 10 })).status).toBe(404);

      await ctx.cleanup();
    });

    it.each([["GET"], ["PATCH"]])("%s — 401 with no Authorization header", async (method) => {
      const res = await request(PATH, {
        method,
        headers: { "Content-Type": "application/json" },
        ...(method === "PATCH" ? { body: JSON.stringify({ depositHoldDays: 10 }) } : {}),
      });
      expect(res.status).toBe(401);
    });

    it.each([["GET"], ["PATCH"]])("%s — 401 when the token does not verify", async (method) => {
      const token = await signAccessToken("anyone", { issuer: "https://not-the-idp.example" });
      const res = method === "GET" ? await get(PATH, token) : await patch(token, {});
      expect(res.status).toBe(401);
    });

    it("403 for a manager — reading or changing, and the row is untouched", async () => {
      const ctx = new TestContext(db);
      const { businessId, token } = await setUp(ctx, "manager");

      expect((await get(PATH, token)).status).toBe(403);
      // FL A-45: otherwise he could raise his own waiver ceiling.
      expect((await patch(token, { autoWaiveThresholdMinor: "10000000" })).status).toBe(403);
      expect(await readRow(businessId)).toEqual(DEFAULTS);

      await ctx.cleanup();
    });

    it("403 for a linked driver — reading or changing, and the row is untouched", async () => {
      const ctx = new TestContext(db);
      const businessId = await ctx.createBusiness();
      await ctx.createBusinessSettings(businessId);
      const driverId = await ctx.createDriver(businessId);
      const linked = await mintLinkedDriver(db, ctx, driverId);
      const token = await signAccessToken(linked.asgardeoSub);

      expect((await get(PATH, token)).status).toBe(403);
      expect((await patch(token, { depositHoldDays: 1 })).status).toBe(403);
      expect(await readRow(businessId)).toEqual(DEFAULTS);

      await ctx.cleanup();
    });
  });

  /** F-8.6 / DM D-23 (GAP-242, migration 0042): `record_id` is the business itself — this table has no `id`. */
  describe("every change is on the audit trail (F-8.6, GAP-242)", () => {
    const trail = (businessId: string, recordId = businessId) =>
      findAuditLogForRecord(db, businessId, "business_settings", recordId);
    const updates = async (businessId: string) =>
      (await trail(businessId)).filter((e) => e.action === "update");

    it.each([
      [
        "the waiver limit",
        { autoWaiveThresholdMinor: "500000" },
        "auto_waive_threshold_minor",
        0,
        500000,
      ],
      ["deposit hold days", { depositHoldDays: 10 }, "deposit_hold_days", 30, 10],
      ["paperwork warning days", { paperworkWarnDays: 14 }, "paperwork_warn_days", 30, 14],
      ["trip hold days", { holdExpiryDays: 3 }, "hold_expiry_days", 7, 3],
    ])("changing %s records who, from what and to what", async (_label, body, column, from, to) => {
      const ctx = new TestContext(db);
      const { businessId, token, userId } = await setUp(ctx);

      expect((await patch(token, body)).status).toBe(200);

      const entries = await updates(businessId);
      expect(entries).toHaveLength(1);
      const before = entries[0]?.beforeJson as Record<string, unknown>;
      expect(entries[0]?.changedBy).toBe(userId);
      expect(before).toMatchObject({ business_id: businessId, [column]: from });
      // The whole row is snapshotted, and only the named figure moved.
      expect(entries[0]?.afterJson).toEqual({ ...before, [column]: to });

      await ctx.cleanup();
    });

    it("a refused change and an unchanged value leave no entry", async () => {
      const ctx = new TestContext(db);
      const { businessId, token } = await setUp(ctx);

      expect((await patch(token, { depositHoldDays: 0 })).status).toBe(400);
      expect((await patch(token, { depositHoldDays: 30 })).status).toBe(200); // already 30
      // Only the row's own creation, so this cannot pass because nothing is audited at all.
      expect((await trail(businessId)).map((e) => e.action)).toEqual(["insert"]);

      await ctx.cleanup();
    });

    it("another business's change is filed under that business alone, and this one cannot read it", async () => {
      const ctx = new TestContext(db);
      const mine = await setUp(ctx);
      const theirs = await setUp(ctx);

      expect((await patch(theirs.token, { depositHoldDays: 5 })).status).toBe(200);

      expect(await updates(mine.businessId)).toEqual([]);
      const theirUpdates = await updates(theirs.businessId);
      expect(theirUpdates).toHaveLength(1);
      expect(theirUpdates[0]?.changedBy).toBe(theirs.userId);
      expect(await trail(mine.businessId, theirs.businessId)).toEqual([]);

      // The audit-log route does not serve this table to anyone yet: it is open
      // to managers, and these figures are the owners' (FL §2.3).
      const res = await get(`/api/audit-log/business_settings/${theirs.businessId}`, mine.token);
      expect(res.status).toBe(400);

      await ctx.cleanup();
    });
  });

  /** INV-52: each reader takes the new figure for the next record, and the record already written keeps what it was given. */
  describe("readers use the new figure going forward only (INV-52)", () => {
    it("deposit hold days — the next held deposit gets the new window; one already held keeps its date (A-43)", async () => {
      const ctx = new TestContext(db);
      const { businessId, token } = await setUp(ctx);
      const vehicleId = await ctx.createVehicle(businessId);
      const customerId = await ctx.createCustomer(businessId);
      const periodId = await ctx.createOpenPeriod(businessId);

      const holdDeposit = async () => {
        const leaseId = await ctx.createLease(businessId, vehicleId, customerId, {
          status: "closed",
        });
        const depositId = await ctx.createDeposit(businessId, { customerId, leaseId });
        // GAP-232: a deposit with nothing in it can no longer be held (the
        // `held <= 0` guard in settleLeaseDeposit's hold branch), so seed the
        // `taken` movement a real handover would have written.
        await ctx.createDepositMovement(businessId, periodId, depositId, {
          amountMinor: 50_000n,
        });
        const res = await post(`/api/lease/${leaseId}/settle-deposit`, token, {
          action: "hold",
          occurredOn: "2026-01-21",
        });
        expect(res.status).toBe(200);
        const body: { holdReleaseDate: string } = await res.json();
        return { depositId, holdReleaseDate: body.holdReleaseDate };
      };

      const before = await holdDeposit();
      expect(before.holdReleaseDate).toBe("2026-02-20"); // 30-day default

      expect((await patch(token, { depositHoldDays: 10 })).status).toBe(200);

      const after = await holdDeposit();
      expect(after.holdReleaseDate).toBe("2026-01-31");

      const [earlier] = await db
        .select({ holdReleaseDate: deposit.holdReleaseDate })
        .from(deposit)
        .where(eq(deposit.id, before.depositId));
      expect(earlier?.holdReleaseDate).toBe("2026-02-20");

      await ctx.cleanup();
    });

    it("trip hold days — the next hold expires on the new count; one already placed keeps its expiry", async () => {
      const ctx = new TestContext(db);
      const { businessId, token } = await setUp(ctx);
      const today = businessToday();
      await ctx.createOpenPeriod(businessId, { periodStart: today, periodEnd: addDays(today, 60) });
      const vehicleId = await ctx.createVehicle(businessId);
      await ctx.setVehicleArrangement(vehicleId, "C");
      const customerId = await ctx.createCustomer(businessId);

      const placeHold = async (startOffset: number) => {
        const res = await post("/api/trip", token, {
          vehicleId,
          customerId,
          startDate: addDays(today, startOffset),
          endDate: addDays(today, startOffset + 1),
          agreedAmountMinor: "1000000",
          asHold: true,
        });
        expect(res.status).toBe(201);
        const body: { id: string; holdExpiresOn: string | null } = await res.json();
        ctx.trackCreatedTrip(body.id);
        return body;
      };

      const before = await placeHold(10);
      expect(before.holdExpiresOn).toBe(addDays(today, 7));

      expect((await patch(token, { holdExpiryDays: 3 })).status).toBe(200);

      const after = await placeHold(20);
      expect(after.holdExpiresOn).toBe(addDays(today, 3));

      const [earlier] = await db
        .select({ holdExpiresOn: trip.holdExpiresOn })
        .from(trip)
        .where(eq(trip.id, before.id));
      expect(earlier?.holdExpiresOn).toBe(addDays(today, 7));

      await ctx.cleanup();
    });

    it("waiver limit — the next small excess is waived automatically; one already charged stays charged (A-44)", async () => {
      const ctx = new TestContext(db);
      const { businessId, token } = await setUp(ctx);
      await ctx.createOpenPeriod(businessId, {
        periodStart: "2026-01-01",
        periodEnd: "2026-12-31",
      });
      const vehicleId = await ctx.createVehicle(businessId);
      await ctx.setVehicleArrangement(vehicleId, "A");
      const customerId = await ctx.createCustomer(businessId);

      // §7.3's lease: 12 Jan, limit 100 km/day, 25 per km over. Period 1 is
      // 31 days (allowance 3,100), period 2 is 28 (allowance 2,800).
      const leaseRes = await post("/api/lease", token, {
        vehicleId,
        customerId,
        startDate: "2026-01-12",
        billingDay: 12,
        rentAmountMinor: "70000",
        mileageDailyLimitKm: 100,
        mileageExcessRateMinor: "25",
        odometerReadingKm: 0,
        odometerSource: "in_person",
      });
      expect(leaseRes.status).toBe(201);
      const { id: leaseId }: { id: string } = await leaseRes.json();
      ctx.trackCreatedLease(leaseId);

      const readOdometer = async (readingKm: number, readOn: string) => {
        const res = await post("/api/mileage-assessment", token, {
          leaseId,
          readingKm,
          readOn,
          source: "in_person",
        });
        expect(res.status).toBe(201);
        const body: { excessAmountMinor: string; autoWaived: boolean; obligationId: string } =
          await res.json();
        return body;
      };

      // 140 km over → 3,500, with the limit still at zero: charged.
      const first = await readOdometer(3240, "2026-02-11");
      expect(first).toMatchObject({ excessAmountMinor: "3500", autoWaived: false });

      expect((await patch(token, { autoWaiveThresholdMinor: "5000" })).status).toBe(200);

      expect((await post(`/api/lease/${leaseId}/billing-period`, token)).status).toBe(201);
      // Another 140 km over the 2,800 allowance → 3,500 again, now under the limit.
      const second = await readOdometer(3240 + 2800 + 140, "2026-03-11");
      expect(second).toMatchObject({ excessAmountMinor: "3500", autoWaived: true });

      const [charged] = await db
        .select({ waivedMinor: obligation.waivedMinor, status: obligation.status })
        .from(obligation)
        .where(eq(obligation.id, first.obligationId));
      expect(charged).toEqual({ waivedMinor: 0n, status: "pending" });

      await ctx.cleanup();
    });

    it("paperwork warning days — a view, so Home moves at once and the document row does not", async () => {
      const ctx = new TestContext(db);
      const { businessId, token } = await setUp(ctx);
      const vehicleId = await ctx.createVehicle(businessId);
      const expiryDate = addDays(businessToday(), 20);
      const documentId = await ctx.createVehicleDocument(vehicleId, { expiryDate });

      const warnedVehicleIds = async () => {
        const res = await get("/api/home/paperwork-warnings", token);
        expect(res.status).toBe(200);
        const rows: { subjectId: string }[] = await res.json();
        return rows.map((r) => r.subjectId);
      };

      expect(await warnedVehicleIds()).toContain(vehicleId); // 20 days out, 30-day window

      expect((await patch(token, { paperworkWarnDays: 10 })).status).toBe(200);
      expect(await warnedVehicleIds()).not.toContain(vehicleId);

      const [doc] = await db
        .select({ expiryDate: vehicleDocument.expiryDate })
        .from(vehicleDocument)
        .where(eq(vehicleDocument.id, documentId));
      expect(doc?.expiryDate).toBe(expiryDate);

      await ctx.cleanup();
    });
  });
});
