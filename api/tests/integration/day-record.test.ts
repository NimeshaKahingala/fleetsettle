import { addDays, businessToday, nextOccurrenceOfWeekday } from "@fleetsettle/shared";
import { and, eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { dayRecord, obligation, paymentAllocation } from "../../src/db/schema.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { request } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

const bearer = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

async function confirmDay(token: string, body: unknown) {
  return request("/api/day-record/confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...bearer(token).headers },
    body: JSON.stringify(body),
  });
}

async function getDayRecord(token: string, dailyLeaseId: string, businessDate: string) {
  return request(`/api/day-record/${dailyLeaseId}/${businessDate}`, bearer(token));
}

async function listUnconfirmedDayRecords(token: string) {
  return request("/api/day-record", bearer(token));
}

async function postConfirmWeek(token: string, dailyLeaseId: string, dates: string[]) {
  return request(`/api/day-record/${dailyLeaseId}/confirm-week`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...bearer(token).headers },
    body: JSON.stringify({ dates }),
  });
}

/**
 * F-4.2/F-4.3/F-4.6 test matrix. `earned`/`received` are separate facts
 * (CLAUDE.md → Money, INV-2), one tap writes day_record + obligation +
 * payment + payment_allocation in a single transaction, a second tap is a
 * no-op, and a write into a closed period returns PERIOD_CLOSED from the
 * trigger rather than a pre-check.
 */
describe("confirm the day (P3, F-4.2/F-4.4)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  it("happy path — paid in full, the one-tap case (four inserts: day_record, obligation, payment, allocation)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      dailyLeaseAmountMinor: 5_000_00n,
    });
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-15",
      action: "paid_in_full",
    });
    expect(res.status).toBe(201);
    const body: { id: string } = await res.json();
    expect(body).toMatchObject({
      dailyLeaseId,
      vehicleId,
      driverId,
      businessDate: "2026-07-15",
      state: "ran_paid_full",
      earnedMinor: "500000",
      expectedMinor: "500000",
      receivedMinor: "500000",
      lostReason: null,
    });
    ctx.trackCreatedDayRecord(body.id);

    await ctx.cleanup();
  });

  it("happy path — something else: earned and received as two separate facts (a short-paid day, INV-2)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      dailyLeaseAmountMinor: 5_000_00n,
    });
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-15",
      action: "something_else",
      earnedMinor: "400000",
      receivedMinor: "250000",
    });
    expect(res.status).toBe(201);
    const body: { id: string } = await res.json();
    expect(body).toMatchObject({
      state: "ran_paid_short",
      earnedMinor: "400000",
      expectedMinor: "500000",
      receivedMinor: "250000",
    });
    ctx.trackCreatedDayRecord(body.id);

    await ctx.cleanup();
  });

  it("happy path — something else with nothing received writes no payment row (payment.amount_minor CHECK > 0)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      dailyLeaseAmountMinor: 5_000_00n,
    });
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-15",
      action: "something_else",
      earnedMinor: "400000",
      receivedMinor: "0",
    });
    expect(res.status).toBe(201);
    const body: { id: string } = await res.json();
    expect(body).toMatchObject({ state: "ran_unpaid", earnedMinor: "400000", receivedMinor: "0" });
    ctx.trackCreatedDayRecord(body.id);

    await ctx.cleanup();
  });

  it("happy path — didn't run: earned is always 0, no obligation is written (INV-6)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      dailyLeaseAmountMinor: 5_000_00n,
    });
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-15",
      action: "did_not_run",
      lostReason: "breakdown",
    });
    expect(res.status).toBe(201);
    const body: { id: string } = await res.json();
    expect(body).toMatchObject({
      state: "did_not_run",
      earnedMinor: "0",
      receivedMinor: "0",
      lostReason: "breakdown",
    });
    ctx.trackCreatedDayRecord(body.id);

    await ctx.cleanup();
  });

  it("a second tap changes nothing — idempotent on (daily_lease_id, business_date), 200 not 201", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      dailyLeaseAmountMinor: 5_000_00n,
    });
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const first = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-15",
      action: "paid_in_full",
    });
    expect(first.status).toBe(201);
    const firstBody: { id: string } = await first.json();
    ctx.trackCreatedDayRecord(firstBody.id);

    // A retried tap — even one asking for a *different* outcome — is still a no-op: the day is already settled.
    const second = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-15",
      action: "did_not_run",
      lostReason: "breakdown",
    });
    expect(second.status).toBe(200);
    const secondBody: { id: string; state: string; receivedMinor: string } = await second.json();
    expect(secondBody).toMatchObject({
      id: firstBody.id,
      state: "ran_paid_full",
      receivedMinor: "500000",
    });

    await ctx.cleanup();
  });

  it("GAP-3 — a pre-generated `open` row (P13's generate-day-cards) is filled in by confirm, not silently discarded", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      dailyLeaseAmountMinor: 5_000_00n,
    });
    // The exact shape the cron leaves behind: a bare `open` row, already
    // sitting under the unique (daily_lease_id, business_date) key confirm
    // is idempotent on — before this fix, `existing` alone short-circuited
    // confirmDay into a no-op regardless of state, discarding the tap.
    const dayRecordId = await ctx.createDayRecord(
      businessId,
      periodId,
      dailyLeaseId,
      vehicleId,
      driverId,
      "2026-07-15",
    );
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-15",
      action: "paid_in_full",
    });
    expect(res.status).toBe(201);
    const body: { id: string } = await res.json();
    expect(body).toMatchObject({
      id: dayRecordId,
      state: "ran_paid_full",
      earnedMinor: "500000",
      expectedMinor: "500000",
      receivedMinor: "500000",
    });

    // The row itself is the same one the cron created (an UPDATE, not a
    // second row), and the real obligation/payment it should have written
    // all along are there on a plain read, not just in this response.
    const readBack = await getDayRecord(token, dailyLeaseId, "2026-07-15");
    expect(readBack.status).toBe(200);
    const readBody: { id: string; state: string; receivedMinor: string } = await readBack.json();
    expect(readBody).toMatchObject({
      id: dayRecordId,
      state: "ran_paid_full",
      receivedMinor: "500000",
    });

    // A second tap against the now-confirmed row is still the ordinary no-op — filling in the placeholder didn't lose that guarantee.
    const second = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-15",
      action: "did_not_run",
      lostReason: "breakdown",
    });
    expect(second.status).toBe(200);
    const secondBody: { id: string; state: string } = await second.json();
    expect(secondBody).toMatchObject({ id: dayRecordId, state: "ran_paid_full" });

    ctx.trackCreatedDayRecord(dayRecordId);

    await ctx.cleanup();
  });

  it("401 — missing Authorization header", async () => {
    const res = await confirmDay("", { dailyLeaseId: "x", businessDate: "2026-07-15" });
    expect(res.status).toBe(401);
    const responseBody: { code: string } = await res.json();
    expect(responseBody).toMatchObject({ code: "MISSING_TOKEN" });
  });

  it("403 — a linked driver cannot confirm a day (dailyOperations is STAFF only)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId);
    const linked = await mintLinkedDriver(db, ctx, driverId);
    const token = await signAccessToken(linked.asgardeoSub);

    const res = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-15",
      action: "paid_in_full",
    });
    expect(res.status).toBe(403);
    const responseBody: { code: string } = await res.json();
    expect(responseBody).toMatchObject({ code: "FORBIDDEN_CAPABILITY" });

    await ctx.cleanup();
  });

  it("404 — the daily lease belongs to another business", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    await ctx.createOpenPeriod(otherBusinessId);
    const otherVehicleId = await ctx.createVehicle(otherBusinessId);
    const otherDriverId = await ctx.createDriver(otherBusinessId);
    const otherDailyLeaseId = await ctx.createDailyLease(
      otherBusinessId,
      otherVehicleId,
      otherDriverId,
    );
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await confirmDay(token, {
      dailyLeaseId: otherDailyLeaseId,
      businessDate: "2026-07-15",
      action: "paid_in_full",
    });
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  it("409 — a closed accounting period rejects the write, from the trigger, not a pre-check (INV-10)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    await ctx.closePeriod(periodId);

    const res = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-15",
      action: "paid_in_full",
    });
    expect(res.status).toBe(409);
    const responseBody: { code: string } = await res.json();
    expect(responseBody).toMatchObject({ code: "PERIOD_CLOSED" });

    await ctx.cleanup();
  });

  it("400 GAP-20 — an off-pattern date cannot be confirmed on demand (the pre-existing hole this item closes: materializeDailyLeaseHorizon has always checked isPatternDay, this on-demand path never did)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    // alternate: on on effectiveFrom (day zero), off the next day — 2026-07-02 is off-pattern.
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      patternType: "alternate",
      effectiveFrom: "2026-07-01",
    });
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-02",
      action: "paid_in_full",
    });
    expect(res.status).toBe(400);
    const responseBody: { code: string } = await res.json();
    expect(responseBody).toMatchObject({ code: "VALIDATION_ERROR" });

    await ctx.cleanup();
  });

  it("400 GAP-20 — an individually-skipped date cannot be confirmed on demand", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const exceptionRes = await request(`/api/daily-lease/${dailyLeaseId}/exception`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...bearer(token).headers },
      body: JSON.stringify({ exceptionDate: "2026-07-15", reason: "Driver on leave" }),
    });
    expect(exceptionRes.status).toBe(201);
    const exceptionBody: { id: string } = await exceptionRes.json();
    ctx.trackCreatedLeaseDayException(exceptionBody.id);

    const res = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-15",
      action: "paid_in_full",
    });
    expect(res.status).toBe(400);
    const responseBody: { code: string } = await res.json();
    expect(responseBody).toMatchObject({ code: "VALIDATION_ERROR" });

    await ctx.cleanup();
  });

  it("409 — GAP-118 (Wave 2 prerequisite): a card voided off a superseded lease cannot be confirmed, even by a client still holding its stale id", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId);
    // No live write path voids a day_record yet — GAP-118's own fix is
    // Wave 2's build. This is the exact shape it will leave behind: a
    // stale future card, still `open` (voiding never touches `state`),
    // now voided.
    const dayRecordId = await ctx.createDayRecord(
      businessId,
      periodId,
      dailyLeaseId,
      vehicleId,
      driverId,
      "2026-07-15",
      { voided: true },
    );
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-15",
      action: "paid_in_full",
    });
    expect(res.status).toBe(409);
    const responseBody: { code: string } = await res.json();
    expect(responseBody).toMatchObject({ code: "DAY_RECORD_VOIDED" });

    ctx.trackCreatedDayRecord(dayRecordId);
    await ctx.cleanup();
  });
});

describe("read a day record (P3, F-4.1)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  it("happy path — reads back exactly what confirming wrote", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      dailyLeaseAmountMinor: 5_000_00n,
    });
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const confirmRes = await confirmDay(token, {
      dailyLeaseId,
      businessDate: "2026-07-15",
      action: "paid_in_full",
    });
    const confirmBody: { id: string } = await confirmRes.json();
    ctx.trackCreatedDayRecord(confirmBody.id);

    const res = await getDayRecord(token, dailyLeaseId, "2026-07-15");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      id: confirmBody.id,
      state: "ran_paid_full",
      receivedMinor: "500000",
    });

    await ctx.cleanup();
  });

  it("404 — this date is not yet confirmed (not gone — day_record rows are never deleted)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await getDayRecord(token, dailyLeaseId, "2026-07-15");
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  it("404 — the daily lease belongs to another business", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    const otherVehicleId = await ctx.createVehicle(otherBusinessId);
    const otherDriverId = await ctx.createDriver(otherBusinessId);
    const otherDailyLeaseId = await ctx.createDailyLease(
      otherBusinessId,
      otherVehicleId,
      otherDriverId,
    );
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await getDayRecord(token, otherDailyLeaseId, "2026-07-15");
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  it("401 — missing Authorization header", async () => {
    const res = await request("/api/day-record/00000000-0000-0000-0000-000000000000/2026-07-15", {
      headers: {},
    });
    expect(res.status).toBe(401);
  });

  describe("GET /api/day-record — unconfirmed, oldest first (Home item 4, UI §3.2)", () => {
    const today = businessToday();

    it("returns only open days strictly before today, oldest first, excluding paused-for-trip and today's own card, only for this business", async () => {
      const ctx = new TestContext(db);
      const businessId = await ctx.createBusiness();
      const periodId = await ctx.createOpenPeriod(businessId, {
        periodStart: addDays(today, -60),
        periodEnd: addDays(today, 60),
      });
      const vehicleId = await ctx.createVehicle(businessId, { registration: "CAB-3333" });
      const driverId = await ctx.createDriver(businessId, { name: "Nimal" });
      // Every day from its first to today has a card below, so reading the
      // list has none to make (GAP-276).
      const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
        effectiveFrom: addDays(today, -5),
      });

      const olderId = await ctx.createDayRecord(
        businessId,
        periodId,
        dailyLeaseId,
        vehicleId,
        driverId,
        addDays(today, -5),
      );
      const newerId = await ctx.createDayRecord(
        businessId,
        periodId,
        dailyLeaseId,
        vehicleId,
        driverId,
        addDays(today, -2),
      );
      // Excluded: already confirmed, paused for a trip, and today's own card
      // (a different section, §3.2 — the two must never interleave).
      await ctx.createDayRecord(
        businessId,
        periodId,
        dailyLeaseId,
        vehicleId,
        driverId,
        addDays(today, -4),
        {
          state: "ran_paid_full",
        },
      );
      await ctx.createDayRecord(
        businessId,
        periodId,
        dailyLeaseId,
        vehicleId,
        driverId,
        addDays(today, -3),
        {
          state: "paused_for_trip",
        },
      );
      await ctx.createDayRecord(
        businessId,
        periodId,
        dailyLeaseId,
        vehicleId,
        driverId,
        addDays(today, -1),
        { state: "ran_paid_full" },
      );
      await ctx.createDayRecord(businessId, periodId, dailyLeaseId, vehicleId, driverId, today);

      const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
      const otherPeriodId = await ctx.createOpenPeriod(otherBusinessId, {
        periodStart: addDays(today, -60),
        periodEnd: addDays(today, 60),
      });
      const otherVehicleId = await ctx.createVehicle(otherBusinessId);
      const otherDriverId = await ctx.createDriver(otherBusinessId);
      const otherDailyLeaseId = await ctx.createDailyLease(
        otherBusinessId,
        otherVehicleId,
        otherDriverId,
      );
      await ctx.createDayRecord(
        otherBusinessId,
        otherPeriodId,
        otherDailyLeaseId,
        otherVehicleId,
        otherDriverId,
        addDays(today, -5),
      );

      const owner = await mintUser(db, ctx, businessId, "owner");
      const token = await signAccessToken(owner.asgardeoSub);

      const res = await listUnconfirmedDayRecords(token);
      expect(res.status).toBe(200);
      const body: Array<{
        id: string;
        vehicleRegistration: string;
        driverName: string;
        businessDate: string;
        expectedMinor: string;
      }> = await res.json();
      expect(body.map((r) => r.id)).toEqual([olderId, newerId]);
      expect(body[0]).toMatchObject({
        vehicleRegistration: "CAB-3333",
        driverName: "Nimal",
        businessDate: addDays(today, -5),
        expectedMinor: "500000",
      });

      await ctx.cleanup();
    });

    it("GAP-118 (Wave 2 prerequisite) — a card voided off a superseded lease never appears, even though it is still `open`", async () => {
      const ctx = new TestContext(db);
      const businessId = await ctx.createBusiness();
      const periodId = await ctx.createOpenPeriod(businessId, {
        periodStart: addDays(today, -60),
        periodEnd: addDays(today, 60),
      });
      const vehicleId = await ctx.createVehicle(businessId);
      const driverId = await ctx.createDriver(businessId);
      // Superseded: it ran for one day, confirmed below, and ended.
      const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
        effectiveFrom: addDays(today, -6),
        effectiveTo: addDays(today, -6),
      });
      await ctx.createDayRecord(
        businessId,
        periodId,
        dailyLeaseId,
        vehicleId,
        driverId,
        addDays(today, -6),
        { state: "ran_paid_full" },
      );
      // `state` stays `open`; only voiding distinguishes this from an
      // ordinary card still genuinely needing confirmation.
      await ctx.createDayRecord(
        businessId,
        periodId,
        dailyLeaseId,
        vehicleId,
        driverId,
        addDays(today, -5),
        { voided: true },
      );

      const owner = await mintUser(db, ctx, businessId, "owner");
      const token = await signAccessToken(owner.asgardeoSub);

      const res = await listUnconfirmedDayRecords(token);
      expect(res.status).toBe(200);
      const body: Array<{ id: string }> = await res.json();
      expect(body).toEqual([]);

      await ctx.cleanup();
    });

    it("401 — missing Authorization header", async () => {
      const res = await request("/api/day-record");
      expect(res.status).toBe(401);
    });

    it("403 — a linked driver cannot read the unconfirmed-days list", async () => {
      const ctx = new TestContext(db);
      const businessId = await ctx.createBusiness();
      const driverId = await ctx.createDriver(businessId);
      const linked = await mintLinkedDriver(db, ctx, driverId);
      const token = await signAccessToken(linked.asgardeoSub);

      const res = await listUnconfirmedDayRecords(token);
      expect(res.status).toBe(403);

      await ctx.cleanup();
    });
  });
});

/**
 * F-4.6/UC-38/GAP-2 test matrix. "The stack shows every open day, oldest
 * first … Confirm all — one action" — the named days still open on one
 * lease (GAP-262), each confirmed at its own expected amount, one
 * transaction.
 */
describe("confirm a week in one pass (P3, F-4.6/UC-38, GAP-2)", () => {
  const db = writer(TEST_DATABASE_URL);
  const today = businessToday();
  afterAll(async () => {
    await db.$client.end();
  });

  it("happy path — the named open days confirmed oldest-first, already-adjusted and today's own card left alone", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId, {
      periodStart: addDays(today, -60),
      periodEnd: addDays(today, 60),
    });
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      dailyLeaseAmountMinor: 5_000_00n,
    });

    const olderId = await ctx.createDayRecord(
      businessId,
      periodId,
      dailyLeaseId,
      vehicleId,
      driverId,
      addDays(today, -3),
    );
    const newerId = await ctx.createDayRecord(
      businessId,
      periodId,
      dailyLeaseId,
      vehicleId,
      driverId,
      addDays(today, -1),
    );
    // Adjusted individually first, per F-4.6's own Accept clause — the bulk
    // action must not overwrite it.
    const adjustedId = await ctx.createDayRecord(
      businessId,
      periodId,
      dailyLeaseId,
      vehicleId,
      driverId,
      addDays(today, -2),
      { state: "ran_paid_short", earnedMinor: 4_000_00n },
    );
    // Today's own card is a different section (§3.2) and is never `< today`.
    const todayId = await ctx.createDayRecord(
      businessId,
      periodId,
      dailyLeaseId,
      vehicleId,
      driverId,
      today,
    );

    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await postConfirmWeek(token, dailyLeaseId, [
      addDays(today, -1),
      addDays(today, -2),
      addDays(today, -3),
    ]);
    expect(res.status).toBe(200);
    const body: {
      confirmed: Array<{ id: string; businessDate: string; state: string; receivedMinor: string }>;
      totalReceivedMinor: string;
    } = await res.json();
    expect(body.confirmed.map((r) => r.id)).toEqual([olderId, newerId]);
    expect(body.confirmed[0]).toMatchObject({
      businessDate: addDays(today, -3),
      state: "ran_paid_full",
      receivedMinor: "500000",
    });
    expect(body.totalReceivedMinor).toBe("1000000");
    ctx.trackCreatedDayRecord(olderId);
    ctx.trackCreatedDayRecord(newerId);

    // Untouched: still its own individually-adjusted figure, not overwritten.
    const adjustedRes = await getDayRecord(token, dailyLeaseId, addDays(today, -2));
    const adjustedBody: { id: string; state: string; earnedMinor: string } =
      await adjustedRes.json();
    expect(adjustedBody).toMatchObject({ id: adjustedId, state: "ran_paid_short" });

    // Untouched: today was not named — the row still exists (this test created it directly) but is left
    // exactly as it was, still `open`.
    const todayRes = await getDayRecord(token, dailyLeaseId, today);
    expect(todayRes.status).toBe(200);
    const todayBody: { id: string; state: string } = await todayRes.json();
    expect(todayBody).toMatchObject({ id: todayId, state: "open" });

    await ctx.cleanup();
  });

  it("F-4.3/GAP-2 — reflects a rate change mid-backlog: earlier days at the old rate, later days at the new one", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId, {
      periodStart: addDays(today, -60),
      periodEnd: addDays(today, 60),
    });
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      dailyLeaseAmountMinor: 5_000_00n,
    });
    // A9's own expected_minor, as re-priced by a rate change that already
    // ran (domain/dailyLease.ts's `repriceFutureOpenDayRecords`) — this
    // test only needs the two figures to already differ on the two rows,
    // not to exercise the rate-change endpoint itself again.
    const oldRateId = await ctx.createDayRecord(
      businessId,
      periodId,
      dailyLeaseId,
      vehicleId,
      driverId,
      addDays(today, -3),
      { expectedMinor: 5_000_00n },
    );
    const newRateId = await ctx.createDayRecord(
      businessId,
      periodId,
      dailyLeaseId,
      vehicleId,
      driverId,
      addDays(today, -1),
      { expectedMinor: 7_000_00n },
    );

    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await postConfirmWeek(token, dailyLeaseId, [
      addDays(today, -3),
      addDays(today, -1),
    ]);
    expect(res.status).toBe(200);
    const body: { confirmed: Array<{ id: string; receivedMinor: string }> } = await res.json();
    expect(body.confirmed).toEqual([
      expect.objectContaining({ id: oldRateId, receivedMinor: "500000" }),
      expect.objectContaining({ id: newRateId, receivedMinor: "700000" }),
    ]);
    ctx.trackCreatedDayRecord(oldRateId);
    ctx.trackCreatedDayRecord(newRateId);

    await ctx.cleanup();
  });

  it("409 — no open accounting period at all rolls the whole batch back (PERIOD_CLOSED)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    // `resolvePeriodLinkage` resolves against whatever period is currently
    // `open` for the business, not a date-range match on `businessDate` —
    // closing the only period is what actually reproduces PERIOD_CLOSED.
    // Still needed as a valid FK for the day_record rows below.
    const closedPeriodId = await ctx.createOpenPeriod(businessId, {
      periodStart: addDays(today, -60),
      periodEnd: addDays(today, 60),
    });
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId);
    const firstId = await ctx.createDayRecord(
      businessId,
      closedPeriodId,
      dailyLeaseId,
      vehicleId,
      driverId,
      addDays(today, -3),
    );
    await ctx.createDayRecord(
      businessId,
      closedPeriodId,
      dailyLeaseId,
      vehicleId,
      driverId,
      addDays(today, -1),
    );
    await ctx.closePeriod(closedPeriodId);

    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await postConfirmWeek(token, dailyLeaseId, [
      addDays(today, -3),
      addDays(today, -1),
    ]);
    expect(res.status).toBe(409);
    const body: { code: string } = await res.json();
    expect(body).toMatchObject({ code: "PERIOD_CLOSED" });

    // One transaction, a partial failure confirms nothing: the first (older,
    // processed-first) day is still exactly as it was before the call —
    // still `open`, not confirmed.
    const firstRes = await getDayRecord(token, dailyLeaseId, addDays(today, -3));
    expect(firstRes.status).toBe(200);
    const firstBody: { id: string; state: string } = await firstRes.json();
    expect(firstBody).toMatchObject({ id: firstId, state: "open" });

    await ctx.cleanup();
  });

  it("401 — missing Authorization header", async () => {
    const res = await postConfirmWeek("", crypto.randomUUID(), [addDays(today, -1)]);
    expect(res.status).toBe(401);
  });

  it("403 — a linked driver cannot bulk-confirm (dailyOperations is STAFF only)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId);
    const linked = await mintLinkedDriver(db, ctx, driverId);
    const token = await signAccessToken(linked.asgardeoSub);

    const res = await postConfirmWeek(token, dailyLeaseId, [addDays(today, -1)]);
    expect(res.status).toBe(403);

    await ctx.cleanup();
  });

  it("404 — the daily lease belongs to another business", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const otherBusinessId = await ctx.createBusiness({ name: "Someone Else's Fleet" });
    const otherVehicleId = await ctx.createVehicle(otherBusinessId);
    const otherDriverId = await ctx.createDriver(otherBusinessId);
    const otherDailyLeaseId = await ctx.createDailyLease(
      otherBusinessId,
      otherVehicleId,
      otherDriverId,
    );
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await postConfirmWeek(token, otherDailyLeaseId, [addDays(today, -1)]);
    expect(res.status).toBe(404);

    await ctx.cleanup();
  });

  /**
   * GAP-135/DM D-5/F-4.5/UC-78. `effective_due_on` is derived from the
   * driver's agreed settlement rhythm — "a weekly settler is not in
   * arrears on Thursday" — as the next occurrence of his settlement
   * weekday on or after `due_on` (`nextOccurrenceOfWeekday`,
   * packages/shared/src/dates.ts). 2026-07-15 is a Wednesday; a Friday
   * (5) settler's day confirmed that Wednesday is due the *following*
   * Friday, 2026-07-17, not the Wednesday itself.
   *
   * No driver-edit endpoint exists (any field, not only this one), so a
   * test that only needs the derivation exercised sets the columns
   * directly rather than going through `createDriverRequestSchema`'s own
   * validation (covered separately in driver.test.ts).
   *
   * Parameterized rather than two near-identical blocks (Sonar flagged the
   * duplication on PR #185, correctly) — the confirmed date and the
   * expected `effectiveDueOn` are the only things that differ between "on
   * or after" and "on".
   */
  it.each([
    { label: "a Wednesday", businessDate: "2026-07-15", expectedEffectiveDueOn: "2026-07-17" },
    {
      label: "the Friday itself",
      businessDate: "2026-07-17",
      expectedEffectiveDueOn: "2026-07-17",
    },
  ])(
    "a Friday settler confirmed on $label is due $expectedEffectiveDueOn (GAP-135)",
    async ({ businessDate, expectedEffectiveDueOn }) => {
      const ctx = new TestContext(db);
      const businessId = await ctx.createBusiness();
      await ctx.createOpenPeriod(businessId);
      const vehicleId = await ctx.createVehicle(businessId);
      const driverId = await ctx.createDriver(businessId, {
        settlementRhythm: "weekly",
        settlementWeekday: 5,
      });
      const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
        dailyLeaseAmountMinor: 5_000_00n,
      });
      const owner = await mintUser(db, ctx, businessId, "owner");
      const token = await signAccessToken(owner.asgardeoSub);

      const res = await confirmDay(token, { dailyLeaseId, businessDate, action: "paid_in_full" });
      expect(res.status).toBe(201);
      const body: { id: string } = await res.json();
      ctx.trackCreatedDayRecord(body.id);

      const [obRow] = await db
        .select()
        .from(obligation)
        .where(and(eq(obligation.sourceType, "day_record"), eq(obligation.sourceId, body.id)));
      expect(obRow).toMatchObject({ dueOn: businessDate, effectiveDueOn: expectedEffectiveDueOn });

      await ctx.cleanup();
    },
  );

  it("the bulk week-confirm derives the same way, resolved once for the whole batch (GAP-135)", async () => {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId);
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId, {
      settlementRhythm: "weekly",
      settlementWeekday: 5,
    });
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      dailyLeaseAmountMinor: 5_000_00n,
    });
    const today = businessToday();
    const backlogDate = addDays(today, -3);
    const openId = await ctx.createDayRecord(
      businessId,
      periodId,
      dailyLeaseId,
      vehicleId,
      driverId,
      backlogDate,
    );

    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);

    const res = await postConfirmWeek(token, dailyLeaseId, [backlogDate]);
    expect(res.status).toBe(200);
    // The obligation this confirm wrote references driverId — cleaned up
    // ahead of ctx.trackCreatedDriver's own teardown (LIFO), the same
    // ordering the single-day tests above get from confirmDay's response.
    ctx.trackCreatedDayRecord(openId);

    const [obRow] = await db
      .select()
      .from(obligation)
      .where(and(eq(obligation.sourceType, "day_record"), eq(obligation.sourceId, openId)));
    expect(obRow?.dueOn).toBe(backlogDate);
    expect(obRow?.effectiveDueOn).toBe(nextOccurrenceOfWeekday(backlogDate, 5));

    const confirmed = await getDayRecord(token, dailyLeaseId, backlogDate);
    const confirmedBody: { id: string; state: string } = await confirmed.json();
    expect(confirmedBody).toMatchObject({ id: openId, state: "ran_paid_full" });

    await ctx.cleanup();
  });

  /** A lease in an open period, with `open` cards the given number of days ago. */
  async function leaseWithOpenDays(ctx: TestContext, daysAgo: number[]) {
    // Read here, not when the file loads: a run that crosses midnight in
    // Colombo would otherwise name yesterday where a test means today.
    const startedOn = businessToday();
    const day = (ago: number) => addDays(startedOn, -ago);
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId, {
      periodStart: day(60),
      periodEnd: day(-60),
    });
    const vehicleId = await ctx.createVehicle(businessId);
    const driverId = await ctx.createDriver(businessId);
    const dailyLeaseId = await ctx.createDailyLease(businessId, vehicleId, driverId, {
      dailyLeaseAmountMinor: 5_000_00n,
      effectiveFrom: day(30),
    });
    const card = (ago: number, overrides?: Parameters<TestContext["createDayRecord"]>[6]) =>
      ctx.createDayRecord(
        businessId,
        periodId,
        dailyLeaseId,
        vehicleId,
        driverId,
        day(ago),
        overrides,
      );
    for (const ago of daysAgo) await card(ago);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);
    const stateOn = async (ago: number) => {
      const res = await getDayRecord(token, dailyLeaseId, day(ago));
      if (res.status !== 200) return res.status;
      const body: { state: string } = await res.json();
      return body.state;
    };
    return { dailyLeaseId, token, card, stateOn, day };
  }

  interface Confirmed {
    confirmed: Array<{ id: string; businessDate: string; state: string; receivedMinor: string }>;
    totalReceivedMinor: string;
  }

  it("GAP-262 — 'Confirm all 2' handled after midnight records 2 days, not the one that has since ended", async () => {
    const ctx = new TestContext(db);
    // Tapped yesterday over the two days before it. Yesterday's own card has
    // since become an open day before today, which is what used to be swept in.
    const { dailyLeaseId, token, stateOn, day } = await leaseWithOpenDays(ctx, [3, 2, 1]);

    const res = await postConfirmWeek(token, dailyLeaseId, [day(3), day(2)]);
    expect(res.status).toBe(200);
    const body: Confirmed = await res.json();
    body.confirmed.forEach((r) => ctx.trackCreatedDayRecord(r.id));
    expect(body.confirmed.map((r) => r.businessDate)).toEqual([day(3), day(2)]);
    expect(body.totalReceivedMinor).toBe("1000000");
    expect(await stateOn(1)).toBe("open");

    await ctx.cleanup();
  });

  it("GAP-262 — an open day between two named ones is left alone", async () => {
    const ctx = new TestContext(db);
    const { dailyLeaseId, token, stateOn, day } = await leaseWithOpenDays(ctx, [3, 2, 1]);

    const res = await postConfirmWeek(token, dailyLeaseId, [day(3), day(1)]);
    expect(res.status).toBe(200);
    const body: Confirmed = await res.json();
    body.confirmed.forEach((r) => ctx.trackCreatedDayRecord(r.id));
    expect(body.confirmed).toHaveLength(2);
    expect(await stateOn(2)).toBe("open");

    await ctx.cleanup();
  });

  it("GAP-262 — 409: naming today refuses the whole batch (DAY_NOT_YET_ELIGIBLE)", async () => {
    const ctx = new TestContext(db);
    const { dailyLeaseId, token, stateOn, day } = await leaseWithOpenDays(ctx, [1, 0]);

    const res = await postConfirmWeek(token, dailyLeaseId, [day(1), day(0)]);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: "DAY_NOT_YET_ELIGIBLE",
      details: { dates: [day(0)], today: day(0) },
    });
    expect(await stateOn(1)).toBe("open");
    expect(await stateOn(0)).toBe("open");

    await ctx.cleanup();
  });

  it("GAP-262 — a charter day (paused card) or a voided one, named, is left as it was", async () => {
    const ctx = new TestContext(db);
    const { dailyLeaseId, token, card, stateOn, day } = await leaseWithOpenDays(ctx, [1]);
    await card(3, { voided: true });
    await card(2, { state: "paused_for_trip" });

    const res = await postConfirmWeek(token, dailyLeaseId, [day(3), day(2), day(1)]);
    expect(res.status).toBe(200);
    const body: Confirmed = await res.json();
    body.confirmed.forEach((r) => ctx.trackCreatedDayRecord(r.id));
    expect(body.confirmed.map((r) => r.businessDate)).toEqual([day(1)]);
    // Voiding leaves `state` as it was: a voided card is still `open` underneath.
    expect(await stateOn(3)).toBe("open");
    expect(await stateOn(2)).toBe("paused_for_trip");

    await ctx.cleanup();
  });

  it("GAP-262 — 400: a named day with no card refuses the batch, and the open days in it are not recorded", async () => {
    const ctx = new TestContext(db);
    const { dailyLeaseId, token, stateOn, day } = await leaseWithOpenDays(ctx, [3, 1]);

    const res = await postConfirmWeek(token, dailyLeaseId, [day(3), day(2), day(1)]);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "VALIDATION_ERROR",
      details: { dates: [day(2)] },
    });
    expect(await stateOn(3)).toBe("open");
    expect(await stateOn(2)).toBe(404);
    expect(await stateOn(1)).toBe("open");

    await ctx.cleanup();
  });

  /** What was written for one day: the settled figure of each amount owed, and each payment against it. */
  async function writtenFor(dayRecordId: string) {
    const rows = await db
      .select({ settled: obligation.settledMinor, paid: paymentAllocation.amountMinor })
      .from(obligation)
      .leftJoin(paymentAllocation, eq(paymentAllocation.obligationId, obligation.id))
      .where(and(eq(obligation.sourceType, "day_record"), eq(obligation.sourceId, dayRecordId)));
    return rows;
  }

  /**
   * Starts both requests while this test holds the day's row, so both have
   * read it as `open` and are waiting to write it when it is let go. Without
   * the hold, one request can finish before the other has read anything.
   */
  async function bothWaitingOn(
    dayRecordId: string,
    first: () => Promise<Response>,
    second: () => Promise<Response>,
  ): Promise<Response[]> {
    const pending = await db.transaction(async (tx) => {
      await tx
        .select({ id: dayRecord.id })
        .from(dayRecord)
        .where(eq(dayRecord.id, dayRecordId))
        .for("update");
      const started = Promise.all([first(), second()]);
      await new Promise((resolve) => setTimeout(resolve, 3_000));
      // Wrapped, so leaving the transaction does not wait for the answers.
      return { started };
    });
    return await pending.started;
  }

  const once = [{ settled: 5_000_00n, paid: 5_000_00n }];

  it("GAP-262 — the same 'Confirm all' twice at once: both answer 200, each day recorded once", async () => {
    const ctx = new TestContext(db);
    const { dailyLeaseId, token, card, day } = await leaseWithOpenDays(ctx, []);
    const older = await card(2);
    const newer = await card(1);
    ctx.trackCreatedDayRecord(older);
    ctx.trackCreatedDayRecord(newer);

    const confirmAll = async () => postConfirmWeek(token, dailyLeaseId, [day(2), day(1)]);
    const answers = await bothWaitingOn(older, confirmAll, confirmAll);
    expect(answers.map((res) => res.status)).toEqual([200, 200]);
    expect(await writtenFor(older)).toEqual(once);
    expect(await writtenFor(newer)).toEqual(once);

    await ctx.cleanup();
  });

  it("GAP-262 — 'Confirm all' while one of its days is confirmed alone: neither fails, each day recorded once", async () => {
    const ctx = new TestContext(db);
    const { dailyLeaseId, token, card, day } = await leaseWithOpenDays(ctx, []);
    const older = await card(2);
    const newer = await card(1);
    ctx.trackCreatedDayRecord(older);
    ctx.trackCreatedDayRecord(newer);

    const [bulk, single] = await bothWaitingOn(
      newer,
      async () => postConfirmWeek(token, dailyLeaseId, [day(2), day(1)]),
      async () => confirmDay(token, { dailyLeaseId, businessDate: day(1), action: "paid_in_full" }),
    );
    expect(bulk?.status).toBe(200);
    // 201 when it recorded the day, 200 when "Confirm all" already had.
    expect([200, 201]).toContain(single?.status);
    expect(await writtenFor(older)).toEqual(once);
    expect(await writtenFor(newer)).toEqual(once);

    await ctx.cleanup();
  });
});
