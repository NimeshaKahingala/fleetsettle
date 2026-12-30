import { describe, expect, it, vi } from "vitest";
import { RequestKeyReusedError } from "../errors/app-error.js";
import { assertSameEntry, saveOnce } from "./request-key.js";

const KEY = "018f0000-0000-7000-8000-000000000001";
const lookup = (...answers: (string | undefined)[]) => {
  const fn = vi.fn<(key: string) => Promise<string | undefined>>();
  for (const answer of answers) fn.mockResolvedValueOnce(answer);
  return fn;
};

describe("saveOnce (GAP-279)", () => {
  it("without a key, saves and never looks anything up", async () => {
    const find = lookup();
    await expect(saveOnce(undefined, find, () => Promise.resolve("new"))).resolves.toBe("new");
    expect(find).not.toHaveBeenCalled();
  });

  it("answers a repeat from what was saved, without trying to save", async () => {
    const save = vi.fn(() => Promise.reject(new Error("the limit is used up")));
    await expect(saveOnce(KEY, lookup("saved"), save)).resolves.toBe("saved");
    expect(save).not.toHaveBeenCalled();
  });

  // The loser of two requests sent at once: nothing was saved when it looked,
  // and the winner's entry is what then refused it, whichever check said no.
  it.each(["duplicate key value", "this exceeds what is left to pay"])(
    "a save refused because the first one got there meanwhile (%s) is answered with the first",
    async (message) => {
      const save = () => Promise.reject(new Error(message));
      await expect(saveOnce(KEY, lookup(undefined, "winner"), save)).resolves.toBe("winner");
    },
  );

  it("a save refused for its own reason keeps that reason", async () => {
    const refused = new Error("month closed");
    await expect(
      saveOnce(KEY, lookup(undefined, undefined), () => Promise.reject(refused)),
    ).rejects.toBe(refused);
  });

  // Two kinds of entry kept in one table: the lookup is for this kind only.
  it("a key the table already has, on an entry this is not, is refused as reused", async () => {
    const taken = Object.assign(new Error("duplicate key value"), {
      code: "23505",
      constraint: "offset_record_request_key_key",
    });
    await expect(
      saveOnce(KEY, lookup(undefined, undefined), () => Promise.reject(taken)),
    ).rejects.toThrow(RequestKeyReusedError);
  });
});

describe("assertSameEntry (GAP-279)", () => {
  const saved: { amountMinor: bigint; note: string | null; voidedAt: string | null } = {
    amountMinor: 50_000n,
    note: null,
    voidedAt: null,
  };

  it("accepts the same details, a missing one matching an empty one", () => {
    expect(() => {
      assertSameEntry(saved, { amountMinor: 50_000n, note: undefined });
    }).not.toThrow();
  });

  it.each([{ amountMinor: 50_001n }, { note: "Tyres" }])("refuses %o", (asked) => {
    expect(() => {
      assertSameEntry(saved, asked);
    }).toThrow(RequestKeyReusedError);
  });

  it("matches an id whatever its case, and nothing else that way", () => {
    const withId = { ...saved, driverId: KEY.replace("0001", "00ab") };
    expect(() => {
      assertSameEntry(withId, { driverId: withId.driverId.toUpperCase() });
    }).not.toThrow();
    expect(() => {
      assertSameEntry({ ...saved, note: "Tyres" }, { note: "TYRES" });
    }).toThrow(RequestKeyReusedError);
  });

  it("refuses a detail the saved entry has and the repeat left out", () => {
    expect(() => {
      assertSameEntry({ ...saved, note: "Tyres" }, { amountMinor: 50_000n, note: undefined });
    }).toThrow(RequestKeyReusedError);
  });

  it("refuses an entry cancelled since, even with the same details", () => {
    expect(() => {
      assertSameEntry({ ...saved, voidedAt: "2026-07-20" }, { amountMinor: 50_000n });
    }).toThrow(/changed or cancelled/);
  });
});
