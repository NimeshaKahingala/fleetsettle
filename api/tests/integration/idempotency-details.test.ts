import { newId } from "@fleetsettle/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { writer } from "../../src/db/client.js";
import { depositMovement } from "../../src/db/schema.js";
import type * as RequestKey from "../../src/domain/request-key.js";
import { mintUser, signAccessToken } from "../support/auth.js";
import { post } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

/** Every detail the server compares, read off the call that compares them. */
const compared = vi.hoisted(() => ({ names: new Set<string>() }));
vi.mock("../../src/domain/request-key.js", async (importOriginal) => {
  const actual = await importOriginal<typeof RequestKey>();
  const assertSameEntry: typeof actual.assertSameEntry = (saved, asked) => {
    for (const name of Object.keys(asked)) compared.names.add(name);
    actual.assertSameEntry(saved, asked);
  };
  return { ...actual, assertSameEntry };
});

/** The ids these endpoints answer with, each naming its own after what it wrote. */
interface Answer {
  id?: string;
  obligationId?: string;
  deductedFromFeeOffsetId?: string | null;
  borneBy?: string;
  borneByDriverId?: string | null;
  borneByCustomerId?: string | null;
  code?: string;
  error?: string;
}

const REUSED = { status: 409, body: { code: "REQUEST_KEY_REUSED" } };
const CANCELLED = {
  status: 409,
  body: {
    code: "REQUEST_KEY_REUSED",
    error: expect.stringContaining("changed or cancelled") as string,
  },
};

/**
 * GAP-279: what makes a request with a known key the same entry, or another
 * one (DM §10.2). `idempotency.test.ts` and `idempotency-other-money.test.ts`
 * have what a repeat is answered with.
 */
describe("what counts as the same entry (GAP-279)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  async function setup(ctx: TestContext) {
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId);
    const owner = await mintUser(db, ctx, businessId, "owner");
    const partner = await mintUser(db, ctx, businessId, "owner");
    return {
      ctx,
      businessId,
      periodId,
      token: await signAccessToken(owner.asgardeoSub),
      partnerId: partner.userId,
      partnerToken: await signAccessToken(partner.asgardeoSub),
      ownerId: owner.userId,
      driverId: await ctx.createDriver(businessId),
      customerId: await ctx.createCustomer(businessId),
      vehicleId: await ctx.createVehicle(businessId),
      other: {
        driverId: await ctx.createDriver(businessId, { name: "Second Driver" }),
        customerId: await ctx.createCustomer(businessId, { mobile: "0770000002" }),
        vehicleId: await ctx.createVehicle(businessId, { registration: "SECOND-1" }),
      },
    };
  }
  type Setup = Awaited<ReturnType<typeof setup>>;
  type Body = Record<string, unknown>;

  async function send(token: string, path: string, body: Body) {
    const res = await post(path, token, body);
    const answered: unknown = await res.json();
    return { status: res.status, body: answered as Answer };
  }

  /** Saves something a test only needs to be there, and returns its id. */
  async function saved(s: Setup, path: string, body: Body) {
    const res = await send(s.token, path, body);
    expect(res.status).toBe(201);
    return String(res.body.id);
  }

  /** Runs one test's steps, then clears what the business holds. */
  async function inBusiness<T>(steps: (s: Setup) => Promise<T>): Promise<T> {
    const ctx = new TestContext(db);
    const s = await setup(ctx);
    try {
      return await steps(s);
    } finally {
      ctx.trackAllMoneyOf(s.businessId);
      await ctx.cleanup();
    }
  }

  const due = (s: Setup, amountMinor = 50_000n) =>
    s.ctx.createObligation(s.businessId, s.periodId, {
      partyType: "customer",
      customerId: s.customerId,
      amountMinor,
    });

  async function depositOf(s: Setup, overrides: Parameters<TestContext["createDeposit"]>[1]) {
    const id = await s.ctx.createDeposit(s.businessId, { customerId: s.customerId, ...overrides });
    await s.ctx.createDepositMovement(s.businessId, s.periodId, id, { amountMinor: 50_000n });
    return id;
  }

  const closingLease = (s: Setup, vehicleId: string) =>
    s.ctx.createLease(s.businessId, vehicleId, s.customerId, {
      status: "closing",
      endDate: "2026-07-14",
    });

  const loan = (vehicleId: string) => ({
    vehicleId,
    lender: "Peoples Leasing",
    principalMinor: "100000",
    totalRepayableMinor: "150000",
    termMonths: 12,
    startedOn: "2026-07-01",
  });

  /**
   * How to change one compared detail and nothing else the server compares: a
   * different body, or for something the path or the sign-in names, a
   * different one of those.
   */
  interface Change {
    body?: Body;
    path?: string;
    token?: string;
  }

  interface Entry {
    path: string;
    /** Every detail that can be sent, so that each can also be left out. */
    body: Body;
    changes: Record<string, Change>;
    /** Compared, but not changeable alone in this entry; another entry here changes it. */
    elsewhere?: string[];
  }

  const replacesId = { body: { replacesId: newId() } };

  /** Taking, keeping or applying a deposit, from the release list and from a rental's closing. */
  const DISPOSALS = (["release", "settle-deposit"] as const).flatMap((via) =>
    (["refund", "retain", "apply"] as const).map((action) => ({
      name: `${via}: ${action}`,
      status: 200,
      prepare: async (s: Setup): Promise<Entry> => {
        const firstDue = await due(s, 30_000n);
        await due(s, 30_000n);
        const status = via === "release" ? ("hold_window" as const) : ("held" as const);
        const leases = [
          await closingLease(s, s.vehicleId),
          await closingLease(s, s.other.vehicleId),
        ] as const;
        const deposits = [
          await depositOf(s, { leaseId: leases[0], status }),
          await depositOf(s, { leaseId: leases[1], status }),
        ] as const;
        const at = (route: typeof via, which: 0 | 1) =>
          route === "release"
            ? `/api/deposit/${deposits[which]}/release`
            : `/api/lease/${leases[which]}/settle-deposit`;
        const kept = action === "retain" ? { amountMinor: "20000", reason: "Dent" } : {};
        return {
          path: at(via, 0),
          body: { action, ...kept, occurredOn: "2026-07-15" },
          changes: {
            via: { path: at(via === "release" ? "settle-deposit" : "release", 0) },
            [via === "release" ? "depositId" : "leaseId"]: { path: at(via, 1) },
            movementType: { body: { action: action === "refund" ? "apply" : "refund" } },
            occurredOn: { body: { occurredOn: "2026-07-16" } },
            ...(action === "retain"
              ? {
                  amountMinor: { body: { amountMinor: "10000" } },
                  reason: { body: { reason: "Scratch" } },
                }
              : {}),
            // The same movement, asked for as a single movement of the deposit.
            "via (as a movement)": {
              path: `/api/deposit/${deposits[0]}/movement`,
              body: {
                action: undefined,
                ...{
                  refund: { movementType: "refunded", amountMinor: "50000" },
                  retain: { movementType: "retained" },
                  apply: { movementType: "applied", amountMinor: "30000", obligationId: firstDue },
                }[action],
              },
            },
          },
        };
      },
    })),
  );

  const ENTRIES: { name: string; status: number; prepare: (s: Setup) => Promise<Entry> | Entry }[] =
    [
      {
        name: "payment",
        status: 201,
        prepare: (s) => ({
          path: "/api/payment",
          body: {
            direction: "paid",
            partyType: "customer",
            partyId: s.customerId,
            amountMinor: "50000",
            occurredOn: "2026-07-15",
          },
          changes: {
            direction: { body: { direction: "received" } },
            partyType: { body: { partyType: "driver" } },
            partyId: { body: { partyId: s.other.customerId } },
            amountMinor: { body: { amountMinor: "60000" } },
            occurredOn: { body: { occurredOn: "2026-07-16" } },
          },
        }),
      },
      {
        name: "cost",
        status: 201,
        prepare: async (s) => ({
          path: "/api/expense",
          body: {
            vehicleId: s.vehicleId,
            tripId: await s.ctx.createTrip(s.businessId, s.vehicleId, s.periodId),
            category: "fuel",
            amountMinor: "50000",
            spentOn: "2026-07-15",
            borneBy: "customer",
            borneByCustomerId: s.customerId,
            paidByUserId: s.partnerId,
            note: "Full tank",
            litres: 20.55,
            odometerReadingKm: 45000,
            odometerSource: "reported",
          },
          changes: {
            vehicleId: { body: { vehicleId: s.other.vehicleId } },
            tripId: { body: { tripId: newId() } },
            incidentId: { body: { incidentId: newId() } },
            category: { body: { category: "other" } },
            amountMinor: { body: { amountMinor: "60000" } },
            spentOn: { body: { spentOn: "2026-07-16" } },
            borneBy: { body: { borneBy: "us" } },
            borneByDriverId: { body: { borneByDriverId: s.driverId } },
            borneByCustomerId: { body: { borneByCustomerId: s.other.customerId } },
            paidByUserId: { body: { paidByUserId: s.ownerId } },
            note: { body: { note: "Half a tank" } },
            replacesId,
            odometerReadingKm: { body: { odometerReadingKm: 45001 } },
            odometerSource: { body: { odometerSource: "photo" } },
            litres: { body: { litres: 20.56 } },
          },
        }),
      },
      {
        name: "banking",
        status: 201,
        prepare: (s) => ({
          path: "/api/banking-event",
          body: {
            amountRecordedMinor: "100000",
            amountCountedMinor: "90000",
            discrepancyBearer: "unattributed",
            bankedOn: "2026-07-15",
            destination: "BOC",
            reference: "Slip 1",
          },
          changes: {
            fromUserId: { token: s.partnerToken },
            amountRecordedMinor: { body: { amountRecordedMinor: "110000" } },
            amountCountedMinor: { body: { amountCountedMinor: "80000" } },
            bankedOn: { body: { bankedOn: "2026-07-16" } },
            destination: { body: { destination: "HNB" } },
            reference: { body: { reference: "Slip 2" } },
            discrepancyBearer: { body: { discrepancyBearer: "absorbed" } },
            replacesId,
          },
        }),
      },
      {
        name: "advance",
        status: 201,
        prepare: async (s) => ({
          path: "/api/advance",
          body: {
            driverId: s.driverId,
            tripId: await s.ctx.createTrip(s.businessId, s.vehicleId, s.periodId),
            amountMinor: "50000",
            issuedOn: "2026-07-15",
          },
          changes: {
            driverId: { body: { driverId: s.other.driverId } },
            tripId: {
              body: { tripId: await s.ctx.createTrip(s.businessId, s.vehicleId, s.periodId) },
            },
            amountMinor: { body: { amountMinor: "60000" } },
            issuedOn: { body: { issuedOn: "2026-07-16" } },
            replacesId,
          },
        }),
      },
      {
        name: "advance settled",
        status: 200,
        prepare: async (s) => {
          const of = async () =>
            `/api/advance/${await s.ctx.createAdvance(s.businessId, s.periodId, s.driverId, { amountMinor: 50_000n })}/settle`;
          return {
            path: await of(),
            body: { kind: "returned", amountMinor: "20000", occurredOn: "2026-07-15" },
            changes: {
              advanceId: { path: await of() },
              kind: { body: { kind: "spent" } },
              amountMinor: { body: { amountMinor: "10000" } },
              occurredOn: { body: { occurredOn: "2026-07-16" } },
              replacesId,
            },
          };
        },
      },
      {
        name: "deposit applied to a due",
        status: 200,
        prepare: async (s) => ({
          path: `/api/deposit/${await depositOf(s, {})}/movement`,
          body: {
            movementType: "applied",
            amountMinor: "20000",
            occurredOn: "2026-07-15",
            reason: "Agreed",
            obligationId: await due(s),
          },
          changes: {
            depositId: { path: `/api/deposit/${await depositOf(s, {})}/movement` },
            amountMinor: { body: { amountMinor: "10000" } },
            occurredOn: { body: { occurredOn: "2026-07-16" } },
            reason: { body: { reason: "Asked" } },
            obligationId: { body: { obligationId: await due(s) } },
            replacesId,
          },
          elsewhere: ["movementType", "via"],
        }),
      },
      {
        name: "deposit handed back",
        status: 200,
        prepare: async (s) => {
          const id = await depositOf(s, { leaseId: await closingLease(s, s.vehicleId) });
          return {
            path: `/api/deposit/${id}/movement`,
            body: { movementType: "refunded", amountMinor: "20000", occurredOn: "2026-07-15" },
            changes: {
              via: { path: `/api/deposit/${id}/release`, body: { action: "refund" } },
              depositId: { path: `/api/deposit/${await depositOf(s, {})}/movement` },
              movementType: { body: { movementType: "retained" } },
              amountMinor: { body: { amountMinor: "10000" } },
              occurredOn: { body: { occurredOn: "2026-07-16" } },
              reason: { body: { reason: "Agreed" } },
              replacesId,
            },
            elsewhere: ["obligationId"],
          };
        },
      },
      ...DISPOSALS,
      {
        name: "capital contribution",
        status: 201,
        prepare: (s) => ({
          path: "/api/capital-contribution",
          body: {
            vehicleId: s.vehicleId,
            userId: s.partnerId,
            amountMinor: "50000",
            contributedOn: "2026-07-15",
            note: "Tyres",
          },
          changes: {
            vehicleId: { body: { vehicleId: s.other.vehicleId } },
            userId: { body: { userId: s.ownerId } },
            amountMinor: { body: { amountMinor: "60000" } },
            contributedOn: { body: { contributedOn: "2026-07-16" } },
            note: { body: { note: "Battery" } },
            replacesId,
          },
        }),
      },
      {
        name: "partner payout",
        status: 201,
        prepare: (s) => ({
          path: "/api/partner-payout",
          body: {
            userId: s.partnerId,
            amountMinor: "50000",
            kind: "payout",
            occurredOn: "2026-07-15",
          },
          changes: {
            userId: { body: { userId: s.ownerId } },
            amountMinor: { body: { amountMinor: "60000" } },
            kind: { body: { kind: "partner_settlement" } },
            occurredOn: { body: { occurredOn: "2026-07-16" } },
            replacesId,
          },
        }),
      },
      {
        name: "write-off",
        status: 201,
        prepare: async (s) => ({
          path: "/api/write-off",
          body: {
            obligationId: await due(s),
            // Both named, which is accepted: only partyType says whose it is.
            partyType: "customer",
            partyCustomerId: s.customerId,
            partyDriverId: s.driverId,
            vehicleId: s.vehicleId,
            amountMinor: "20000",
            reason: "Left the country",
            writtenOffOn: "2026-07-15",
          },
          changes: {
            obligationId: { body: { obligationId: await due(s) } },
            partyCustomerId: { body: { partyCustomerId: s.other.customerId } },
            partyDriverId: { body: { partyDriverId: s.other.driverId } },
            partyType: { body: { partyType: "driver" } },
            vehicleId: { body: { vehicleId: s.other.vehicleId } },
            amountMinor: { body: { amountMinor: "10000" } },
            reason: { body: { reason: "Agreed" } },
            writtenOffOn: { body: { writtenOffOn: "2026-07-16" } },
            replacesId,
          },
        }),
      },
      {
        name: "write-off recovery",
        status: 201,
        prepare: async (s) => {
          const of = async () =>
            `/api/write-off/${await saved(s, "/api/write-off", {
              partyType: "customer",
              partyCustomerId: s.customerId,
              amountMinor: "50000",
              reason: "Left the country",
              writtenOffOn: "2026-07-10",
            })}/recovery`;
          return {
            path: await of(),
            body: { amountMinor: "20000", occurredOn: "2026-07-15" },
            changes: {
              writeOffId: { path: await of() },
              amountMinor: { body: { amountMinor: "10000" } },
              occurredOn: { body: { occurredOn: "2026-07-16" } },
              replacesId,
            },
          };
        },
      },
      {
        name: "late charge",
        status: 201,
        prepare: async (s) => {
          await s.ctx.createObligation(s.businessId, s.periodId, {
            direction: "owed_by_us",
            driverId: s.driverId,
            kind: "driver_fee",
            amountMinor: 50_000n,
          });
          return {
            path: "/api/post-closure-charge",
            body: {
              partyType: "driver",
              partyDriverId: s.driverId,
              vehicleId: s.vehicleId,
              sourceType: "trip",
              sourceId: await s.ctx.createTrip(s.businessId, s.vehicleId, s.periodId),
              amountMinor: "20000",
              dueOn: "2026-07-15",
              deductFromFee: true,
            },
            changes: {
              partyCustomerId: { body: { partyCustomerId: s.customerId } },
              partyDriverId: { body: { partyDriverId: s.other.driverId } },
              vehicleId: { body: { vehicleId: s.other.vehicleId } },
              sourceType: { body: { sourceType: "lease" } },
              sourceId: { body: { sourceId: newId() } },
              amountMinor: { body: { amountMinor: "10000" } },
              dueOn: { body: { dueOn: "2026-07-16" } },
              deductFromFee: { body: { deductFromFee: false } },
              replacesId,
            },
          };
        },
      },
      {
        name: "adjustment",
        status: 201,
        prepare: async (s) => ({
          path: "/api/adjustment",
          body: {
            obligationId: await due(s),
            adjustmentType: "late_fee",
            amountMinor: "5000",
            sign: 1,
            reason: "Two weeks late",
            occurredOn: "2026-07-15",
          },
          changes: {
            obligationId: { body: { obligationId: await due(s) } },
            adjustmentType: { body: { adjustmentType: "extra_charge" } },
            amountMinor: { body: { amountMinor: "6000" } },
            sign: { body: { sign: -1 } },
            reason: { body: { reason: "Agreed" } },
            occurredOn: { body: { occurredOn: "2026-07-16" } },
            replacesId,
          },
        }),
      },
      {
        name: "vehicle loan",
        status: 201,
        prepare: (s) => ({
          path: "/api/vehicle-loan",
          body: {
            ...loan(s.vehicleId),
            monthlyPaymentMinor: "12500",
            paymentDay: 5,
            downPaymentMinor: "20000",
            downPaymentByUserId: s.partnerId,
            liabilityOwnerUserId: s.partnerId,
            purchaseCostMinor: "120000",
          },
          changes: {
            vehicleId: { body: { vehicleId: s.other.vehicleId } },
            lender: { body: { lender: "LOLC" } },
            liabilityOwner: { body: { liabilityOwnerUserId: s.ownerId } },
            principalMinor: { body: { principalMinor: "90000" } },
            totalRepayableMinor: { body: { totalRepayableMinor: "160000" } },
            termMonths: { body: { termMonths: 24 } },
            monthlyPaymentMinor: { body: { monthlyPaymentMinor: "13000" } },
            paymentDay: { body: { paymentDay: 6 } },
            downPaymentMinor: { body: { downPaymentMinor: "30000" } },
            downPaymentByUserId: { body: { downPaymentByUserId: s.ownerId } },
            startedOn: { body: { startedOn: "2026-07-16" } },
            purchaseCostMinor: { body: { purchaseCostMinor: "130000" } },
          },
        }),
      },
      {
        name: "loan payment",
        status: 201,
        prepare: async (s) => {
          const of = async (vehicleId: string) =>
            `/api/vehicle-loan/${await saved(s, "/api/vehicle-loan", loan(vehicleId))}/payment`;
          return {
            path: await of(s.vehicleId),
            body: { amountMinor: "20000", paidOn: "2026-07-15", note: "July" },
            changes: {
              loanId: { path: await of(s.other.vehicleId) },
              amountMinor: { body: { amountMinor: "10000" } },
              paidOn: { body: { paidOn: "2026-07-16" } },
              note: { body: { note: "August" } },
              replacesId,
            },
          };
        },
      },
      {
        name: "offset",
        status: 201,
        prepare: async (s) => {
          for (const driverId of [s.driverId, s.other.driverId]) {
            for (const direction of ["owed_to_us", "owed_by_us"] as const) {
              await s.ctx.createObligation(s.businessId, s.periodId, {
                direction,
                driverId,
                amountMinor: 50_000n,
              });
            }
          }
          return {
            path: "/api/offset",
            body: {
              driverId: s.driverId,
              amountMinor: "20000",
              occurredOn: "2026-07-15",
              note: "Agreed",
            },
            changes: {
              driverId: { body: { driverId: s.other.driverId } },
              amountMinor: { body: { amountMinor: "10000" } },
              occurredOn: { body: { occurredOn: "2026-07-16" } },
              note: { body: { note: "Asked" } },
              replacesId,
            },
          };
        },
      },
      {
        name: "payment correction",
        status: 200,
        prepare: async (s) => {
          const of = async () =>
            `/api/payment/${await saved(s, "/api/payment", {
              partyType: "customer",
              partyId: s.customerId,
              amountMinor: "50000",
              occurredOn: "2026-07-10",
            })}/correct`;
          return {
            path: await of(),
            body: {
              differenceMinor: "20000",
              bearer: "back_to_arrears",
              reason: "Short by two",
              correctedOn: "2026-07-15",
            },
            changes: {
              paymentId: { path: await of() },
              differenceMinor: { body: { differenceMinor: "10000" } },
              bearer: { body: { bearer: "absorbed_loss" } },
              reason: { body: { reason: "Short by one" } },
              correctedOn: { body: { correctedOn: "2026-07-16" } },
            },
          };
        },
      },
    ];

  describe.each(ENTRIES)("$name", ({ status, prepare }) => {
    it("each compared detail, changed alone, is refused", () =>
      inBusiness(async (s) => {
        const { path, body, changes } = await prepare(s);
        const sent = { ...body, requestKey: newId() };
        expect((await send(s.token, path, sent)).status).toBe(status);

        const answers: Record<string, unknown> = {};
        for (const [detail, change] of Object.entries(changes)) {
          answers[detail] = await send(change.token ?? s.token, change.path ?? path, {
            ...sent,
            ...change.body,
          });
        }

        expect(answers).toMatchObject(
          Object.fromEntries(Object.keys(changes).map((detail) => [detail, REUSED])),
        );
      }));

    it("this list of details is the one the server compares", () =>
      inBusiness(async (s) => {
        const { path, body, changes, elsewhere = [] } = await prepare(s);
        const sent = { ...body, requestKey: newId() };
        await send(s.token, path, sent);
        compared.names.clear();
        await send(s.token, path, sent);

        const listed = [...Object.keys(changes).filter((d) => !d.includes(" ")), ...elsewhere];
        expect([...compared.names].sort()).toEqual(listed.sort());
      }));

    it("each detail that may be left out, left out of the repeat, is refused", () =>
      inBusiness(async (s) => {
        const { path, body } = await prepare(s);
        const sent = { ...body, requestKey: newId() };
        await send(s.token, path, sent);

        const answers: Record<string, unknown> = {};
        for (const detail of Object.keys(body)) {
          const answer = await send(s.token, path, { ...sent, [detail]: undefined });
          // 400: the request cannot be sent without it.
          if (answer.status !== 400) answers[detail] = answer;
        }

        expect(answers).toMatchObject(
          Object.fromEntries(Object.keys(answers).map((detail) => [detail, REUSED])),
        );
      }));

    it("the same ids in capitals are the same entry", () =>
      inBusiness(async (s) => {
        const { path, body } = await prepare(s);
        const sent = { ...body, requestKey: newId() };
        const capitals = (text: string) =>
          text.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (id) => id.toUpperCase());

        const first = await send(s.token, path, sent);
        const second = await send(
          s.token,
          capitals(path),
          JSON.parse(capitals(JSON.stringify(sent))) as Body,
        );

        expect(second.status).toBe(status);
        expect(JSON.stringify(second.body).toLowerCase()).toBe(
          JSON.stringify(first.body).toLowerCase(),
        );
      }));
  });

  describe("one key sent to two endpoints", () => {
    const contribution = (s: Setup) => ({
      path: "/api/capital-contribution",
      body: {
        vehicleId: s.vehicleId,
        userId: s.partnerId,
        amountMinor: "20000",
        contributedOn: "2026-07-01",
      },
    });
    const loanWithDownPayment = (s: Setup) => ({
      path: "/api/vehicle-loan",
      body: {
        ...loan(s.vehicleId),
        downPaymentMinor: "20000",
        downPaymentByUserId: s.partnerId,
      },
    });
    const offset = (s: Setup) => ({
      path: "/api/offset",
      body: { driverId: s.driverId, amountMinor: "20000", occurredOn: "2026-07-15" },
    });
    const deductedCharge = async (s: Setup) => ({
      path: "/api/post-closure-charge",
      body: {
        partyType: "driver",
        partyDriverId: s.driverId,
        sourceType: "trip",
        sourceId: await s.ctx.createTrip(s.businessId, s.vehicleId, s.periodId),
        amountMinor: "20000",
        dueOn: "2026-07-15",
        deductFromFee: true,
      },
    });

    // Deposits are the third pair; their `via` is changed in the lists above.
    it.each([
      { name: "a contribution, then a loan", first: contribution, second: loanWithDownPayment },
      { name: "a loan, then a contribution", first: loanWithDownPayment, second: contribution },
      { name: "an offset, then a deducted charge", first: offset, second: deductedCharge },
      { name: "a deducted charge, then an offset", first: deductedCharge, second: offset },
    ])("409 REQUEST_KEY_REUSED — $name", ({ first, second }) =>
      inBusiness(async (s) => {
        for (const direction of ["owed_to_us", "owed_by_us"] as const) {
          await s.ctx.createObligation(s.businessId, s.periodId, {
            direction,
            driverId: s.driverId,
            amountMinor: 90_000n,
          });
        }
        const requestKey = newId();
        const [one, two] = [await first(s), await second(s)];
        const rows = async () =>
          (
            await db.execute(sql`
              SELECT (SELECT count(*) FROM capital_contribution WHERE business_id = ${s.businessId})::text AS contributions,
                     (SELECT count(*) FROM vehicle_loan WHERE vehicle_id = ${s.vehicleId})::text AS loans,
                     (SELECT count(*) FROM offset_record WHERE business_id = ${s.businessId})::text AS offsets,
                     (SELECT count(*) FROM obligation WHERE business_id = ${s.businessId})::text AS dues`)
          ).rows;

        const saves = await send(s.token, one.path, { ...one.body, requestKey });
        const before = await rows();
        const refused = await send(s.token, two.path, { ...two.body, requestKey });

        expect(saves.status).toBe(201);
        expect(refused).toMatchObject(REUSED);
        expect(await rows()).toEqual(before);
      }),
    );
  });

  describe("what has happened since does not change what was sent", () => {
    const charge = async (s: Setup, extra: Body) => ({
      partyType: "driver",
      partyDriverId: s.driverId,
      sourceType: "trip",
      sourceId: await s.ctx.createTrip(s.businessId, s.vehicleId, s.periodId),
      amountMinor: "50000",
      dueOn: "2026-07-15",
      requestKey: newId(),
      ...extra,
    });
    const paidByDriver = (s: Setup) =>
      saved(s, "/api/payment", {
        partyType: "driver",
        partyId: s.driverId,
        amountMinor: "50000",
        occurredOn: "2026-07-10",
      });

    it("a late charge that has had a late fee added is still the charge that was sent", () =>
      inBusiness(async (s) => {
        const sent = await charge(s, {});
        const first = await send(s.token, "/api/post-closure-charge", sent);
        const obligationId = first.body.obligationId;
        const fee = await send(s.token, "/api/adjustment", {
          obligationId,
          adjustmentType: "late_fee",
          amountMinor: "5000",
          sign: 1,
          occurredOn: "2026-07-16",
        });
        const second = await send(s.token, "/api/post-closure-charge", sent);
        // What it has grown to is not what was sent.
        const grown = await send(s.token, "/api/post-closure-charge", {
          ...sent,
          amountMinor: "55000",
        });

        expect(fee.status).toBe(201);
        expect(second).toEqual(first);
        expect(grown).toMatchObject(REUSED);
      }));

    it("a charge his credit covered, whose payment is then corrected, is still that charge", () =>
      inBusiness(async (s) => {
        const paymentId = await paidByDriver(s);
        const sent = await charge(s, { deductFromFee: true });
        const first = await send(s.token, "/api/post-closure-charge", sent);
        const corrected = await send(s.token, `/api/payment/${paymentId}/correct`, {
          differenceMinor: "50000",
          bearer: "back_to_arrears",
          reason: "Never arrived",
          correctedOn: "2026-07-16",
        });
        const second = await send(s.token, "/api/post-closure-charge", sent);

        expect(first.body).toMatchObject({ status: "paid", deductedFromFeeOffsetId: null });
        expect(corrected.status).toBe(200);
        expect(second).toEqual({ status: 201, body: { ...first.body, status: "pending" } });
      }));

    it("409 — asking to deduct a charge first saved without it, and paid since", () =>
      inBusiness(async (s) => {
        const sent = await charge(s, {});
        const first = await send(s.token, "/api/post-closure-charge", sent);
        await paidByDriver(s);
        const same = await send(s.token, "/api/post-closure-charge", sent);
        const deducted = await send(s.token, "/api/post-closure-charge", {
          ...sent,
          deductFromFee: true,
        });

        expect(same).toEqual({ status: 201, body: { ...first.body, status: "paid" } });
        expect(deducted).toMatchObject(REUSED);
      }));

    it("a loan whose vehicle's price has been changed is still the loan that was sent", () =>
      inBusiness(async (s) => {
        const sent = {
          ...loan(s.vehicleId),
          purchaseCostMinor: "120000",
          requestKey: newId(),
        };
        const first = await send(s.token, "/api/vehicle-loan", sent);
        await db.execute(
          sql`UPDATE vehicle SET purchase_cost_minor = 125000 WHERE id = ${s.vehicleId}`,
        );
        const second = await send(s.token, "/api/vehicle-loan", sent);
        // The price there now is not the one that was sent.
        const changed = await send(s.token, "/api/vehicle-loan", {
          ...sent,
          purchaseCostMinor: "125000",
        });

        expect(first.status).toBe(201);
        expect(second.status).toBe(201);
        expect(second.body.id).toBe(first.body.id);
        expect(changed).toMatchObject(REUSED);
      }));

    it("409 — a date on a repeat of an adjustment first sent without one", () =>
      inBusiness(async (s) => {
        const sent = {
          obligationId: await due(s),
          adjustmentType: "late_fee",
          amountMinor: "5000",
          sign: 1,
          requestKey: newId(),
        };
        const first = await send(s.token, "/api/adjustment", sent);
        const same = await send(s.token, "/api/adjustment", sent);
        const dated = await send(s.token, "/api/adjustment", {
          ...sent,
          occurredOn: "2026-07-15",
        });

        expect(first.status).toBe(201);
        expect(same).toEqual(first);
        expect(dated).toMatchObject(REUSED);
      }));

    /** The vehicle turns out to have been rented out that day, so a cost on it would now default to the customer. */
    async function rentOut(s: Setup) {
      await s.ctx.setVehicleArrangement(s.vehicleId, "A", { effectiveFrom: "2026-07-01" });
      await s.ctx.createLease(s.businessId, s.vehicleId, s.customerId, { status: "active" });
    }
    const fuel = (s: Setup) => ({
      vehicleId: s.vehicleId,
      category: "fuel",
      amountMinor: "50000",
      spentOn: "2026-07-15",
      requestKey: newId(),
    });

    it("a cost that did not say who bears it is still that cost once the default has changed", () =>
      inBusiness(async (s) => {
        const sent = fuel(s);
        const first = await send(s.token, "/api/expense", sent);
        await rentOut(s);
        const second = await send(s.token, "/api/expense", sent);
        const said = await send(s.token, "/api/expense", { ...sent, borneBy: "us" });
        const now = await send(s.token, "/api/expense", { ...sent, requestKey: newId() });

        expect(first).toMatchObject({ status: 201, body: { borneBy: "us" } });
        expect(second).toEqual(first);
        // Saying it, even as it was saved, is not the request that was sent.
        expect(said).toMatchObject(REUSED);
        // The default really has changed.
        expect(now).toMatchObject({ status: 201, body: { borneBy: "customer" } });
      }));

    it("409 — leaving out who bears a cost first sent with it, though the default is the same", () =>
      inBusiness(async (s) => {
        const sent = fuel(s);
        const first = await send(s.token, "/api/expense", { ...sent, borneBy: "us" });
        const second = await send(s.token, "/api/expense", sent);

        expect(first.status).toBe(201);
        expect(second).toMatchObject(REUSED);
      }));

    it("a cost saved with a key before migration 0049 is matched on who it was saved as borne by", () =>
      inBusiness(async (s) => {
        const sent = fuel(s);
        const first = await send(s.token, "/api/expense", sent);
        await db.execute(
          sql`UPDATE expense SET request_details = NULL WHERE business_id = ${s.businessId}`,
        );
        const second = await send(s.token, "/api/expense", sent);
        await rentOut(s);
        const third = await send(s.token, "/api/expense", sent);

        expect(second).toEqual(first);
        expect(third).toMatchObject(REUSED);
      }));
  });

  describe("an entry changed or cancelled since", () => {
    it("409 — an amount corrected in part", () =>
      inBusiness(async (s) => {
        const sent = {
          partyType: "customer",
          partyId: s.customerId,
          amountMinor: "50000",
          occurredOn: "2026-07-15",
          requestKey: newId(),
        };
        const first = await send(s.token, "/api/payment", sent);
        const corrected = await send(s.token, `/api/payment/${String(first.body.id)}/correct`, {
          differenceMinor: "10000",
          bearer: "back_to_arrears",
          reason: "Short by one",
          correctedOn: "2026-07-16",
        });
        const second = await send(s.token, "/api/payment", sent);

        expect(corrected.status).toBe(200);
        expect(second).toMatchObject(CANCELLED);
      }));

    // Three dues, so three movements: the first carries the key, and undoing
    // any of them is undoing part of what was saved.
    it.each(
      (["release", "settle-deposit"] as const).flatMap((via) =>
        [0, 1, 2].map((undone) => ({ via, undone })),
      ),
    )("409 — $via: apply, with movement $undone of its three undone", ({ via, undone }) =>
      inBusiness(async (s) => {
        for (let i = 0; i < 3; i++) await due(s, 10_000n);
        const leaseId = await closingLease(s, s.vehicleId);
        const depositId = await depositOf(s, {
          leaseId,
          status: via === "release" ? "hold_window" : "held",
        });
        const path =
          via === "release"
            ? `/api/deposit/${depositId}/release`
            : `/api/lease/${leaseId}/settle-deposit`;
        const sent = { action: "apply", occurredOn: "2026-07-15", requestKey: newId() };

        const first = await send(s.token, path, sent);
        const same = await send(s.token, path, sent);
        const movements = await db
          .select({ id: depositMovement.id, key: depositMovement.requestKey })
          .from(depositMovement)
          .where(
            sql`${eq(depositMovement.depositId, depositId)} AND ${depositMovement.movementType} = 'applied'`,
          )
          .orderBy(depositMovement.id);
        const cancelled = await send(
          s.token,
          `/api/deposit/${depositId}/movement/${movements[undone]?.id ?? ""}/void`,
          { reason: "Wrong due" },
        );
        const second = await send(s.token, path, sent);

        expect(first.status).toBe(200);
        expect(same).toEqual(first);
        expect(movements.map((m) => m.key)).toEqual([sent.requestKey, null, null]);
        expect(cancelled.status).toBe(200);
        expect(second).toMatchObject(CANCELLED);
      }),
    );

    it("undoing an apply does not refuse the repeat of a later one on the same deposit", () =>
      inBusiness(async (s) => {
        await due(s, 10_000n);
        const depositId = await depositOf(s, {
          status: "hold_window",
          holdReleaseDate: "2026-07-31",
        });
        const path = `/api/deposit/${depositId}/release`;
        const apply = () => ({ action: "apply", occurredOn: "2026-07-15", requestKey: newId() });
        const [earlier, later] = [apply(), apply()];

        await send(s.token, path, earlier);
        const [movement] = await db
          .select({ id: depositMovement.id })
          .from(depositMovement)
          .where(eq(depositMovement.requestKey, earlier.requestKey));
        await send(s.token, `/api/deposit/${depositId}/movement/${movement?.id ?? ""}/void`, {
          reason: "Wrong day",
        });
        const first = await send(s.token, path, later);
        const second = await send(s.token, path, later);

        expect(first.status).toBe(200);
        expect(second).toEqual(first);
      }));
  });

  describe("sent and ignored, the first time and after", () => {
    it.each(
      (["release", "settle-deposit"] as const).flatMap((via) =>
        (["refund", "apply"] as const).map((action) => ({ via, action })),
      ),
    )("$via: an amount or a reason with a $action", ({ via, action }) =>
      inBusiness(async (s) => {
        await due(s, 10_000n);
        const leaseId = await closingLease(s, s.vehicleId);
        const depositId = await depositOf(s, {
          leaseId,
          status: via === "release" ? "hold_window" : "held",
        });
        const path =
          via === "release"
            ? `/api/deposit/${depositId}/release`
            : `/api/lease/${leaseId}/settle-deposit`;
        const sent = { action, amountMinor: "1", occurredOn: "2026-07-15", requestKey: newId() };

        const first = await send(s.token, path, sent);
        const second = await send(s.token, path, { ...sent, amountMinor: "2", reason: "Agreed" });
        const [movement] = await db
          .select({ amountMinor: depositMovement.amountMinor, reason: depositMovement.reason })
          .from(depositMovement)
          .where(eq(depositMovement.requestKey, sent.requestKey));

        expect(first.status).toBe(200);
        expect(second).toEqual(first);
        // Neither the one sent first nor the one sent after was used.
        expect(movement).toEqual({
          amountMinor: action === "refund" ? 50_000n : 10_000n,
          reason: null,
        });
      }),
    );

    it("a cost: a driver or customer named without saying the cost is theirs", () =>
      inBusiness(async (s) => {
        const sent = {
          category: "office",
          amountMinor: "50000",
          spentOn: "2026-07-15",
          borneByDriverId: s.driverId,
          requestKey: newId(),
        };
        const first = await send(s.token, "/api/expense", sent);
        const second = await send(s.token, "/api/expense", {
          ...sent,
          borneByDriverId: s.other.driverId,
          borneByCustomerId: s.customerId,
        });

        expect(first).toMatchObject({
          status: 201,
          body: { borneBy: "us", borneByDriverId: null, borneByCustomerId: null },
        });
        expect(second).toEqual(first);
      }));
  });
});
