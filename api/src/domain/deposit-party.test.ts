import { describe, expect, it } from "vitest";
import { depositParty } from "./deposit-party.js";

const id = "01a2a608-0dc8-72bd-b189-c1288e236651";
const party = "01a2a608-1c68-73e7-9419-e1cb9f05e2be";
const other = "01a2a608-2c56-7399-85ac-e5ea92350965";

describe("depositParty (GAP-231 review, F2)", () => {
  it.each([
    ["customer", party, null],
    ["driver", null, party],
  ] as const)("a %s deposit naming exactly its own party passes through", (partyType, c, d) => {
    expect(depositParty({ id, partyType, partyCustomerId: c, partyDriverId: d })).toEqual({
      partyType,
      partyCustomerId: c,
      partyDriverId: d,
    });
  });

  it.each([
    ["customer", null, null],
    ["customer", null, party],
    ["customer", party, other],
    ["driver", null, null],
    ["driver", party, null],
    ["driver", other, party],
  ] as const)(
    "a %s deposit with customer=%s driver=%s throws rather than answer with a wrong party",
    (partyType, c, d) => {
      expect(() => depositParty({ id, partyType, partyCustomerId: c, partyDriverId: d })).toThrow(
        /does not name exactly that party/,
      );
    },
  );
});
