import { describe, expect, it } from "vitest";
import { MAX_MONEY_MINOR } from "../money.js";
import { businessDateSchema, moneyWireSchema } from "./common.js";

describe("moneyWireSchema", () => {
  it("parses a wire string straight to Minor", () => {
    expect(moneyWireSchema.parse("134000")).toBe(134000n);
    expect(moneyWireSchema.parse("-500")).toBe(-500n);
  });

  it("rejects a decimal or a bare number shape", () => {
    expect(moneyWireSchema.safeParse("134000.50").success).toBe(false);
    expect(moneyWireSchema.safeParse("abc").success).toBe(false);
  });

  it("L-1 — rejects '-0' (and '-00') as a failed parse, never by throwing out of the transform", () => {
    for (const bad of ["-0", "-00", "-000"]) {
      const result = moneyWireSchema.safeParse(bad);
      expect(result.success).toBe(false);
    }
    // A genuine zero, and an ordinary negative, both still parse — this is
    // about the one string that cannot round-trip, not zero or negatives
    // generally.
    expect(moneyWireSchema.parse("0")).toBe(0n);
    expect(moneyWireSchema.parse("-500")).toBe(-500n);
  });
  /**
   * GAP-239 review item 5: no upper bound meant "99999999999999999999"
   * passed, reached Postgres, and overflowed the bigint column — a 500. The
   * bound is fifteen digits of minor units (Rs 9,999,999,999,999.99), far
   * above any real figure, with headroom below int8 so that a sum of bounded
   * values cannot overflow either, and inside `Number.MAX_SAFE_INTEGER` so a
   * stored amount read back through `to_jsonb` stays exact.
   */
  it("GAP-239 — refuses a value beyond the bound as a clean issue, never by throwing", () => {
    for (const tooBig of [
      "99999999999999999999",
      "9223372036854775808",
      "1000000000000000",
      "-1000000000000000",
    ]) {
      const result = moneyWireSchema.safeParse(tooBig);
      expect(result.success, tooBig).toBe(false);
      expect(result.error?.issues[0]?.message).toMatch(/too large/);
    }
  });

  it("GAP-239 — every value up to the bound still parses, leading zeros included; the golden figures are untouched", () => {
    expect(MAX_MONEY_MINOR).toBe(999_999_999_999_999n);
    expect(moneyWireSchema.parse("999999999999999")).toBe(MAX_MONEY_MINOR);
    expect(moneyWireSchema.parse("-999999999999999")).toBe(-999_999_999_999_999n);
    expect(moneyWireSchema.parse("0000000000000000000001")).toBe(1n);
    for (const golden of ["134000", "15000", "7500", "13400000", "1500000", "750000"]) {
      expect(moneyWireSchema.parse(golden)).toBe(BigInt(golden));
    }
  });
});

describe("businessDateSchema", () => {
  it("parses YYYY-MM-DD straight to a BusinessDate", () => {
    expect(businessDateSchema.parse("2026-07-12")).toBe("2026-07-12");
  });

  it("rejects anything else, including a full ISO instant", () => {
    expect(businessDateSchema.safeParse("2026-07-12T00:00:00Z").success).toBe(false);
    expect(businessDateSchema.safeParse("12/07/2026").success).toBe(false);
  });
});
