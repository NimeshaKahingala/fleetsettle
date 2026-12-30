import { businessToday } from "@fleetsettle/shared";
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import {
  accountingPeriod,
  adjustment,
  billingPeriod,
  deposit,
  depositMovement,
  lease,
  obligation,
} from "../../src/db/schema.js";
import { generateNextBillingPeriod } from "../../src/domain/billing-period.js";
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

/** Said by everything that would change a cancelled rental. */
const CANCELLED = "This rental was cancelled before it started";

const { closeOn, daysOf, refused, setup, start, tryStart } = rentals(db, ctx);

const cancel = (f: RentalSetup, id: string, token = f.token) =>
  post(`/api/lease/${id}/cancel`, token);

async function getJson<T>(f: RentalSetup, path: string): Promise<T> {
  const res = await request(path, bearer(f.token));
  if (res.status !== 200) throw new Error(`${path}: ${String(res.status)} ${await res.text()}`);
  return res.json();
}

const pay = async (f: RentalSetup, amountMinor: string) => {
  const res = await post("/api/payment", f.token, {
    direction: "received",
    partyType: "customer",
    partyId: f.nimal,
    amountMinor,
    occurredOn: day(0),
    method: "cash",
  });
  expect(res.status, await res.clone().text()).toBe(201);
  const id = await idOf(res);
  ctx.trackCreatedPayment(id);
  return id;
};
const takeBack = async (f: RentalSetup, paymentId: string, differenceMinor: string) => {
  const res = await post(`/api/payment/${paymentId}/correct`, f.token, {
    differenceMinor,
    bearer: "back_to_arrears",
    reason: "Entered by mistake",
    correctedOn: day(0),
  });
  expect(res.status, await res.clone().text()).toBe(200);
  const { correctionId }: { correctionId: string } = await res.json();
  ctx.trackCreatedPaymentCorrection(correctionId);
};
const openIncident = async (f: RentalSetup, leaseId: string) => {
  const res = await post("/api/incident", f.token, {
    vehicleId: f.vehicleId,
    leaseId,
    occurredOn: day(0),
  });
  expect(res.status, await res.clone().text()).toBe(201);
  const id = await idOf(res);
  ctx.trackCreatedIncident(id);
  return id;
};
const offRoad = (f: RentalSetup, incidentId: string, rentTreatment: string) =>
  post(`/api/incident/${incidentId}/off-road`, f.token, {
    offRoadFrom: day(0),
    offRoadTo: day(9),
    rentTreatment,
  });
async function refusedAsCancelled(res: Response) {
  const said = await res.text();
  expect(res.status, said).toBe(400);
  expect(said).toContain(CANCELLED);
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

/** Every month's rent due of one rental, first month first. */
const duesOf = (leaseId: string) =>
  db
    .select({ amountMinor: obligation.amountMinor, settledMinor: obligation.settledMinor })
    .from(obligation)
    .innerJoin(billingPeriod, eq(billingPeriod.id, obligation.sourceId))
    .where(eq(billingPeriod.leaseId, leaseId))
    .orderBy(billingPeriod.periodStart);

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

  it("takes every month's due to nothing, not only the first", async () => {
    const f = await setup();
    const id = await start(f, f.nimal, day(30));
    // Nothing bills a second month before the first has run (GAP-350), but a
    // rental billed ahead before that rule still has one. Written here by the
    // same function, as if on a later day.
    const second = await generateNextBillingPeriod(db, {
      businessId: f.businessId,
      leaseId: id,
      today: day(65),
    });
    expect(second).toMatchObject({ created: true, billingPeriod: { seq: 2 } });
    expect((await duesOf(id)).map((d) => d.amountMinor > 0n)).toEqual([true, true]);
    expect((await cancel(f, id)).status).toBe(200);
    expect((await duesOf(id)).map((d) => d.amountMinor)).toEqual([0n, 0n]);
    expect((await stateOf(f, id)).adjustments).toHaveLength(2);
  });

  it("leaves a deposit with nothing in it alone", async () => {
    const f = await setup();
    const id = await start(f, f.nimal, day(30));
    const depositId = (await stateOf(f, id)).deposits[0]?.id ?? "";
    const [taken] = await db
      .select({ id: depositMovement.id })
      .from(depositMovement)
      .where(eq(depositMovement.depositId, depositId));
    const undone = await post(
      `/api/deposit/${depositId}/movement/${taken?.id ?? ""}/void`,
      f.token,
      { reason: "Never handed over" },
    );
    expect(undone.status, await undone.clone().text()).toBe(200);
    const before = (await stateOf(f, id)).deposits;
    expect((await cancel(f, id)).status).toBe(200);
    expect((await stateOf(f, id)).deposits).toEqual(before);
    expect(await getJson(f, "/api/home/deposit-releases")).toEqual([]);
  });

  it("needs no open month when nothing is left to take off", async () => {
    const f = await setup();
    const id = await start(f, f.nimal, day(30));
    const waived = await post("/api/adjustment", f.token, {
      obligationId: (await stateOf(f, id)).due?.id,
      adjustmentType: "waiver",
      amountMinor: "7000000",
      sign: -1,
      occurredOn: day(0),
    });
    expect(waived.status, await waived.clone().text()).toBe(201);
    await db
      .update(accountingPeriod)
      .set({ status: "closed" })
      .where(eq(accountingPeriod.id, f.periodId));
    expect((await cancel(f, id)).status).toBe(200);
  });
});

/** GAP-278 review: what was cancelled stays cancelled. */
describe("a cancelled rental", SLOW, () => {
  /** Runs one thing against a cancelled rental and says that nothing of it changed. */
  async function cancelled(before?: (f: RentalSetup, id: string) => Promise<void>) {
    const f = await setup();
    const id = await start(f, f.nimal, day(30), day(45));
    await before?.(f, id);
    expect((await cancel(f, id)).status).toBe(200);
    const [terms] = await db.select().from(lease).where(eq(lease.id, id));
    const state = await stateOf(f, id);
    const unchanged = async () => {
      expect(await stateOf(f, id)).toEqual(state);
      expect(await db.select().from(lease).where(eq(lease.id, id))).toEqual([terms]);
    };
    return { f, id, state, unchanged };
  }

  it("is not given its days back by an incident opened before it was cancelled", async () => {
    let incidentId = "";
    const { f, unchanged } = await cancelled(async (g, id) => {
      incidentId = await openIncident(g, id);
    });
    await refusedAsCancelled(await offRoad(f, incidentId, "extend"));
    await refusedAsCancelled(await offRoad(f, incidentId, "credit_days"));
    await unchanged();
    // The incident itself goes on, and the days are still anybody's.
    expect((await offRoad(f, incidentId, "continue")).status).toBe(200);
    await unchanged();
    await start(f, f.kamala, day(32), day(35));
  });

  it("takes no new incident and no late charge", async () => {
    const { f, id, unchanged } = await cancelled();
    await refusedAsCancelled(
      await post("/api/incident", f.token, {
        vehicleId: f.vehicleId,
        leaseId: id,
        occurredOn: day(0),
      }),
    );
    await refusedAsCancelled(
      await post("/api/post-closure-charge", f.token, {
        partyType: "customer",
        partyCustomerId: f.nimal,
        sourceType: "lease",
        sourceId: id,
        amountMinor: "150000",
        dueOn: day(0),
      }),
    );
    await unchanged();
  });

  it("keeps its due at nothing: no entry on it is undone, and none is added", async () => {
    const { f, state, unchanged } = await cancelled(async (g, id) => {
      const res = await post("/api/adjustment", g.token, {
        obligationId: (await stateOf(g, id)).due?.id,
        adjustmentType: "waiver",
        amountMinor: "1000000",
        sign: -1,
        occurredOn: day(0),
      });
      expect(res.status, await res.clone().text()).toBe(201);
    });
    expect(state.adjustments).toHaveLength(2);
    for (const { id } of state.adjustments) {
      await refusedAsCancelled(
        await post(`/api/adjustment/${id}/void`, f.token, { reason: "Put it back" }),
      );
    }
    await refusedAsCancelled(
      await post("/api/adjustment", f.token, {
        obligationId: state.due?.id,
        adjustmentType: "late_fee",
        amountMinor: "50000",
        sign: 1,
        occurredOn: day(0),
      }),
    );
    await unchanged();
  });

  it("is not renewed, and takes no reading", async () => {
    const { f, id, unchanged } = await cancelled();
    await refusedAsCancelled(
      await request(`/api/lease/${id}/renew`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...bearer(f.token).headers },
        body: JSON.stringify({ rentAmountMinor: "9900000" }),
      }),
    );
    await refusedAsCancelled(
      await post("/api/mileage-assessment", f.token, {
        leaseId: id,
        readingKm: 90_000,
        readOn: day(0),
        source: "in_person",
      }),
    );
    await unchanged();
  });

  it("is refused by everything else that writes to a rental or its due", async () => {
    const { f, id, state, unchanged } = await cancelled();
    const obligationId = state.due?.id;
    const answers = {
      close: await closeOn(f, id, day(0)),
      settleDeposit: await post(`/api/lease/${id}/settle-deposit`, f.token, {
        action: "hold",
        occurredOn: day(0),
        holdUntil: day(9),
      }),
      nextMonth: await post(`/api/lease/${id}/billing-period`, f.token),
      closeOut: await post(`/api/lease/${id}/close-out`, f.token),
      voidDue: await post(`/api/obligation/${obligationId ?? ""}/void`, f.token, { reason: "No" }),
      writeOff: await post("/api/write-off", f.token, {
        obligationId,
        partyType: "customer",
        partyCustomerId: f.nimal,
        amountMinor: "100",
        reason: "No",
        writtenOffOn: day(0),
      }),
      deposit: await post(`/api/deposit/${state.deposits[0]?.id ?? ""}/movement`, f.token, {
        movementType: "applied",
        amountMinor: "100",
        occurredOn: day(0),
        obligationId,
      }),
    };
    const said: Record<string, string> = {};
    for (const [name, res] of Object.entries(answers)) {
      said[name] = `${String(res.status)} ${await res.text()}`;
    }
    for (const [name, text] of Object.entries(said)) expect(text, name).toMatch(/^4\d\d /);
    await unchanged();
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
    const paymentId = await pay(f, "500000");
    const before = await stateOf(f, id);
    const res = await cancel(f, id);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain(
      "Correct the payment it came from by that amount, then cancel",
    );
    expect(await stateOf(f, id)).toEqual(before);

    // A payment entered by mistake and taken back is no longer in the way.
    await takeBack(f, paymentId, "500000");
    expect((await cancel(f, id)).status).toBe(200);
  });

  it("holds a customer's overpayment: correct it by that amount, cancel, and enter it again", async () => {
    const f = await setup();
    const other = await ctx.createVehicle(f.businessId, { registration: "CAB-2780" });
    await ctx.setVehicleArrangement(other, "A", { effectiveFrom: "2025-01-01" });
    const running = await start({ ...f, vehicleId: other }, f.nimal, day(0));
    const paymentId = await pay(f, "7500000");
    const id = await start(f, f.nimal, day(30));
    const settled = async (leaseId: string) =>
      (await duesOf(leaseId)).map((d) => [d.amountMinor, d.settledMinor]);
    // The spare 5,000 went to the new rental by itself.
    expect([await settled(running), await settled(id)]).toEqual([
      [[7_000_000n, 7_000_000n]],
      [[7_000_000n, 500_000n]],
    ]);
    expect((await cancel(f, id)).status).toBe(400);

    await takeBack(f, paymentId, "500000");
    expect((await cancel(f, id)).status).toBe(200);
    // Entered again it waits for what they owe next, and stays off the cancelled one.
    await pay(f, "500000");
    expect([await settled(running), await settled(id)]).toEqual([
      [[7_000_000n, 7_000_000n]],
      [[0n, 0n]],
    ]);
    const next = await start(f, f.nimal, day(40));
    expect(await settled(next)).toEqual([[7_000_000n, 500_000n]]);
  });

  it("has a part written off, until that is undone", async () => {
    const f = await setup();
    const id = await start(f, f.nimal, day(30));
    const { due } = await stateOf(f, id);
    const written = await post("/api/write-off", f.token, {
      obligationId: due?.id,
      partyType: "customer",
      partyCustomerId: f.nimal,
      amountMinor: "1000000",
      reason: "Not worth chasing",
      writtenOffOn: day(0),
    });
    expect(written.status, await written.clone().text()).toBe(201);
    const writeOffId = await idOf(written);
    ctx.trackCreatedWriteOff(writeOffId);
    const before = await stateOf(f, id);
    const res = await cancel(f, id);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Undo the write-off first");
    expect(await stateOf(f, id)).toEqual(before);

    const undone = await post(`/api/write-off/${writeOffId}/void`, f.token, { reason: "Mistake" });
    expect(undone.status, await undone.clone().text()).toBe(200);
    expect((await cancel(f, id)).status).toBe(200);
    expect((await stateOf(f, id)).due).toMatchObject({ amountMinor: 0n });
  });

  it("was never started, is being closed, or is closed: each is said as it is", async () => {
    const f = await setup();
    const said = async (status: "draft" | "closing" | "closed", from: number) => {
      const id = await ctx.createLease(f.businessId, f.vehicleId, f.nimal, {
        startDate: day(from),
        endDate: day(from + 5),
        status,
      });
      const res = await cancel(f, id);
      expect(res.status).toBe(400);
      return res.text();
    };
    expect(await said("draft", -40)).toContain("was never started, so there is nothing to cancel");
    expect(await said("closing", -30)).toContain("already being closed");
    expect(await said("closed", -20)).toContain("already closed");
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
