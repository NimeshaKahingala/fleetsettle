import { describe, expect, it } from "vitest";
import { WireFormatError } from "./wire-format-error.js";
import { parseDueAmounts, splitAcrossDues, stillOwed, stillOwedOnWire } from "./still-owed.js";

const due = (id: string, amountMinor: bigint, part: Partial<Record<string, bigint>> = {}) => ({
  id,
  amountMinor,
  settledMinor: 0n,
  waivedMinor: 0n,
  writtenOffMinor: 0n,
  ...part,
});

const taken = (amount: bigint, dues: ReturnType<typeof due>[]) => {
  const { shares, leftMinor } = splitAcrossDues(amount, dues);
  return { shares: shares.map((s) => [s.due.id, s.takeMinor, s.status]), leftMinor };
};

describe("stillOwed", () => {
  it("takes off settled, waived and written off, each once", () => {
    const amounts = { settledMinor: 100n, waivedMinor: 20n, writtenOffMinor: 3n };
    expect(stillOwed(due("a", 1000n, amounts))).toBe(877n);
  });

  it("reads the wire's strings, and refuses a due with a figure missing", () => {
    const wire = {
      amountMinor: "7000000",
      settledMinor: "0",
      waivedMinor: "0",
      writtenOffMinor: "4000000",
    };
    expect(stillOwedOnWire(wire)).toBe(3_000_000n);
    const { writtenOffMinor: _gone, ...without } = wire;
    expect(() => parseDueAmounts(without as never)).toThrow(WireFormatError);
  });
});

describe("splitAcrossDues", () => {
  it.each([
    ["written off", { writtenOffMinor: 40_000n }],
    ["waived", { waivedMinor: 40_000n }],
    ["paid", { settledMinor: 40_000n }],
  ])("covers a due only up to what is left after a part was %s", (_name, part) => {
    expect(taken(50_000n, [due("a", 70_000n, part), due("b", 70_000n)])).toEqual({
      shares: [
        ["a", 30_000n, expect.not.stringMatching("part_paid") as string],
        ["b", 20_000n, "part_paid"],
      ],
      leftMinor: 0n,
    });
  });

  it("keeps the order it is given, passes over a due with nothing left, and returns the rest", () => {
    const dues = [due("b", 100n), due("gone", 50n, { waivedMinor: 50n }), due("a", 100n)];
    expect(taken(250n, dues)).toEqual({
      shares: [
        ["b", 100n, "paid"],
        ["a", 100n, "paid"],
      ],
      leftMinor: 50n,
    });
  });

  it("the shares and what is left always add back to the amount", () => {
    const dues = [due("a", 333n, { settledMinor: 1n }), due("b", 101n, { writtenOffMinor: 7n })];
    for (let amount = 0n; amount <= 500n; amount += 1n) {
      const { shares, leftMinor } = splitAcrossDues(amount, dues);
      expect(shares.reduce((sum, s) => sum + s.takeMinor, 0n) + leftMinor).toBe(amount);
    }
  });
});
