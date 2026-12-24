import { describe, expect, test } from "vitest";
import type { Writer } from "../db/client.js";
import { ValidationError } from "../errors/app-error.js";
import {
  editCustomerDetails,
  editDriverDetails,
  editVehicleDetails,
  type DriverDetailsInput,
} from "./entity-edit.js";

/**
 * GAP-239 review item 6: "Nothing to change" is the domain's own rule, not
 * only the request schema's — a body that arrived without a JSON
 * Content-Type once skipped the schema and reached here as `{}`. This proves
 * the rule holds before any database work, so the writer is never touched.
 */
const untouchedWriter = {
  transaction: () => {
    throw new Error("the writer must not be reached for an empty edit");
  },
} as unknown as Writer;

describe("an edit naming no field is refused before any write (GAP-239)", () => {
  test.each([
    ["driver", () => editDriverDetails(untouchedWriter, "b", "d", {})],
    [
      "driver, keys present but undefined",
      () =>
        editDriverDetails(untouchedWriter, "b", "d", {
          name: undefined,
        } as unknown as DriverDetailsInput),
    ],
    ["customer", () => editCustomerDetails(untouchedWriter, "b", "c", {})],
    ["vehicle", () => editVehicleDetails(untouchedWriter, "b", "v", {})],
  ])("%s", async (_label, run) => {
    await expect(run()).rejects.toThrow(ValidationError);
    await expect(run()).rejects.toThrow("Nothing to change");
  });
});
