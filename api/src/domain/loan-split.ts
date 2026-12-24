import { split, type Minor } from "@fleetsettle/shared";

/** The two of a loan's four numbers the split depends on (W-68, set once at creation). */
export interface LoanTerms {
  principalMinor: bigint;
  totalRepayableMinor: bigint;
}

/**
 * INV-45: how much of the amount borrowed `paidSoFar` (the sum of every live
 * ordinary payment) has repaid — W-54's own largest-remainder `split()` of
 * the running total across the loan's two weights, principal and finance.
 * With two shares the larger fractional part takes the cent and a tie goes
 * to the earlier (principal), which is the same as rounding principal half
 * up; the unit test asserts that equivalence over a range.
 *
 * GAP-238 review 3/A: splitting each payment on its own, independently, let
 * the rounding run the same way every time on equal instalments —
 * 60 × Rs 77,000 on 3,500,000 / 4,620,000 left 20 cents of principal
 * "outstanding" on a loan paid to the last cent. Splitting the running total
 * and taking each payment's parts as the increments means principal repaid
 * is never more than half a cent from its exact share, and lands exactly on
 * the amount borrowed once total repayable is paid.
 */
export function principalRepaidBy(loan: LoanTerms, paidSoFar: bigint): Minor {
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- split() with two weights always returns two parts
  return split(paidSoFar as Minor, [
    loan.principalMinor,
    loan.totalRepayableMinor - loan.principalMinor,
  ])[0]!;
}

/**
 * F-12.2/INV-45: one ordinary payment's principal and interest parts — the
 * increments of `split()` of the running total, before and after this
 * payment. The interest part is the rest of the payment. So:
 *
 * - the two parts add back to the payment, by construction;
 * - across a loan paid to term, the principal parts sum to exactly the amount
 *   borrowed and the interest parts to exactly total repayable − amount
 *   borrowed — the final instalment absorbs whatever rounding is left, which
 *   is never more than a cent. FL INV-45 names the two exceptions: voiding an
 *   earlier payment (at most a cent each, since posted parts are never
 *   rewritten) and payments recorded before this rule;
 * - neither part is ever negative. The principal of the split is the exact
 *   share rounded half up, which is monotone, and `round(x + n) = round(x) + n`
 *   for a whole `n`; the principal share of a payment `a` is `a × P/T ≤ a`,
 *   so the principal part lies in `[0, a]`.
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
