import { divideHalfUp, type Minor } from "@fleetsettle/shared";

/** The two of a loan's four numbers the split depends on (W-68, set once at creation). */
export interface LoanTerms {
  principalMinor: bigint;
  totalRepayableMinor: bigint;
}

/**
 * INV-45: how much of the amount borrowed `paidSoFar` (the sum of every live
 * ordinary payment) has repaid — the loan's fixed ratio applied to everything
 * paid, rounded half-up once, on the running total.
 *
 * GAP-238 review 3/A: rounding each payment's own split independently (the
 * shared largest-remainder `split()`) let the rounding run the same way every
 * time on equal instalments — 60 × Rs 77,000 on 3,500,000 / 4,620,000 left
 * 20 cents of principal "outstanding" on a loan paid to the last cent.
 * Rounding the running total instead means the principal paid is never more
 * than half a cent from its exact share, and lands exactly on the amount
 * borrowed once total repayable is paid.
 */
export function principalRepaidBy(loan: LoanTerms, paidSoFar: bigint): Minor {
  return divideHalfUp(loan.principalMinor * paidSoFar, loan.totalRepayableMinor) as Minor;
}

/**
 * F-12.2/INV-45: one ordinary payment's principal and interest parts. The
 * principal part is whatever brings principal repaid up to its share of the
 * new running total; the interest part is the rest of the payment. So:
 *
 * - the two parts add back to the payment, by construction;
 * - across a loan paid to term, the principal parts sum to exactly the amount
 *   borrowed and the interest parts to exactly total repayable − amount
 *   borrowed — the final instalment absorbs whatever rounding is left, which
 *   is never more than a cent;
 * - neither part is ever negative. Half-up rounding is monotone and
 *   `round(x + n) = round(x) + n` for a whole `n`; the principal share of a
 *   payment `a` is `a × P/T ≤ a`, so the principal part lies in `[0, a]`.
 *
 * `paidBefore` is the sum of the loan's live ordinary payments before this
 * one, read inside the same locked transaction.
 */
export function splitLoanPayment(
  loan: LoanTerms,
  paidBefore: bigint,
  amountMinor: bigint,
): { principal: Minor; finance: Minor } {
  const principal =
    principalRepaidBy(loan, paidBefore + amountMinor) - principalRepaidBy(loan, paidBefore);
  return { principal: principal as Minor, finance: (amountMinor - principal) as Minor };
}
