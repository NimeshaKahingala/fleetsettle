import { describe, expect, it } from "vitest";
import {
  createOffsetRequestSchema,
  depositMovementRequestSchema,
  depositResponseSchema,
  issueAdvanceRequestSchema,
  takeDriverDepositRequestSchema,
  voidedDepositMovementResponseSchema,
} from "./driver-money.js";

const driverId = "11111111-1111-4111-8111-111111111111";
const obligationId = "33333333-3333-4333-8333-333333333333";

describe("issueAdvanceRequestSchema", () => {
  it("accepts an advance with no trip attached", () => {
    const result = issueAdvanceRequestSchema.safeParse({
      driverId,
      amountMinor: "1000000",
      issuedOn: "2026-07-15",
    });
    expect(result.success).toBe(true);
  });

  it("rejects a zero or negative amount", () => {
    expect(
      issueAdvanceRequestSchema.safeParse({
        driverId,
        amountMinor: "0",
        issuedOn: "2026-07-15",
      }).success,
    ).toBe(false);
  });
});

describe("takeDriverDepositRequestSchema", () => {
  it("accepts a positive deposit amount", () => {
    const result = takeDriverDepositRequestSchema.safeParse({
      driverId,
      amountMinor: "500000",
      occurredOn: "2026-07-15",
    });
    expect(result.success).toBe(true);
  });
});

describe("depositMovementRequestSchema", () => {
  it("GAP-6: rejects 'applied' with no obligationId", () => {
    const result = depositMovementRequestSchema.safeParse({
      movementType: "applied",
      amountMinor: "30000",
      occurredOn: "2026-07-15",
    });
    expect(result.success).toBe(false);
  });

  it("GAP-6: rejects obligationId given for a non-'applied' movement", () => {
    const result = depositMovementRequestSchema.safeParse({
      movementType: "topped_up",
      amountMinor: "30000",
      occurredOn: "2026-07-15",
      obligationId,
    });
    expect(result.success).toBe(false);
  });

  it("GAP-6: accepts 'applied' with an obligationId", () => {
    const result = depositMovementRequestSchema.safeParse({
      movementType: "applied",
      amountMinor: "30000",
      occurredOn: "2026-07-15",
      obligationId,
    });
    expect(result.success).toBe(true);
  });
});

describe("createOffsetRequestSchema", () => {
  it("accepts an offset with a note", () => {
    const result = createOffsetRequestSchema.safeParse({
      driverId,
      amountMinor: "400000",
      occurredOn: "2026-07-15",
      note: "Settling arrears against his trip fee",
    });
    expect(result.success).toBe(true);
  });
});

/** GAP-231 review (F2): the party is enforced, not only described — exactly the id `partyType` names, the other null. */
describe("depositResponseSchema / voidedDepositMovementResponseSchema party", () => {
  const depositId = "44444444-4444-4444-8444-444444444444";
  const customerId = "55555555-5555-4555-8555-555555555555";
  const base = { id: depositId, status: "held", heldMinor: "20000" } as const;
  const movement = { movementId: obligationId, movementReplacesId: null };
  const cases = [
    ["customer", customerId, null, true],
    ["driver", null, driverId, true],
    ["customer", null, null, false],
    ["customer", customerId, driverId, false],
    ["customer", null, driverId, false],
    ["driver", customerId, null, false],
  ] as const;

  it.each(cases)("%s, customer=%s, driver=%s → valid: %s", (partyType, c, d, valid) => {
    const deposit = { ...base, partyType, partyCustomerId: c, partyDriverId: d };
    expect(depositResponseSchema.safeParse({ ...deposit, ...movement }).success).toBe(valid);
    expect(
      voidedDepositMovementResponseSchema.safeParse({ id: obligationId, voidedAt: "x", deposit })
        .success,
    ).toBe(valid);
  });
});
