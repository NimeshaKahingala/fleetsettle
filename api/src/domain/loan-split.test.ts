import { divideHalfUp } from "@fleetsettle/shared";
import { describe, expect, it } from "vitest";
import { principalRepaidBy, splitLoanPayment, type LoanTerms } from "./loan-split.js";

/** Pays `loan` to term with `amounts` (the last trimmed to what is left), returning each payment's split. */
function payToTerm(loan: LoanTerms, amounts: readonly bigint[]) {
  const parts: { amount: bigint; principal: bigint; finance: bigint }[] = [];
  let paid = 0n;
  for (const raw of amounts) {
    const left = loan.totalRepayableMinor - paid;
    if (left === 0n) break;
    const amount = raw > left ? left : raw;
    const { principal, finance } = splitLoanPayment(loan, paid, amount);
    parts.push({ amount, principal, finance });
    paid += amount;
  }
  return { parts, paid };
}

function sums(parts: readonly { principal: bigint; finance: bigint }[]) {
  return parts.reduce(
    (acc, p) => ({ principal: acc.principal + p.principal, finance: acc.finance + p.finance }),
    { principal: 0n, finance: 0n },
  );
}

/** A seeded generator, so a failure names a loan that can be replayed. `r(n)` is a bigint in `[0, n)`. */
function rng(seed: number) {
  let s = seed >>> 0;
  return (n: bigint): bigint => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return BigInt(s) % n;
  };
}

describe("INV-45 — a loan's payment split (GAP-238 review 3/A)", () => {
  it("the reviewer's two equal-instalment schedules land exactly on the loan's own two totals", () => {
    for (const [loan, instalment, count] of [
      [{ principalMinor: 350_000_000n, totalRepayableMinor: 462_000_000n }, 7_700_000n, 60],
      [{ principalMinor: 100_000_000n, totalRepayableMinor: 150_000_000n }, 3_125_000n, 48],
    ] as const) {
      const { parts, paid } = payToTerm(loan, Array<bigint>(count).fill(instalment));
      expect(paid).toBe(loan.totalRepayableMinor);
      expect(sums(parts)).toEqual({
        principal: loan.principalMinor,
        finance: loan.totalRepayableMinor - loan.principalMinor,
      });
    }
  });

  it("a payment's split matches the loan's ratio when it divides exactly — 30,000 on 2:1 is 20,000 + 10,000", () => {
    expect(
      splitLoanPayment(
        { principalMinor: 1_000_000n, totalRepayableMinor: 1_500_000n },
        0n,
        30_000n,
      ),
    ).toEqual({ principal: 20_000n, finance: 10_000n });
  });

  it("a tiny final payment after thousands of tiny ones never goes negative — the case that sinks 'the last instalment absorbs it'", () => {
    const loan = { principalMinor: 1_000_000n, totalRepayableMinor: 1_500_000n };
    const { parts } = payToTerm(loan, Array<bigint>(7_500).fill(200n));
    expect(parts.every((p) => p.principal >= 0n && p.finance >= 0n)).toBe(true);
    expect(sums(parts)).toEqual({ principal: 1_000_000n, finance: 500_000n });
  });

  it("property: over random loans and random payment runs, every part is non-negative, adds back, and the lifetime sums are exact", () => {
    const r = rng(238);
    for (let i = 0; i < 5_000; i++) {
      const principalMinor = 1n + r(1_000_000_000n);
      const loan = { principalMinor, totalRepayableMinor: principalMinor + r(1_000_000_000n) };
      const amounts: bigint[] = [];
      for (let k = 0; k < 400; k++) {
        // Mostly instalment-sized, sometimes a few cents — the edge the rounding lives on.
        amounts.push(r(5n) === 0n ? 1n + r(7n) : 1n + r(loan.totalRepayableMinor / 12n + 1n));
      }
      amounts.push(loan.totalRepayableMinor); // whatever is left, as one last payment
      const { parts, paid } = payToTerm(loan, amounts);
      const label = JSON.stringify({
        i,
        p: String(loan.principalMinor),
        t: String(loan.totalRepayableMinor),
      });
      expect(paid, label).toBe(loan.totalRepayableMinor);
      for (const p of parts) {
        expect(p.principal >= 0n && p.finance >= 0n, label).toBe(true);
        expect(p.principal + p.finance, label).toBe(p.amount);
      }
      expect(sums(parts), label).toEqual({
        principal: loan.principalMinor,
        finance: loan.totalRepayableMinor - loan.principalMinor,
      });
    }
  });

  it("principal repaid is W-54's split() of the running total, which for two shares is principal rounded half up", () => {
    // Every loan with total repayable up to 40 and every amount paid on it —
    // exhaustive where the half-cent ties live — plus seeded large ones.
    for (let t = 1n; t <= 40n; t++) {
      for (let p = 1n; p <= t; p++) {
        for (let c = 0n; c <= t; c++) {
          const loan = { principalMinor: p, totalRepayableMinor: t };
          expect(
            principalRepaidBy(loan, c),
            JSON.stringify([String(p), String(t), String(c)]),
          ).toBe(divideHalfUp(p * c, t));
        }
      }
    }
    const r = rng(54);
    for (let i = 0; i < 20_000; i++) {
      const p = 1n + r(1_000_000_000n);
      const t = p + r(1_000_000_000n);
      const c = r(t + 1n);
      expect(principalRepaidBy({ principalMinor: p, totalRepayableMinor: t }, c)).toBe(
        divideHalfUp(p * c, t),
      );
    }
  });

  it("principal repaid is never past the amount borrowed, and is all of it once total repayable is paid", () => {
    const loan = { principalMinor: 333_333n, totalRepayableMinor: 1_000_001n };
    expect(principalRepaidBy(loan, 0n)).toBe(0n);
    expect(principalRepaidBy(loan, loan.totalRepayableMinor)).toBe(loan.principalMinor);
  });
});
