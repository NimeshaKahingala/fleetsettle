import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import {
  accountingPeriod,
  appUser,
  businessMember,
  businessSettings,
} from "../../src/db/schema.js";
import { findAuditLogForRecord } from "../../src/queries/audit-log.js";
import { signAccessToken } from "../support/auth.js";
import { request } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function post(body: unknown, token?: string) {
  return request("/api/business", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? bearer(token) : {}),
    },
    body: JSON.stringify(body),
  });
}

/**
 * F-0.1 / UC-08 test matrix: happy path (all four writes, in the creation
 * month) · 401 missing header · 401 verifier throws · 400 validation ·
 * 409 the same identity already has a business. No 403/404/PERIOD_CLOSED
 * case — this route has no capability gate (nothing exists yet to gate) and
 * no business selector to leak across tenants.
 */
describe("POST /api/business (P2, F-0.1/UC-08)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  it("happy path — one owner, settings, and the first open period covering the creation month", async () => {
    const ctx = new TestContext(db);
    const sub = `test-sub-new-owner-${crypto.randomUUID()}`;
    const token = await signAccessToken(sub);

    const res = await post(
      { name: "Perera Transport", currencyCode: "lkr", timezone: "Asia/Colombo" },
      token,
    );
    expect(res.status).toBe(201);
    const body: {
      id: string;
      name: string;
      currencyCode: string;
      timezone: string;
      accountingPeriodId: string;
    } = await res.json();
    expect(body).toMatchObject({
      name: "Perera Transport",
      currencyCode: "LKR", // lower-cased input, upper-cased on the wire (W-54)
      timezone: "Asia/Colombo",
    });

    const userRows = await db.select().from(appUser).where(eq(appUser.asgardeoSub, sub));
    expect(userRows).toHaveLength(1);
    ctx.trackCreatedBusiness(body.id, userRows[0]!.id);

    const memberRows = await db
      .select()
      .from(businessMember)
      .where(eq(businessMember.businessId, body.id));
    expect(memberRows).toHaveLength(1);
    // `owner_manager`, not `owner` — F-0.1 step 3 lands the creator on a home
    // screen whose one action is "Add a vehicle", i.e. the Operate shell, and
    // UI §1.1 gives `owner` the read-only Review shell instead. This assertion
    // pinned `owner` and so pinned the defect: every real signup reached a
    // shell with nothing in it.
    expect(memberRows[0]).toMatchObject({ userId: userRows[0]!.id, role: "owner_manager" });

    const settingsRows = await db
      .select()
      .from(businessSettings)
      .where(eq(businessSettings.businessId, body.id));
    expect(settingsRows).toHaveLength(1);
    expect(settingsRows[0]).toMatchObject({
      autoWaiveThresholdMinor: 0n,
      paperworkWarnDays: 30,
      sendWindowStart: "08:00:00",
      sendWindowEnd: "20:00:00",
    });
    // GAP-242: recorded with no actor — this route runs before a user id is
    // resolved (middleware/db.ts), the same as business_member's own entry.
    const settingsTrail = await findAuditLogForRecord(db, body.id, "business_settings", body.id);
    expect(settingsTrail).toHaveLength(1);
    expect(settingsTrail[0]).toMatchObject({ action: "insert", changedBy: null, beforeJson: null });

    const periodRows = await db
      .select()
      .from(accountingPeriod)
      .where(eq(accountingPeriod.id, body.accountingPeriodId));
    expect(periodRows).toHaveLength(1);
    const period = periodRows[0]!;
    expect(period.status).toBe("open");
    // Covers the whole calendar month, whatever "today" is when the suite runs.
    expect(period.periodStart.slice(8, 10)).toBe("01");
    expect(period.periodStart.slice(0, 7)).toBe(period.periodEnd.slice(0, 7));

    await ctx.cleanup();
  });

  it("401 — missing Authorization header", async () => {
    const res = await post({ name: "No Token Fleet", currencyCode: "LKR", timezone: "UTC" });
    expect(res.status).toBe(401);
    const responseBody: { code: string } = await res.json();
    expect(responseBody).toMatchObject({ code: "MISSING_TOKEN" });
  });

  it("401 — the verifier rejects a token it did not sign", async () => {
    const res = await post(
      { name: "Bad Token Fleet", currencyCode: "LKR", timezone: "UTC" },
      "not-a-real-jwt",
    );
    expect(res.status).toBe(401);
    const responseBody: { code: string } = await res.json();
    expect(responseBody).toMatchObject({ code: "INVALID_TOKEN" });
  });

  it("400 — fails its own schema validation (name blank, currencyCode wrong length)", async () => {
    const token = await signAccessToken(`test-sub-bad-payload-${crypto.randomUUID()}`);
    const res = await post({ name: "", currencyCode: "LK", timezone: "Asia/Colombo" }, token);
    expect(res.status).toBe(400);
    const responseBody: { code: string } = await res.json();
    expect(responseBody).toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("201 — a second business for the same identity is legal (Phase 1, 18 Aug 2026: W-63 to W-67, one_active_business_per_user dropped)", async () => {
    // Inverted 18 Aug 2026 — this used to assert the opposite: a second
    // business 409ing as BUSINESS_ALREADY_EXISTS. That constraint is gone;
    // this is now the regression test that a second business succeeds,
    // matching business.test.ts:149/invite.test.ts:149's own note in the
    // design doc (§7.6) that both tests would need inverting, not deleting.
    const ctx = new TestContext(db);
    const sub = `test-sub-repeat-owner-${crypto.randomUUID()}`;
    const token = await signAccessToken(sub);

    const first = await post(
      { name: "First Fleet", currencyCode: "LKR", timezone: "Asia/Colombo" },
      token,
    );
    expect(first.status).toBe(201);
    const firstBody: { id: string; accountingPeriodId: string } = await first.json();

    const second = await post(
      { name: "Second Fleet", currencyCode: "LKR", timezone: "Asia/Colombo" },
      token,
    );
    expect(second.status).toBe(201);
    const secondBody: { id: string; accountingPeriodId: string } = await second.json();
    expect(secondBody.id).not.toBe(firstBody.id);

    const userRows = await db.select().from(appUser).where(eq(appUser.asgardeoSub, sub));
    ctx.trackCreatedBusiness(firstBody.id, userRows[0]!.id);
    ctx.trackCreatedBusiness(secondBody.id, userRows[0]!.id);
    await ctx.cleanup();
  });
});
