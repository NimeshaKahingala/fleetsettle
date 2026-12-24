import { describe, expect, it } from "vitest";
import { updateBusinessSettingsRequestSchema } from "./business-settings.js";

const parse = (body: unknown) => updateBusinessSettingsRequestSchema.safeParse(body);

describe("updateBusinessSettingsRequestSchema (F-1.13)", () => {
  it("parses the waiver limit to a bigint, never a number", () => {
    const result = parse({ autoWaiveThresholdMinor: "500000" });
    expect(result.success).toBe(true);
    expect(result.data?.autoWaiveThresholdMinor).toBe(500000n);
  });

  it.each([
    ["the lowest day count", { depositHoldDays: 1 }],
    ["the highest day count", { paperworkWarnDays: 365 }],
    ["a zero waiver limit (W-43: waive nothing)", { autoWaiveThresholdMinor: "0" }],
    ["the highest waiver limit", { autoWaiveThresholdMinor: "10000000" }],
    [
      "all four at once",
      {
        autoWaiveThresholdMinor: "5000",
        depositHoldDays: 10,
        paperworkWarnDays: 14,
        holdExpiryDays: 3,
      },
    ],
    ["an empty body — refused later as Nothing to change, not here", {}],
  ])("accepts %s", (_label, body) => {
    expect(parse(body).success).toBe(true);
  });

  it.each([
    ["zero days", { depositHoldDays: 0 }],
    ["negative days", { holdExpiryDays: -3 }],
    ["more than a year", { paperworkWarnDays: 366 }],
    ["a fraction of a day", { holdExpiryDays: 1.5 }],
    ["days as a string", { depositHoldDays: "30" }],
    ["a negative waiver limit", { autoWaiveThresholdMinor: "-1" }],
    ["a waiver limit above Rs 100,000", { autoWaiveThresholdMinor: "10000001" }],
    ["a waiver limit as a number", { autoWaiveThresholdMinor: 5000 }],
    ["a waiver limit with a decimal point", { autoWaiveThresholdMinor: "50.00" }],
    [
      "a business id (tenancy comes from the token alone)",
      {
        businessId: "11111111-1111-4111-8111-111111111111",
      },
    ],
    ["a timezone (W-54)", { timezone: "Europe/London" }],
    ["a currency (W-54)", { currencyCode: "USD" }],
  ])("refuses %s", (_label, body) => {
    expect(parse(body).success).toBe(false);
  });
});
