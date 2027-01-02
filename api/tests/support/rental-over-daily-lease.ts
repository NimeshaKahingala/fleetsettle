import type { Writer } from "../../src/db/client.js";
import { post } from "./client.js";
import {
  confirmPaid,
  day,
  didNotRun,
  fleet,
  idOf,
  startLease as startDaily,
  type Fleet,
} from "./day-cards.js";
import type { TestContext } from "./factories.js";
import { rentals, type RentalSetup } from "./rentals.js";

export type Setup = Fleet & RentalSetup;

/** The month the tests are in, open since before any of their days. */
const OPEN_MONTH = { periodStart: day(-20), periodEnd: day(300) };

/** From the day after its last daily lease ends, the vehicle is for rentals. */
export async function moveToRentals(f: Setup, from: number) {
  const res = await post(`/api/vehicle/${f.vehicleId}/arrangement`, f.token, {
    arrangement: "A",
    effectiveFrom: day(from),
  });
  if (!res.ok) throw new Error(`the move was refused: ${await res.text()}`);
}

export const close = (f: Setup, id: string, on: number) =>
  post(`/api/lease/${id}/close`, f.token, { closingDate: day(on), finalPeriodMode: "days_used" });

/**
 * What the GAP-396 test files share: a vehicle with both a daily lease and a
 * rental, which it has when the one ends before the vehicle moves to the other.
 */
export function rentalOverDailyLease(db: Writer, ctx: TestContext) {
  const { rentalOf } = rentals(db, ctx);

  async function setUp(openMonth = OPEN_MONTH): Promise<Setup> {
    const f = await fleet(db, ctx, openMonth);
    ctx.trackCreatedVehicle(f.vehicleId);
    const nimal = await ctx.createCustomer(f.businessId, { name: "Nimal Perera" });
    const kamala = await ctx.createCustomer(f.businessId, { name: "Kamala Silva" });
    const driverId = await ctx.createDriver(f.businessId, { name: "Sunil Fernando" });
    return { ...f, driverId, nimal, kamala };
  }

  /** The daily lease, every day from one date to another. */
  const daily = (f: Setup, from: number, to: number) =>
    startDaily(db, ctx, f, day(from), day(0), day(to));

  async function book(f: Setup, from: number, to: number, asHold: boolean) {
    const res = await post("/api/trip", f.token, {
      vehicleId: f.vehicleId,
      customerId: f.kamala,
      startDate: day(from),
      endDate: day(to),
      agreedAmountMinor: "0",
      asHold,
    });
    if (res.status !== 201) throw new Error(`the trip was refused: ${await res.text()}`);
    const id = await idOf(res);
    ctx.trackCreatedTrip(id);
    return id;
  }
  const hold = (f: Setup, from: number, to: number) => book(f, from, to, true);

  const tryRental = (f: Setup, from: number, to?: number) =>
    post("/api/lease", f.token, {
      ...rentalOf(f, f.nimal, to === undefined ? [day(from)] : [day(from), day(to)]),
      // eslint-disable-next-line no-restricted-syntax -- a day of the month, not money
      billingDay: Math.min(28, Number(day(from).slice(8))),
    });
  async function rental(f: Setup, from = -10, to: number | undefined = -5) {
    const res = await tryRental(f, from, to);
    if (res.status !== 201) throw new Error(`the rental was refused: ${await res.text()}`);
    const id = await idOf(res);
    ctx.trackCreatedLease(id);
    return id;
  }

  async function paid(f: Setup, dailyLeaseId: string, on: number) {
    const res = await confirmPaid(f, dailyLeaseId, day(on));
    if (res.status !== 201) throw new Error(`the day was refused: ${await res.text()}`);
    ctx.trackCreatedDayRecord(await idOf(res));
  }

  async function notRun(f: Setup, dailyLeaseId: string, on: number) {
    const res = await didNotRun(f, dailyLeaseId, day(on));
    if (res.status !== 201) throw new Error(`the day was refused: ${await res.text()}`);
    ctx.trackCreatedDayRecord(await idOf(res));
  }

  return { setUp, daily, book, hold, tryRental, rental, paid, notRun };
}
