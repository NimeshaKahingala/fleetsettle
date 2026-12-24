import { describe, expect, it } from "vitest";
import { createVehicleRequestSchema, updateVehicleRequestSchema } from "./vehicle.js";

/**
 * GAP-239 second review: a registration is compared with case, spaces,
 * hyphens and en/em dashes ignored (DM §4, D-22). One made of nothing but
 * those normalises to empty — no plate at all, and two of them would collide
 * in the future normalised index. Refused on create and on edit.
 */
describe("registration must contain a letter or number", () => {
  const create = (registration: string) =>
    createVehicleRequestSchema.safeParse({
      registration,
      vehicleType: "Car",
      defaultArrangement: "A",
    });
  const edit = (registration: string) => updateVehicleRequestSchema.safeParse({ registration });

  it.each(["-", " - ", "--", "–", "—", " –—- "])(
    "refuses %j on create and edit, in words",
    (bad) => {
      for (const result of [create(bad), edit(bad)]) {
        expect(result.success).toBe(false);
        expect(JSON.stringify(result.error?.issues)).toMatch(/needs at least one letter or number/);
      }
    },
  );

  it.each(["NB-9999", "nb 9999", "19-1234", "ශ්‍රී 1234", "CAB–1234"])("accepts %j", (good) => {
    expect(create(good).success).toBe(true);
    expect(edit(good).success).toBe(true);
  });
});
