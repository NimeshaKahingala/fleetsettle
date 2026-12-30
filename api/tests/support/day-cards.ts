import { addDays, businessToday, type BusinessDate, type Minor } from "@fleetsettle/shared";
import { and, asc, eq, isNull } from "drizzle-orm";
import type { Writer } from "../../src/db/client.js";
import { dayRecord, leaseDayException, obligation, payment } from "../../src/db/schema.js";
import { startDailyLease } from "../../src/domain/dailyLease.js";
import { mintUser, signAccessToken } from "./auth.js";
import { get, post } from "./client.js";
import type { TestContext } from "./factories.js";

/** What the GAP-276 test files share. Each takes its file's own `db`. */

/** A request takes 2-4 seconds against the CI database, and these tests make many. */
export const SLOW = { timeout: 90_000 };

export const daysBetween = (from: BusinessDate, to: BusinessDate): BusinessDate[] => {
  const days: BusinessDate[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
};

export async function liveCards(db: Writer, dailyLeaseId: string) {
  return db
    .select({
      id: dayRecord.id,
      businessDate: dayRecord.businessDate,
      state: dayRecord.state,
      expectedMinor: dayRecord.expectedMinor,
      postedPeriodId: dayRecord.postedPeriodId,
    })
    .from(dayRecord)
    .where(and(eq(dayRecord.dailyLeaseId, dailyLeaseId), isNull(dayRecord.voidedAt)))
    .orderBy(asc(dayRecord.businessDate));
}

export async function idOf(res: Response): Promise<string> {
  const body: { id: string } = await res.json();
  return body.id;
}

/** Every amount owed and every payment this business has: "nothing was recorded" means both are empty. */
export async function moneyOf(db: Writer, businessId: string) {
  const owed = await db
    .select({ amount: obligation.amountMinor })
    .from(obligation)
    .where(and(eq(obligation.businessId, businessId), eq(obligation.sourceType, "day_record")))
    .orderBy(asc(obligation.dueOn));
  const paid = await db
    .select({ amount: payment.amountMinor })
    .from(payment)
    .where(eq(payment.businessId, businessId))
    .orderBy(asc(payment.occurredOn));
  return { owed: owed.map((r) => r.amount), paid: paid.map((r) => r.amount) };
}
export const nothing = { owed: [], paid: [] };

export async function fleet(
  db: Writer,
  ctx: TestContext,
  period: { periodStart: string; periodEnd: string },
) {
  const businessId = await ctx.createBusiness();
  const periodId = await ctx.createOpenPeriod(businessId, period);
  const vehicleId = await ctx.createVehicle(businessId);
  await ctx.setVehicleArrangement(vehicleId, "B", { effectiveFrom: "2025-01-01" });
  const driverId = await ctx.createDriver(businessId);
  const { userId, asgardeoSub } = await mintUser(db, ctx, businessId, "owner");
  const token = await signAccessToken(asgardeoSub);
  return { businessId, periodId, vehicleId, driverId, userId, token };
}
export type Fleet = Awaited<ReturnType<typeof fleet>>;

export async function startLease(
  db: Writer,
  ctx: TestContext,
  f: Fleet,
  effectiveFrom: BusinessDate,
  today: BusinessDate = effectiveFrom,
  effectiveTo?: BusinessDate,
  patternType: "every_day" | "alternate" = "every_day",
) {
  const { dailyLeaseId } = await startDailyLease(db, {
    businessId: f.businessId,
    vehicleId: f.vehicleId,
    driverId: f.driverId,
    patternType,
    effectiveFrom,
    ...(effectiveTo !== undefined ? { effectiveTo } : {}),
    dailyLeaseAmountMinor: 5_000_00n as Minor,
    today,
    userId: f.userId,
  });
  ctx.trackCreatedDailyLease(dailyLeaseId);
  return dailyLeaseId;
}

/** A lease whose days have no cards: the job never ran. */
export async function leaseWithNoCards(
  ctx: TestContext,
  f: Fleet,
  effectiveFrom: BusinessDate,
  effectiveTo?: BusinessDate,
) {
  const dailyLeaseId = await ctx.createDailyLease(f.businessId, f.vehicleId, f.driverId, {
    effectiveFrom,
    ...(effectiveTo !== undefined ? { effectiveTo } : {}),
  });
  ctx.trackGeneratedDailyLeaseCards(dailyLeaseId);
  return dailyLeaseId;
}

export const confirmPaid = (f: Fleet, dailyLeaseId: string, businessDate: string) =>
  post("/api/day-record/confirm", f.token, { dailyLeaseId, businessDate, action: "paid_in_full" });

export async function changeDriver(
  ctx: TestContext,
  f: Fleet,
  dailyLeaseId: string,
  effectiveFrom: BusinessDate,
) {
  const driverId = await ctx.createDriver(f.businessId, { name: "Next Driver" });
  const res = await post(`/api/daily-lease/${dailyLeaseId}/change-driver`, f.token, {
    driverId,
    effectiveFrom,
  });
  if (res.status !== 201) throw new Error(`the driver change was refused: ${await res.text()}`);
  const next = await idOf(res);
  ctx.trackCreatedDailyLease(next);
  return next;
}

export async function skipDay(
  f: Fleet,
  dailyLeaseId: string,
  exceptionDate: BusinessDate,
  reason?: string,
) {
  const res = await post(`/api/daily-lease/${dailyLeaseId}/exception`, f.token, {
    exceptionDate,
    ...(reason !== undefined ? { reason } : {}),
  });
  if (res.status !== 201) throw new Error(`the skip was refused: ${await res.text()}`);
  return idOf(res);
}
export const undoSkip = (f: Fleet, dailyLeaseId: string, exceptionId: string, reason = "It ran") =>
  post(`/api/daily-lease/${dailyLeaseId}/exception/${exceptionId}/void`, f.token, { reason });

/** Every skip ever made on this daily lease, undone ones too, by day and then oldest first. */
export const skipRecords = (db: Writer, dailyLeaseId: string) =>
  db
    .select()
    .from(leaseDayException)
    .where(eq(leaseDayException.dailyLeaseId, dailyLeaseId))
    .orderBy(asc(leaseDayException.exceptionDate), asc(leaseDayException.createdAt));

/** What Home lists under "Earlier days". */
export async function earlierDays(f: Fleet) {
  const res = await get("/api/day-record", f.token);
  if (res.status !== 200) throw new Error(`Earlier days answered ${res.status.toString()}`);
  const rows: { id: string; dailyLeaseId: string; businessDate: string; expectedMinor: string }[] =
    await res.json();
  return rows;
}

/** Today's cards on Home, and what it adds them up to as today's expected. */
export async function homeToday(f: Pick<Fleet, "token">) {
  const res = await get("/api/daily-lease", f.token);
  if (res.status !== 200) throw new Error(`today's cards answered ${res.status.toString()}`);
  const rows: { id: string; dailyLeaseAmountMinor: string }[] = await res.json();
  return {
    ids: rows.map((r) => r.id),
    expected: rows.reduce((sum, r) => sum + BigInt(r.dailyLeaseAmountMinor), 0n),
  };
}

export async function bookTrip(
  ctx: TestContext,
  f: Fleet,
  startDate: BusinessDate,
  endDate: BusinessDate = startDate,
  asHold = false,
) {
  const res = await post("/api/trip", f.token, {
    vehicleId: f.vehicleId,
    startDate,
    endDate,
    agreedAmountMinor: "0",
    driverFeeMinor: "0",
    ...(asHold ? { asHold } : {}),
  });
  if (res.status !== 201) throw new Error(`the trip was refused: ${await res.text()}`);
  const tripId = await idOf(res);
  ctx.trackCreatedTrip(tripId);
  return tripId;
}

export const didNotRun = (f: Fleet, dailyLeaseId: string, businessDate: BusinessDate) =>
  post("/api/day-record/confirm", f.token, {
    dailyLeaseId,
    businessDate,
    action: "did_not_run",
    lostReason: "driver_ill",
  });

export async function unconfirmedAtClose(f: Fleet) {
  const res = await get("/api/accounting-period/checklist", f.token);
  if (res.status !== 200) throw new Error(`the checklist answered ${res.status.toString()}`);
  const body: { checklist: { unconfirmedDays: number } } = await res.json();
  return body.checklist.unconfirmedDays;
}

export async function closeMonth(ctx: TestContext, f: Fleet) {
  const res = await post("/api/accounting-period/close", f.token, { periodId: f.periodId });
  if (res.status !== 200) throw new Error(`the close answered ${res.status.toString()}`);
  const body: { newPeriod: { id: string }; checklist: { unconfirmedDays: number } } =
    await res.json();
  ctx.trackCreatedPeriod(body.newPeriod.id);
  return body;
}

const today = businessToday();
/** Days counted from the business's today. */
export const day = (offset: number): BusinessDate => addDays(today, offset);
/** The open month around today, and nothing after it, so a count of days is a count of days gone. */
export const AROUND_TODAY = { periodStart: day(-15), periodEnd: today };
