import type { BusinessDate } from "@fleetsettle/shared";
import { and, asc, eq, isNull } from "drizzle-orm";
import { expect } from "vitest";
import type { Writer } from "../../src/db/client.js";
import {
  billingPeriod,
  deposit,
  depositMovement,
  lease,
  obligation,
  odometerReading,
  vehicleDayAllocation,
} from "../../src/db/schema.js";
import { mintUser, signAccessToken } from "./auth.js";
import { post } from "./client.js";
import { day, idOf } from "./day-cards.js";
import type { TestContext } from "./factories.js";

/** What the GAP-278 test files share: one vehicle, two customers, and a rental with every part that is written with it. */

export interface RentalSetup {
  businessId: string;
  periodId: string;
  vehicleId: string;
  nimal: string;
  kamala: string;
  token: string;
}
type Setup = RentalSetup;
export type Dates = [start: BusinessDate, end?: BusinessDate];
interface Refusal {
  code: string;
  error: string;
  details?: Record<string, unknown>;
}

export function rentals(db: Writer, ctx: TestContext) {
  async function setup(): Promise<Setup> {
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId, {
      periodStart: day(-20),
      periodEnd: day(300),
    });
    const vehicleId = await ctx.createVehicle(businessId);
    await ctx.setVehicleArrangement(vehicleId, "A", { effectiveFrom: "2025-01-01" });
    const nimal = await ctx.createCustomer(businessId, { name: "Nimal Perera" });
    const kamala = await ctx.createCustomer(businessId, { name: "Kamala Silva" });
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);
    return { businessId, periodId, vehicleId, nimal, kamala, token };
  }
  /** Every part of a rental that is written with it: a due, a deposit, a handover reading. */
  const rentalOf = (f: Setup, customerId: string, [startDate, endDate]: Dates) => ({
    vehicleId: f.vehicleId,
    customerId,
    startDate,
    ...(endDate !== undefined ? { endDate } : {}),
    billingDay: 1,
    rentAmountMinor: "7000000",
    depositAmountMinor: "2000000",
    mileageDailyLimitKm: 100,
    mileageExcessRateMinor: "5000",
    odometerReadingKm: 1000,
    odometerSource: "in_person",
  });
  const tryStart = (f: Setup, customerId: string, ...dates: Dates) =>
    post("/api/lease", f.token, rentalOf(f, customerId, dates));

  async function start(f: Setup, customerId: string, ...dates: Dates) {
    const res = await tryStart(f, customerId, ...dates);
    if (res.status !== 201) throw new Error(`the rental was refused: ${await res.text()}`);
    const id = await idOf(res);
    ctx.trackCreatedLease(id);
    return id;
  }

  async function refused(res: Response): Promise<Refusal> {
    const body: Refusal = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(409);
    return body;
  }

  async function closeOn(f: Setup, leaseId: string, closingDate: BusinessDate) {
    return post(`/api/lease/${leaseId}/close`, f.token, { closingDate, finalPeriodMode: "full" });
  }

  /** Everything starting a rental writes, counted for one business. */
  async function written(f: Setup) {
    const count = (rows: unknown[]) => rows.length;
    const [leases, dues, deposits, movements, readings, periods, days] = await Promise.all([
      db.select({ id: lease.id }).from(lease).where(eq(lease.businessId, f.businessId)),
      db
        .select({ id: obligation.id })
        .from(obligation)
        .where(eq(obligation.businessId, f.businessId)),
      db.select({ id: deposit.id }).from(deposit).where(eq(deposit.businessId, f.businessId)),
      db
        .select({ id: depositMovement.id })
        .from(depositMovement)
        .where(eq(depositMovement.businessId, f.businessId)),
      db
        .select({ id: odometerReading.id })
        .from(odometerReading)
        .where(eq(odometerReading.businessId, f.businessId)),
      db
        .select({ id: billingPeriod.id })
        .from(billingPeriod)
        .innerJoin(lease, eq(lease.id, billingPeriod.leaseId))
        .where(eq(lease.businessId, f.businessId)),
      reserved(f),
    ]);
    return {
      leases: count(leases),
      dues: count(dues),
      deposits: count(deposits),
      movements: count(movements),
      readings: count(readings),
      periods: count(periods),
      days: count(days),
    };
  }

  async function reserved(f: Setup) {
    return db
      .select({
        date: vehicleDayAllocation.businessDate,
        by: vehicleDayAllocation.sourceId,
        isHold: vehicleDayAllocation.isHold,
      })
      .from(vehicleDayAllocation)
      .where(
        and(eq(vehicleDayAllocation.vehicleId, f.vehicleId), isNull(vehicleDayAllocation.voidedAt)),
      )
      .orderBy(asc(vehicleDayAllocation.businessDate));
  }
  async function daysOf(f: Setup, sourceId: string) {
    return (await reserved(f)).filter((r) => r.by === sourceId).map((r) => r.date);
  }
  const holderOn = async (f: Setup, date: string) =>
    (await reserved(f)).filter((r) => r.date === date).map((r) => r.by);

  async function bookTrip(
    f: Setup,
    startDate: BusinessDate,
    endDate: BusinessDate,
    asHold = false,
  ) {
    const res = await post("/api/trip", f.token, {
      vehicleId: f.vehicleId,
      customerId: f.kamala,
      startDate,
      endDate,
      destination: "Kandy",
      asHold,
    });
    if (res.status !== 201) throw new Error(`the trip was refused: ${await res.text()}`);
    const id = await idOf(res);
    ctx.trackCreatedTrip(id);
    return id;
  }

  return {
    bookTrip,
    closeOn,
    daysOf,
    holderOn,
    refused,
    rentalOf,
    reserved,
    setup,
    start,
    tryStart,
    written,
  };
}
