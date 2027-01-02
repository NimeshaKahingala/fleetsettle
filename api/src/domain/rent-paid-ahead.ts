import { format, type Minor } from "@fleetsettle/shared";
import type { Tx } from "../db/client.js";
import { isPeriodClosedViolation } from "../db/pg-error.js";
import { PeriodClosedError, ValidationError } from "../errors/app-error.js";
import { findDepositUsesOnObligations, lockDeposits } from "../queries/driver-money.js";
import {
  findOutstandingObligationsForParty,
  lockObligations,
  updateObligationSettled,
  type ObligationForAdjustment,
} from "../queries/obligation.js";
import {
  findPaymentAllocationsForObligation,
  lockPaymentsOnObligations,
  sumCreditOnPayments,
  type PaymentAllocationWithPaymentRow,
} from "../queries/payment.js";
import { findRecoveryPayments } from "../queries/write-off.js";
import { unwindAllocations } from "./adjustment.js";
import { lockCredit } from "./credit-forward.js";
import { voidDepositMovementTx } from "./deposit.js";
import { computeObligationStatus } from "./obligation-status.js";

/**
 * F-2.6, GAP-310: money already recorded against rent a close takes off. It is
 * the customer's, so it stays on the payment it came in as and is their credit
 * (DM §10.2). No payment is changed, so nobody's cash is.
 */

interface Release {
  businessId: string;
  due: ObligationForAdjustment;
  /** Kept on whatever settled the due and no longer does. */
  reason: string;
  userId: string;
}

/**
 * These dues, locked after what they were settled from: payment, deposit, due,
 * the order `correctPayment` and every deposit write take. The payments are
 * looked for again once the dues are locked, for one that arrived in between.
 *
 * The rest of what the customer owes is locked with them, since credit may pay
 * it (`applyCreditToUnpaid`), so that all of it is taken once, oldest first.
 */
export async function lockDuesAndTheirMoney(
  tx: Tx,
  businessId: string,
  customerId: string,
  dueIds: string[],
): Promise<ObligationForAdjustment[]> {
  await lockCredit(tx, businessId, "customer", customerId, "owed_to_us");
  await lockPaymentsOnObligations(tx, businessId, dueIds);
  const uses = await findDepositUsesOnObligations(tx, businessId, dueIds);
  await lockDeposits(tx, businessId, [...new Set(uses.map((use) => use.depositId))]);
  const unpaid = await findOutstandingObligationsForParty(
    tx,
    businessId,
    "customer",
    customerId,
    "owed_to_us",
  );
  const locked = await lockObligations(tx, businessId, [
    ...new Set([...dueIds, ...unpaid.map((due) => due.id)]),
  ]);
  await lockPaymentsOnObligations(tx, businessId, dueIds);
  return locked.filter((due) => dueIds.includes(due.id));
}

/**
 * Takes payments off a due, and answers how much of that is free again, and how
 * much of it the customer's credit. They differ by any money back on a written-off
 * debt, which billing used to spend on rent (INV-15): it is free, and not theirs.
 */
async function takeOff(
  tx: Tx,
  { reason, userId }: Release,
  allocations: PaymentAllocationWithPaymentRow[],
  amountMinor: bigint,
): Promise<{ unwoundMinor: bigint; freedMinor: bigint; creditMinor: bigint }> {
  const payments = [...new Set(allocations.map((a) => a.paymentId))];
  const recoveries = await findRecoveryPayments(tx, payments);
  const theirs = payments.filter((id) => !recoveries.includes(id));
  const recoveredBefore = await sumCreditOnPayments(tx, recoveries);
  const theirsBefore = await sumCreditOnPayments(tx, theirs);
  const unwoundMinor = await unwindAllocations(tx, allocations, amountMinor, reason, userId);
  const creditMinor = (await sumCreditOnPayments(tx, theirs)) - theirsBefore;
  const recoveredMinor = (await sumCreditOnPayments(tx, recoveries)) - recoveredBefore;
  return { unwoundMinor, freedMinor: creditMinor + recoveredMinor, creditMinor };
}

async function settleAt(
  tx: Tx,
  { businessId, due }: Release,
  settledMinor: bigint,
): Promise<ObligationForAdjustment> {
  const status = computeObligationStatus(
    due.amountMinor,
    settledMinor,
    due.waivedMinor,
    due.writtenOffMinor,
  );
  await updateObligationSettled(tx, businessId, due.id, { settledMinor, status });
  return { ...due, settledMinor, status };
}

export interface GivenBack {
  /** The due as it is once its money is given back. */
  due: ObligationForAdjustment;
  creditMinor: bigint;
  depositMinor: bigint;
  /** Settled by a payment since corrected as a loss, and left so. */
  lostMinor: bigint;
}

/**
 * Everything recorded against the rent of a month the customer never had.
 *
 * A payment corrected as a loss taken (W-37) settled the due with money that
 * never came. That part stays settled: it is no more the customer's credit than
 * it was the business's cash.
 */
export async function giveBackAll(tx: Tx, input: Release): Promise<GivenBack> {
  const allocations = await findPaymentAllocationsForObligation(tx, input.due.id);
  const settledByPayments = allocations.reduce((sum, a) => sum + a.amountMinor, 0n);
  const live = allocations.filter((a) => a.paymentStatus !== "reversed");
  const { freedMinor, creditMinor } = await takeOff(tx, input, live, settledByPayments);
  const due =
    freedMinor > 0n ? await settleAt(tx, input, input.due.settledMinor - freedMinor) : input.due;

  const depositMinor = await putBackInDeposit(tx, input);
  const settledMinor = due.settledMinor - depositMinor;
  return {
    due: { ...due, settledMinor },
    creditMinor,
    depositMinor,
    lostMinor: settledByPayments - freedMinor,
  };
}

/**
 * GAP-6: a deposit applied to this due goes back to being held, by voiding the
 * movement that applied it, which lowers the due itself. Refused once the month
 * it was applied in has closed (0008): no kind of movement in the open month
 * says that a deposit was put back.
 */
async function putBackInDeposit(
  tx: Tx,
  { businessId, due, reason, userId }: Release,
): Promise<bigint> {
  let putBack = 0n;
  try {
    for (const use of await findDepositUsesOnObligations(tx, businessId, [due.id])) {
      const { depositId, id: movementId } = use;
      await voidDepositMovementTx(tx, { businessId, depositId, movementId, reason, userId });
      putBack += use.amountMinor;
    }
  } catch (err) {
    if (!isPeriodClosedViolation(err)) throw err;
    throw new PeriodClosedError(
      "The rental was not closed. Some of the deposit was used for rent after this closing " +
        "date, in a month that is now closed, so it cannot be put back",
    );
  }
  return putBack;
}

/**
 * The month the closing date is in, when it is charged less than has been paid
 * for it: only what is over the new charge comes off, newest payment first.
 */
export async function giveBackOver(
  tx: Tx,
  input: Release & { chargeMinor: bigint },
): Promise<{ creditMinor: bigint }> {
  const { due, chargeMinor } = input;
  const kept = due.waivedMinor + due.writtenOffMinor;
  const over = due.settledMinor + kept - chargeMinor;
  if (over <= 0n) return { creditMinor: 0n };

  const allocations = await findPaymentAllocationsForObligation(tx, due.id);
  const { unwoundMinor, creditMinor } = await takeOff(tx, input, allocations, over);
  if (unwoundMinor < over) {
    const least = chargeMinor + over - unwoundMinor;
    throw new ValidationError(
      `Rs ${format(least as Minor)} of this month's rent has already been let off, written off ` +
        "or paid from the deposit, so the final month cannot be charged less than that",
    );
  }
  await settleAt(tx, input, due.settledMinor - unwoundMinor);
  return { creditMinor };
}
