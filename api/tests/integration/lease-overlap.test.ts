import { businessToday, newId } from "@fleetsettle/shared";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { billingPeriod, lease, vehicleDayAllocation } from "../../src/db/schema.js";
import { generateDayCards } from "../../src/domain/day-card-generation.js";
import { isLeaseDaysTakenViolation } from "../../src/db/pg-error.js";
import { findActiveLeaseForVehicle, findLeaseClaimingDates } from "../../src/queries/lease.js";
import { mintLinkedDriver, signAccessToken } from "../support/auth.js";
import { get, post } from "../support/client.js";
import { day, idOf, SLOW } from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";
import { rentals, type Dates, type RentalSetup } from "../support/rentals.js";

/**
 * GAP-278, INV-29: two rentals of one vehicle never have the same day, and a
 * rental never starts on a day a trip or a daily lease has.
 *
 * Two parts of migration 0047 are not proved on one connection, where requests
 * run one after the other: the lock on the vehicle, and the names that make its
 * triggers fire before 0044's. Without the lock the "same moment" tests below
 * can fail only where the database runs both at once, as CI's does; without the
 * names, two starts can deadlock there.
 */

const db = writer(TEST_DATABASE_URL);
const ctx = new TestContext(db);
afterAll(async () => {
  await ctx.cleanup();
  await db.$client.end();
}, 120_000);

/** The last day the calendar is reserved to: 90 days, today included. */
const HORIZON_END = day(89);

const { bookTrip, closeOn, daysOf, holderOn, refused, rentalOf, setup, start, tryStart, written } =
  rentals(db, ctx);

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

describe("what the refusal says about the rental in the way", SLOW, () => {
  // `alreadyStarted` decides whose rental the handover photos go to.
  it.each<[string, "nimal" | "kamala", number]>([
    ["another customer from the same day", "kamala", 0],
    ["the same customer from another day", "nimal", 1],
  ])("%s is not the rental already started", async (_n, who, from) => {
    const f = await setup();
    await start(f, f.nimal, day(0));
    const body = await refused(await tryStart(f, f[who], day(from)));
    expect(body.details).toMatchObject({ alreadyStarted: false });
    expect(body.error).toContain("is already rented to Nimal Perera");
  });

  it("is only ever told to the business it belongs to", async () => {
    const f = await setup();
    const stranger = await setup();
    const id = await start(f, f.nimal, day(0));
    const seenBy = (businessId: string) =>
      findLeaseClaimingDates(db, businessId, f.vehicleId, day(0), null);
    expect(await seenBy(f.businessId)).toMatchObject({ id });
    expect(await seenBy(stranger.businessId)).toBeUndefined();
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

  it("a closed rental keeps the days it had", async () => {
    const f = await setup();
    const past = await start(f, f.nimal, day(-15), day(-5));
    expect((await closeOn(f, past, day(-5))).status).toBe(200);
    expect((await post(`/api/lease/${past}/close-out`, f.token)).status).toBe(200);
    const body = await refused(await tryStart(f, f.kamala, day(-10)));
    expect(body.error).toContain(`was rented to Nimal Perera from ${day(-15)} to ${day(-5)}`);
    await start(f, f.kamala, day(-5));
  });

  it("a cost on that day is the incoming customer's, the outgoing one's the day before", async () => {
    const f = await setup();
    await start(f, f.nimal, day(-15), day(-5));
    await start(f, f.kamala, day(-5));
    const customerOn = (date: string) => findActiveLeaseForVehicle(db, f.vehicleId, date);
    expect(await customerOn(day(-6))).toEqual({ customerId: f.nimal });
    expect(await customerOn(day(-5))).toEqual({ customerId: f.kamala });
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

/** A rental with no calendar rows, as every one was before starting it reserved them. */
async function oldRental(f: RentalSetup, ...[startDate, endDate]: Dates) {
  const id = newId();
  await db.insert(lease).values({
    id,
    businessId: f.businessId,
    vehicleId: f.vehicleId,
    customerId: f.nimal,
    status: "active",
    startDate,
    endDate,
    billingDay: 1,
    rentAmountMinor: 7_000_000n,
  });
  ctx.trackCreatedLease(id);
  return id;
}

describe("the nightly job, for a rental whose days are not reserved yet", SLOW, () => {
  it("reserves a day that is only on hold", async () => {
    const f = await setup();
    await bookTrip(f, day(5), day(5), true);
    const rental = await oldRental(f, day(1), day(9));
    await generateDayCards(db, businessToday());
    expect(await daysOf(f, rental)).toHaveLength(9);
  });

  it("gives the handover day to the incoming rental", async () => {
    const f = await setup();
    await oldRental(f, day(1), day(5));
    const incoming = await oldRental(f, day(5), day(9));
    await generateDayCards(db, businessToday());
    expect(await holderOn(f, day(5))).toEqual([incoming]);
  });
});

/** Who the vehicle's calendar names on a date, in the order the client reads them. */
async function calendarOn(f: RentalSetup, date: string) {
  const res = await get(`/api/vehicle/${f.vehicleId}/calendar?from=${date}&to=${date}`, f.token);
  expect(res.status).toBe(200);
  const rows: { sourceId: string }[] = await res.json();
  return rows.map((r) => r.sourceId);
}

it("the calendar gives a hold before the booking that shares its day", SLOW, async () => {
  const f = await setup();
  const rental = await start(f, f.nimal, day(1), day(3));
  const hold = newId();
  await ctx.createVehicleDayAllocation(f.businessId, f.vehicleId, day(20), "C", hold);
  await db
    .update(vehicleDayAllocation)
    .set({ isHold: true, businessDate: day(2) })
    .where(eq(vehicleDayAllocation.sourceId, hold));
  expect(await calendarOn(f, day(2))).toEqual([hold, rental]);
});

it("the calendar shows nothing for a rental cancelled before it started", SLOW, async () => {
  const f = await setup();
  const rental = await start(f, f.nimal, day(1), day(3));
  expect(await calendarOn(f, day(2))).toEqual([rental]);
  const res = await post(`/api/lease/${rental}/cancel`, f.token, { reason: "Entered twice" });
  expect(res.status, await res.text()).toBe(200);
  for (const date of [day(0), day(1), day(2), day(3)]) {
    expect(await calendarOn(f, date)).toEqual([]);
  }
});

describe("two rentals that overlapped before migration 0047", SLOW, () => {
  /**
   * The rule is switched off only inside this one transaction. The lock ALTER
   * TABLE takes keeps every other write to `lease` waiting until the commit,
   * and by then it is on again, so nothing else can be saved without it.
   */
  async function oldPair(f: RentalSetup, ...[startDate, endDate]: Dates) {
    const ids = [newId(), newId()] as const;
    await db.transaction(async (tx) => {
      await tx.execute(sql`ALTER TABLE lease DISABLE TRIGGER lease_days_free_insert`);
      await tx.insert(lease).values(
        ids.map((id) => ({
          id,
          businessId: f.businessId,
          vehicleId: f.vehicleId,
          customerId: f.nimal,
          status: "active",
          startDate,
          endDate,
          billingDay: 1,
          rentAmountMinor: 7_000_000n,
        })),
      );
      await tx.execute(sql`ALTER TABLE lease ENABLE TRIGGER lease_days_free_insert`);
    });
    ids.forEach((id) => ctx.trackCreatedLease(id));
    return ids;
  }
  const bill = (f: RentalSetup, id: string) => post(`/api/lease/${id}/billing-period`, f.token);

  it("are each billed and closed; a third over them is refused", async () => {
    const f = await setup();
    const pair = await oldPair(f, day(-15));
    expect((await refused(await tryStart(f, f.kamala, day(0)))).code).toBe("LEASE_OVERLAPS");
    for (const id of pair) {
      expect((await bill(f, id)).status).toBe(201);
      expect((await closeOn(f, id, day(-1))).status).toBe(200);
      expect((await post(`/api/lease/${id}/close-out`, f.token)).status).toBe(200);
      expect(
        await db
          .select({ seq: billingPeriod.seq })
          .from(billingPeriod)
          .where(eq(billingPeriod.leaseId, id)),
      ).toEqual([{ seq: 1 }]);
    }
    await start(f, f.kamala, day(-1));
  });

  it("can take free days after both, but not a later rental's", async () => {
    const f = await setup();
    const [one, other] = await oldPair(f, day(-15), day(-8));
    await start(f, f.kamala, day(-3));
    expect((await bill(f, one)).status).toBe(201);
    expect((await bill(f, other)).status).toBe(201);
    expect((await closeOn(f, other, day(-2))).status).toBe(409);
    // Only the days it adds are asked about, and nobody has those.
    expect((await closeOn(f, one, day(-4))).status).toBe(200);
  });

  // No screen moves a first day; days it already had stay its own if one ever does.
  it("can each start later than they did", async () => {
    const f = await setup();
    const [one] = await oldPair(f, day(-15), day(-8));
    await db
      .update(lease)
      .set({ startDate: day(-12) })
      .where(eq(lease.id, one));
    expect(await db.select({ from: lease.startDate }).from(lease).where(eq(lease.id, one))).toEqual(
      [{ from: day(-12) }],
    );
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

  // No screen moves one; this is what stops the first that does.
  it("cannot be moved to a vehicle that is rented on those days", async () => {
    const f = await setup();
    await start(f, f.nimal, day(0), day(5));
    const rental = await oldRental(
      { ...f, vehicleId: await ctx.createVehicle(f.businessId, { registration: "OTHER-1" }) },
      day(3),
      day(8),
    );
    const moved = await db
      .update(lease)
      .set({ vehicleId: f.vehicleId })
      .where(and(eq(lease.id, rental), eq(lease.businessId, f.businessId)))
      .catch((err: unknown) => err);
    expect(isLeaseDaysTakenViolation(moved)).toBe(true);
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
