import { parseDueAmounts, splitAcrossDues, toWire } from "@fleetsettle/shared";
import type {
  LeaseClosureSummaryResponse,
  ListLeaseObligationsResponse,
  PaymentResponse,
} from "@fleetsettle/shared/schemas";
import { afterAll, describe, expect, it } from "vitest";
import { writer } from "../../src/db/client.js";
import { mintUser, signAccessToken } from "../support/auth.js";
import { get, post } from "../support/client.js";
import { TEST_DATABASE_URL } from "../support/env.js";
import { TestContext } from "../support/factories.js";

type DueOverrides = NonNullable<Parameters<TestContext["createObligation"]>[2]>;

/** Requests take seconds each against a remote branch. */
const SLOW = 60_000;

/**
 * GAP-263: what a person is shown before a payment is what gets recorded. The
 * preview here is made as the client makes it: the customer's open dues off the
 * wire, through `splitAcrossDues`.
 */
describe("the preview of a payment agrees with what is saved (GAP-263)", () => {
  const db = writer(TEST_DATABASE_URL);
  afterAll(async () => {
    await db.$client.end();
  });

  async function setup(dues: DueOverrides[]) {
    const ctx = new TestContext(db);
    const businessId = await ctx.createBusiness();
    const periodId = await ctx.createOpenPeriod(businessId);
    const customerId = await ctx.createCustomer(businessId);
    const ids: string[] = [];
    for (const due of dues) {
      ids.push(
        await ctx.createObligation(businessId, periodId, {
          partyType: "customer",
          customerId,
          kind: "rent",
          amountMinor: 70_000n,
          ...due,
        }),
      );
    }
    const owner = await mintUser(db, ctx, businessId, "owner");
    const token = await signAccessToken(owner.asgardeoSub);
    return { ctx, businessId, customerId, ids, token };
  }

  const older = { dueOn: "2026-06-12" };
  const newer = { dueOn: "2026-07-12" };
  const part = { ...older, status: "part_paid" as const };

  it.each<[string, DueOverrides[], bigint, [number, string][], string]>([
    [
      "a part-written-off due",
      [{ ...part, writtenOffMinor: 40_000n }, newer],
      50_000n,
      [
        [0, "30000"],
        [1, "20000"],
      ],
      "0",
    ],
    [
      "a part-waived due",
      [{ ...part, waivedMinor: 40_000n }, newer],
      50_000n,
      [
        [0, "30000"],
        [1, "20000"],
      ],
      "0",
    ],
    [
      "a part-paid due",
      [{ ...part, settledMinor: 40_000n }, newer],
      50_000n,
      [
        [0, "30000"],
        [1, "20000"],
      ],
      "0",
    ],
    [
      "an overpayment, held as credit",
      [{ ...part, settledMinor: 10_000n, waivedMinor: 5_000n, writtenOffMinor: 15_000n }],
      50_000n,
      [[0, "40000"]],
      "10000",
    ],
    [
      "dues on a lease and a trip, the later one created first",
      [
        { ...newer, sourceType: "billing_period" },
        { ...older, kind: "other", sourceType: "trip" },
      ],
      100_000n,
      [
        [1, "70000"],
        [0, "30000"],
      ],
      "0",
    ],
    [
      "two dues on one day, told apart by id",
      [older, older],
      80_000n,
      [
        [0, "70000"],
        [1, "10000"],
      ],
      "0",
    ],
  ])(
    "%s",
    async (_name, dues, amountMinor, expected, left) => {
      const { ctx, customerId, ids, token } = await setup(dues);

      const listed = await get(`/api/customer/${customerId}/obligation`, token);
      expect(listed.status).toBe(200);
      const rows: ListLeaseObligationsResponse = await listed.json();
      const preview = splitAcrossDues(
        amountMinor,
        rows.map((row) => ({
          id: row.id,
          kind: row.kind,
          dueOn: row.dueOn,
          ...parseDueAmounts(row),
        })),
      );

      const res = await post("/api/payment", token, {
        partyType: "customer",
        partyId: customerId,
        amountMinor: amountMinor.toString(),
        occurredOn: "2026-07-15",
      });
      expect(res.status).toBe(201);
      const saved: PaymentResponse = await res.json();
      ctx.trackCreatedPayment(saved.id);

      expect(
        preview.shares.map((s) => ({
          obligationId: s.due.id,
          amountMinor: toWire(s.takeMinor),
          kind: s.due.kind,
          dueOn: s.due.dueOn,
          status: s.status,
        })),
      ).toEqual(saved.allocations);
      expect(toWire(preview.leftMinor)).toBe(saved.unallocatedMinor);
      // And both are right, not only the same.
      expect(
        saved.allocations.map(({ obligationId, amountMinor: paid }) => [obligationId, paid]),
      ).toEqual(expected.map(([i, amount]) => [ids[i], amount]));
      expect(saved.unallocatedMinor).toBe(left);

      // "settled" and "part paid" in the preview are what the dues then say.
      const after = await get(`/api/customer/${customerId}/obligation`, token);
      const open: ListLeaseObligationsResponse = await after.json();
      const partPaid = preview.shares.filter((s) => s.status === "part_paid").map((s) => s.due.id);
      const touched = new Set(preview.shares.map((s) => s.due.id));
      expect(open.filter((row) => touched.has(row.id)).map((row) => row.id)).toEqual(partPaid);

      await ctx.cleanup();
    },
    SLOW,
  );

  it(
    "the closure summary sends the written-off part, so its dues add up to its total",
    async () => {
      const { ctx, businessId, customerId, token } = await setup([
        { ...part, amountMinor: 7_000_000n, writtenOffMinor: 4_000_000n },
      ]);
      const vehicleId = await ctx.createVehicle(businessId);
      const leaseId = await ctx.createLease(businessId, vehicleId, customerId);

      const res = await get(`/api/lease/${leaseId}/closure-summary`, token);
      expect(res.status).toBe(200);
      const body: LeaseClosureSummaryResponse = await res.json();
      expect(body.totalUnpaidMinor).toBe("3000000");
      expect(body.unpaidObligations).toEqual([
        expect.objectContaining({ amountMinor: "7000000", writtenOffMinor: "4000000" }),
      ]);

      await ctx.cleanup();
    },
    SLOW,
  );
});
