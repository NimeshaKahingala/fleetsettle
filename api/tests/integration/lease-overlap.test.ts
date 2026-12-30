import { businessToday, type BusinessDate } from "@fleetsettle/shared";
import { and, asc, eq, isNull } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import {
  billingPeriod,
  deposit,
  depositMovement,
  lease,
  obligation,
  odometerReading,
  vehicleDayAllocation,
} from "../../src/db/schema.js";
import { generateDayCards } from "../../src/domain/day-card-generation.js";
import { mintLinkedDriver, mintUser, signAccessToken } from "../support/auth.js";
import { post } from "../support/client.js";
import { day, idOf, SLOW } from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/**
 * GAP-278, INV-29: two rentals of one vehicle never have the same day, and a
 * rental never starts on a day a trip or a daily lease has.
 */

const db = writer(TEST_DATABASE_URL);
const ctx = new TestContext(db);
afterAll(async () => {
  await ctx.cleanup();
  await db.$client.end();
}, 120_000);

/** The last day the calendar is reserved to: 90 days, today included. */
const HORIZON_END = day(89);

async function setup() {
  const businessId = await ctx.createBusiness();
  await ctx.createOpenPeriod(businessId, { periodStart: day(-20), periodEnd: day(300) });
  const vehicleId = await ctx.createVehicle(businessId);
  await ctx.setVehicleArrangement(vehicleId, "A", { effectiveFrom: "2025-01-01" });
  const nimal = await ctx.createCustomer(businessId, { name: "Nimal Perera" });
  const kamala = await ctx.createCustomer(businessId, { name: "Kamala Silva" });
  const owner = await mintUser(db, ctx, businessId, "owner");
  const token = await signAccessToken(owner.asgardeoSub);
  return { businessId, vehicleId, nimal, kamala, token };
}
type Setup = Awaited<ReturnType<typeof setup>>;

type Dates = [start: BusinessDate, end?: BusinessDate];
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

interface Refusal {
  code: string;
  error: string;
  details?: Record<string, unknown>;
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

async function bookTrip(f: Setup, startDate: BusinessDate, endDate: BusinessDate, asHold = false) {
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

describe("a second rental over the same days", SLOW, () => {
  it("is refused, names the rental that has them, and records nothing", async () => {
    const f = await setup();
    const first = await start(f, f.nimal, day(-5));
    const before = await written(f);
    expect(before).toMatchObject({ leases: 1, dues: 1, deposits: 1, movements: 1, periods: 1 });

    const body = await refused(await tryStart(f, f.kamala, day(3), day(10)));
    expect(body.code).toBe("LEASE_OVERLAPS");
    expect(body.error).toContain(`already rented to Nimal Perera from ${day(-5)} with no end date`);
    expect(body.error).toContain("the new rental was not started");
    expect(body.details).toEqual({
      leaseId: first,
      customerName: "Nimal Perera",
      startDate: day(-5),
      endDate: null,
      alreadyStarted: false,
    });
    expect(await written(f)).toEqual(before);
  });

  it("pressed twice: the second says the rental is already started, and which one it is", async () => {
    const f = await setup();
    const first = await start(f, f.nimal, day(0));
    const before = await written(f);

    const body = await refused(await tryStart(f, f.nimal, day(0)));
    expect(body.code).toBe("LEASE_OVERLAPS");
    expect(body.error).toMatch(/already started: Nimal Perera.*Nothing was recorded a second time/);
    expect(body.details).toMatchObject({ leaseId: first, alreadyStarted: true });
    expect(await written(f)).toEqual(before);
  });

  // One day is the case an "up to the last day" rule would let through twice.
  it.each<[string, Dates]>([
    ["with no end date", [day(0)]],
    ["for one day", [day(0), day(0)]],
    // No calendar day is reserved this far out, so only the rental rule is left.
    ["starting past the reserved days", [day(120), day(150)]],
  ])("two at the same moment, %s: one is saved, the other refused in words", async (_n, dates) => {
    const f = await setup();
    const answers = await Promise.all([
      tryStart(f, f.nimal, ...dates),
      tryStart(f, f.nimal, ...dates),
    ]);
    const won = answers.filter((r) => r.status === 201);
    for (const res of won) ctx.trackCreatedLease(await idOf(res));
    expect(won).toHaveLength(1);
    const lost = answers.find((r) => r.status !== 201);
    expect((await refused(lost as Response)).code).toBe("LEASE_OVERLAPS");
    expect(await written(f)).toMatchObject({ leases: 1, dues: 1, deposits: 1, movements: 1 });
  });
});

describe("the changeover day (W-46)", SLOW, () => {
  it.each([
    ["the day before the last day", -1, "refused"],
    ["the last day itself, which goes to the incoming rental", 0, "incoming"],
    ["the day after", 1, "outgoing"],
  ])("the next rental starts on %s", async (_name, offset, lastDay) => {
    const f = await setup();
    const outgoing = await start(f, f.nimal, day(1), day(10));
    const res = await tryStart(f, f.kamala, day(10 + offset), day(20));
    if (lastDay === "refused") {
      expect((await refused(res)).code).toBe("LEASE_OVERLAPS");
      expect(await holderOn(f, day(10))).toEqual([outgoing]);
      return;
    }
    expect(res.status).toBe(201);
    const incoming = await idOf(res);
    ctx.trackCreatedLease(incoming);
    expect(await holderOn(f, day(9))).toEqual([outgoing]);
    expect(await holderOn(f, day(10))).toEqual([lastDay === "incoming" ? incoming : outgoing]);
    expect(await holderOn(f, day(11))).toEqual([incoming]);
  });

  it("a rental ending the day a later one starts leaves that day to the later one", async () => {
    const f = await setup();
    const later = await start(f, f.nimal, day(10), day(20));
    expect((await refused(await tryStart(f, f.kamala, day(5), day(11)))).code).toBe(
      "LEASE_OVERLAPS",
    );
    const earlier = await start(f, f.kamala, day(5), day(10));
    expect(await daysOf(f, earlier)).toEqual([day(5), day(6), day(7), day(8), day(9)]);
    expect(await holderOn(f, day(10))).toEqual([later]);
  });

  it("a rental being closed keeps its days up to the last one, and none after", async () => {
    const f = await setup();
    const outgoing = await start(f, f.nimal, day(-5));
    expect((await closeOn(f, outgoing, day(0))).status).toBe(200);

    // Not closed out yet, so its later days are still reserved to it.
    expect(await holderOn(f, day(5))).toEqual([outgoing]);
    const yesterday = await refused(await tryStart(f, f.kamala, day(-1)));
    expect(yesterday.error).toContain(
      `was rented to Nimal Perera from ${day(-5)} to ${day(0)}, so the new rental was not started`,
    );

    const incoming = await start(f, f.kamala, day(0));
    expect(await holderOn(f, day(-1))).toEqual([outgoing]);
    expect(await holderOn(f, day(0))).toEqual([incoming]);
    expect(await holderOn(f, day(5))).toEqual([incoming]);

    const held = (await daysOf(f, incoming)).length;
    expect((await post(`/api/lease/${outgoing}/close-out`, f.token)).status).toBe(200);
    expect(await daysOf(f, incoming)).toHaveLength(held);
  });

  it("one started by mistake and closed the same day does not stop the right one", async () => {
    const f = await setup();
    const mistake = await start(f, f.nimal, day(0));
    expect((await closeOn(f, mistake, day(0))).status).toBe(200);
    const right = await start(f, f.kamala, day(0));
    expect(await holderOn(f, day(0))).toEqual([right]);
  });
});

describe("a day a trip or a daily lease has", SLOW, () => {
  it("a trip's: refused, with its dates and customer, and nothing is recorded", async () => {
    const f = await setup();
    await bookTrip(f, day(5), day(6));
    const before = await written(f);
    const body = await refused(await tryStart(f, f.nimal, day(1)));
    expect(body.code).toBe("VEHICLE_DOUBLE_BOOKED");
    expect(body.error).toContain(`has a trip from ${day(5)} to ${day(6)} for Kamala Silva`);
    expect(body.details).toMatchObject({
      conflict: { sourceType: "trip", from: day(5), to: day(6), destination: "Kandy" },
    });
    expect(await written(f)).toEqual(before);
    // Up to the day before it is free.
    await start(f, f.nimal, day(1), day(4));
  });

  it("a trip's, further off than the calendar is reserved", async () => {
    const f = await setup();
    await bookTrip(f, day(150), day(151));
    expect((await refused(await tryStart(f, f.nimal, day(0)))).code).toBe("VEHICLE_DOUBLE_BOOKED");
    await start(f, f.nimal, day(0), day(149));
  });

  it("a cancelled trip's day is free; one only on hold does not stop a rental", async () => {
    const f = await setup();
    const cancelled = await bookTrip(f, day(5), day(6));
    const res = await post(`/api/trip/${cancelled}/cancel`, f.token, {});
    expect(res.status).toBe(200);
    const enquiry = await bookTrip(f, day(8), day(9), true);

    const rental = await start(f, f.nimal, day(1), day(10));
    expect(await daysOf(f, rental)).toHaveLength(10);
    // The enquiry can no longer become a booking of the same days.
    const confirm = await refused(await post(`/api/trip/${enquiry}/confirm`, f.token));
    expect(confirm.code).toBe("VEHICLE_DOUBLE_BOOKED");
  });

  it("a daily lease's: refused, with the driver, on reserved days and past them", async () => {
    const f = await setup();
    const driverId = await ctx.createDriver(f.businessId, { name: "Sunil" });
    const dailyLeaseId = await ctx.createDailyLease(f.businessId, f.vehicleId, driverId, {
      effectiveFrom: day(100),
      effectiveTo: day(110),
    });
    const later = await refused(await tryStart(f, f.nimal, day(95)));
    expect(later.code).toBe("VEHICLE_DOUBLE_BOOKED");
    expect(later.error).toContain(`daily lease with Sunil from ${day(100)} to ${day(110)}`);

    await ctx.createVehicleDayAllocation(f.businessId, f.vehicleId, day(2), "B", dailyLeaseId);
    const near = await refused(await tryStart(f, f.nimal, day(1), day(3)));
    expect(near.details).toMatchObject({
      conflict: { sourceType: "daily_lease", holderLabel: "Sunil" },
    });
    await start(f, f.nimal, day(3), day(99));
  });
});

describe("how far the calendar is reserved", SLOW, () => {
  it("90 days for a rental with no end date, and every day after is still refused", async () => {
    const f = await setup();
    const rental = await start(f, f.nimal, day(-3));
    const days = await daysOf(f, rental);
    expect([days[0], days.at(-1), days.length]).toEqual([day(-3), HORIZON_END, 93]);
    expect((await refused(await tryStart(f, f.kamala, day(200), day(210)))).code).toBe(
      "LEASE_OVERLAPS",
    );
  });

  it("not before the open month: those days are looked at, not reserved", async () => {
    const f = await setup();
    await ctx.createVehicleDayAllocation(f.businessId, f.vehicleId, day(-30), "B");
    expect((await refused(await tryStart(f, f.nimal, day(-31)))).code).toBe(
      "VEHICLE_DOUBLE_BOOKED",
    );
    const rental = await start(f, f.nimal, day(-29));
    expect((await daysOf(f, rental))[0]).toBe(day(-20));
  });

  it("a rental still to come has no day before it starts, tonight's job included", async () => {
    const f = await setup();
    const later = await start(f, f.nimal, day(30), day(40));
    await generateDayCards(db, businessToday());
    expect((await daysOf(f, later))[0]).toBe(day(30));
    await start(f, f.kamala, day(0), day(29));
  });
});

describe("a rental that is given more days", SLOW, () => {
  it("cannot run into the next one, by a closing date or an extension; closing sooner works", async () => {
    const f = await setup();
    const outgoing = await start(f, f.nimal, day(-15), day(-5));
    await start(f, f.kamala, day(-3));

    const late = await refused(await closeOn(f, outgoing, day(0)));
    expect(late).toMatchObject({ code: "LEASE_OVERLAPS" });
    expect(late.error).toContain("nothing was recorded");

    const opened = await post("/api/incident", f.token, {
      vehicleId: f.vehicleId,
      leaseId: outgoing,
      occurredOn: day(-10),
    });
    const incidentId = await idOf(opened);
    ctx.trackCreatedIncident(incidentId);
    const extended = await post(`/api/incident/${incidentId}/off-road`, f.token, {
      offRoadFrom: day(-10),
      offRoadTo: day(-6),
      rentTreatment: "extend",
    });
    expect((await refused(extended)).code).toBe("LEASE_OVERLAPS");

    // The handover day belongs to the next rental either way (W-46).
    expect((await closeOn(f, outgoing, day(-3))).status).toBe(200);
  });
});

describe("who may ask", SLOW, () => {
  it("another business's vehicle is 404 and says nothing of its rental; a driver is 403", async () => {
    const f = await setup();
    await start(f, f.nimal, day(0));
    const stranger = await setup();
    const res = await post("/api/lease", stranger.token, {
      ...rentalOf(stranger, stranger.nimal, [day(0)]),
      vehicleId: f.vehicleId,
    });
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain("Nimal");

    const driverId = await ctx.createDriver(f.businessId);
    const linked = await mintLinkedDriver(db, ctx, driverId);
    const asDriver = await post(
      "/api/lease",
      await signAccessToken(linked.asgardeoSub),
      rentalOf(f, f.nimal, [day(0)]),
    );
    expect(asDriver.status).toBe(403);
    expect(await asDriver.json()).toMatchObject({ code: "FORBIDDEN_CAPABILITY" });
  });
});
