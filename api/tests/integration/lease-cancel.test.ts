import { businessToday } from "@fleetsettle/shared";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import {
  accountingPeriod,
  adjustment,
  deposit,
  depositMovement,
  lease,
  obligation,
} from "../../src/db/schema.js";
import { generateDayCards } from "../../src/domain/day-card-generation.js";
import { findLatestOdometerReadingForVehicle } from "../../src/queries/odometer-reading.js";
import { findFirstEntryDatesBulk } from "../../src/queries/reports.js";
import { mintLinkedDriver, signAccessToken } from "../support/auth.js";
import { bearer, post, request } from "../support/client.js";
import { day, idOf, SLOW } from "../support/day-cards.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";
import { rentals, type RentalSetup } from "../support/rentals.js";

/** GAP-278, F-2.6: a rental that has not started yet can be cancelled. */

const db = writer(TEST_DATABASE_URL);
const ctx = new TestContext(db);
afterAll(async () => {
  await ctx.cleanup();
  await db.$client.end();
}, 120_000);

const { closeOn, daysOf, refused, setup, start, tryStart } = rentals(db, ctx);

const cancel = (f: RentalSetup, id: string, token = f.token) =>
  post(`/api/lease/${id}/cancel`, token);

async function getJson<T>(f: RentalSetup, path: string): Promise<T> {
  const res = await request(path, bearer(f.token));
  if (res.status !== 200) throw new Error(`${path}: ${String(res.status)} ${await res.text()}`);
  return res.json();
}

/** The rent due, what was entered against it, the deposit and the rental's own row. */
async function stateOf(f: RentalSetup, leaseId: string) {
  const [due] = await db
    .select()
    .from(obligation)
    .where(and(eq(obligation.businessId, f.businessId), eq(obligation.kind, "rent")));
  const adjustments = await db
    .select()
    .from(adjustment)
    .where(eq(adjustment.businessId, f.businessId));
  const deposits = await db
    .select({ id: deposit.id, status: deposit.status, releaseOn: deposit.holdReleaseDate })
    .from(deposit)
    .where(eq(deposit.leaseId, leaseId));
  const movements = await db
    .select({ type: depositMovement.movementType, amountMinor: depositMovement.amountMinor })
    .from(depositMovement)
    .where(and(eq(depositMovement.businessId, f.businessId), isNull(depositMovement.voidedAt)));
  const [rental] = await db
    .select({ status: lease.status, endDate: lease.endDate })
    .from(lease)
    .where(eq(lease.id, leaseId));
  return { due, adjustments, deposits, movements, rental, days: await daysOf(f, leaseId) };
}

/** Moves the business on to the next month: the one open now closes, and another opens. */
async function nextMonth(f: RentalSetup) {
  await db
    .update(accountingPeriod)
    .set({ status: "closed" })
    .where(eq(accountingPeriod.id, f.periodId));
  return ctx.createOpenPeriod(f.businessId, { periodStart: day(301), periodEnd: day(330) });
}

describe("cancelling a rental that has not started", SLOW, () => {
  it("frees the vehicle, takes the rent due to nothing and puts the deposit up for release", async () => {
    const f = await setup();
    const wrong = await start(f, f.nimal, day(30));
    const clash = await refused(await tryStart(f, f.kamala, day(0)));
    expect(clash.error).toContain(
      `is booked to be rented to Nimal Perera from ${day(30)} with no end date`,
    );
    expect(clash.error).toContain("has not begun: open it to cancel it");
    expect((await closeOn(f, wrong, day(0))).status).toBe(400);

    const res = await cancel(f, wrong);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: wrong, status: "closed", endDate: day(29) });

    const after = await stateOf(f, wrong);
    expect(after.due).toMatchObject({ amountMinor: 0n, settledMinor: 0n, voidedAt: null });
    expect(after.adjustments).toHaveLength(1);
    expect(after.adjustments[0]).toMatchObject({
      obligationId: after.due?.id,
      adjustmentType: "agreed_discount",
      amountMinor: 7_000_000n,
      sign: -1,
      occurredOn: day(0),
      reason: "The rental was cancelled before it started",
    });
    expect(after.deposits).toMatchObject([{ status: "hold_window", releaseOn: day(0) }]);
    expect(after.movements).toEqual([{ type: "taken", amountMinor: 2_000_000n }]);
    expect(after.days).toEqual([]);

    // Neither the start nor tonight's job is stopped by it, or gives it a day.
    await generateDayCards(db, businessToday());
    expect(await daysOf(f, wrong)).toEqual([]);
    await start(f, f.kamala, day(0));

    const depositId = after.deposits[0]?.id ?? "";
    const due = await getJson<{ depositId: string }[]>(f, "/api/home/deposit-releases");
    expect(due.map((r) => r.depositId)).toEqual([depositId]);
    const release = await post(`/api/deposit/${depositId}/release`, f.token, {
      action: "refund",
      occurredOn: day(0),
    });
    expect(release.status).toBe(200);
    expect((await stateOf(f, wrong)).deposits).toMatchObject([{ status: "released" }]);
  });

  it("pressed twice changes nothing more", async () => {
    const f = await setup();
    const id = await start(f, f.nimal, day(30));
    expect((await cancel(f, id)).status).toBe(200);
    const once = await stateOf(f, id);
    expect((await cancel(f, id)).status).toBe(200);
    expect(await stateOf(f, id)).toEqual(once);
  });

  it("works when the month it was entered in has closed, and is entered in the open one", async () => {
    const f = await setup();
    const id = await start(f, f.nimal, day(30));
    const openNow = await nextMonth(f);
    ctx.trackCreatedLease(id); // Again, so what it wrote goes before that month does.
    const res = await cancel(f, id);
    expect(res.status, await res.clone().text()).toBe(200);
    const after = await stateOf(f, id);
    expect(after.due).toMatchObject({ amountMinor: 0n, postedPeriodId: f.periodId });
    expect(after.adjustments).toMatchObject([{ postedPeriodId: openNow }]);
  });

  it("with no month open is refused whole", async () => {
    const f = await setup();
    const id = await start(f, f.nimal, day(30));
    const before = await stateOf(f, id);
    await db
      .update(accountingPeriod)
      .set({ status: "closed" })
      .where(eq(accountingPeriod.id, f.periodId));
    expect((await refused(await cancel(f, id))).code).toBe("PERIOD_CLOSED");
    expect(await stateOf(f, id)).toEqual(before);
  });

  it("leaves out what was already waived", async () => {
    const f = await setup();
    const id = await start(f, f.nimal, day(30));
    const { due } = await stateOf(f, id);
    const waived = await post("/api/adjustment", f.token, {
      obligationId: due?.id,
      adjustmentType: "waiver",
      amountMinor: "1000000",
      sign: -1,
      occurredOn: day(0),
    });
    expect(waived.status, await waived.clone().text()).toBe(201);
    expect((await cancel(f, id)).status).toBe(200);
    expect((await stateOf(f, id)).due).toMatchObject({
      amountMinor: 1_000_000n,
      waivedMinor: 1_000_000n,
      status: "waived",
    });
  });

  it("is not a rental the vehicle had: no first entry, no reading, no history", async () => {
    const f = await setup();
    const id = await start(f, f.nimal, day(30));
    const firstEntry = async () =>
      (await findFirstEntryDatesBulk(db, f.businessId, [f.vehicleId])).get(f.vehicleId);
    const reading = () => findLatestOdometerReadingForVehicle(db, f.vehicleId);
    expect([await firstEntry(), (await reading())?.readingKm]).toEqual([day(30), 1000]);
    expect(await getJson(f, `/api/vehicle/${f.vehicleId}/lease`)).toHaveLength(1);

    expect((await cancel(f, id)).status).toBe(200);
    expect([await firstEntry(), await reading()]).toEqual([undefined, undefined]);
    expect(await getJson(f, `/api/vehicle/${f.vehicleId}/lease`)).toEqual([]);
  });
});

describe("a rental that cannot be cancelled", SLOW, () => {
  it("has started, or is being closed", async () => {
    const f = await setup();
    const running = await start(f, f.nimal, day(0));
    const res = await cancel(f, running);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("already started. Close it instead");
    expect((await closeOn(f, running, day(0))).status).toBe(200);
    expect((await cancel(f, running)).status).toBe(400);
  });

  it("has money recorded against it: nothing is changed until that is taken back", async () => {
    const f = await setup();
    const id = await start(f, f.nimal, day(30));
    const paid = await post("/api/payment", f.token, {
      direction: "received",
      partyType: "customer",
      partyId: f.nimal,
      amountMinor: "500000",
      occurredOn: day(0),
      method: "cash",
    });
    expect(paid.status, await paid.clone().text()).toBe(201);
    const paymentId = await idOf(paid);
    ctx.trackCreatedPayment(paymentId);
    const before = await stateOf(f, id);
    const res = await cancel(f, id);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Money has already been recorded against this rental");
    expect(await stateOf(f, id)).toEqual(before);

    // A payment entered by mistake and taken back is no longer in the way.
    const undone = await post(`/api/payment/${paymentId}/correct`, f.token, {
      differenceMinor: "500000",
      bearer: "back_to_arrears",
      reason: "Entered by mistake",
      correctedOn: day(0),
    });
    expect(undone.status, await undone.clone().text()).toBe(200);
    const { correctionId }: { correctionId: string } = await undone.json();
    ctx.trackCreatedPaymentCorrection(correctionId);
    expect((await cancel(f, id)).status).toBe(200);
  });

  it("belongs to another business (404), or is asked about by a driver (403)", async () => {
    const f = await setup();
    const id = await start(f, f.nimal, day(30));
    const stranger = await setup();
    expect((await cancel(f, id, stranger.token)).status).toBe(404);
    const linked = await mintLinkedDriver(db, ctx, await ctx.createDriver(f.businessId));
    const asDriver = await cancel(f, id, await signAccessToken(linked.asgardeoSub));
    expect(asDriver.status).toBe(403);
    expect((await stateOf(f, id)).rental?.status).toBe("active");
  });
});
