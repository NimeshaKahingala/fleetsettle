import type { BusinessDate, Minor } from "@fleetsettle/shared";
import type { Tx } from "../db/client.js";
import { ValidationError } from "../errors/app-error.js";
import type { BillingPeriodRow } from "../queries/billing-period.js";
import {
  findBillingPeriodRentObligation,
  findObligationForBusiness,
} from "../queries/obligation.js";
import { applyAdjustmentTx } from "./adjustment.js";

export interface RentNotOwed {
  businessId: string;
  /** The billing periods the customer never had, earliest first: the order every other save locks dues in. */
  periods: BillingPeriodRow[];
  /** Kept on each entry, and shown to whoever asks why the due is nothing. */
  reason: string;
  today: BusinessDate;
  userId: string;
  /** What to say when money already recorded, or a write-off, stands in the way. */
  whenPaid: (paidMinor: Minor) => string;
  whenWrittenOff: string;
}

export interface RentTakenOff {
  periodCount: number;
  amountMinor: Minor;
}

/**
 * F-2.6: rent raised for months the customer never had, for a rental cancelled
 * before it started (GAP-278) and for the months after a closing date (GAP-310).
 *
 * The rent due stays, reduced to what was already waived on it, by an entry in
 * the open month that says why. Not voided: the month a due was entered in may
 * be closed by now, and a void there is refused for good (0008). An
 * `agreed_discount` and not a waiver: a waiver is a goodwill figure (UC-77), and
 * nobody was let off money that never fell due.
 *
 * Refused whole when money is recorded against any of it, because the money
 * would have to go somewhere and the person has to say where.
 */
export async function takeRentDueToNothing(tx: Tx, input: RentNotOwed): Promise<RentTakenOff> {
  const dues = [];
  for (const period of input.periods) {
    const rent = await findBillingPeriodRentObligation(tx, period.id);
    if (rent === undefined) continue;
    const due = await findObligationForBusiness(tx, input.businessId, rent.id, true);
    if (due !== undefined) dues.push(due);
  }

  const paidMinor = dues.reduce((sum, due) => sum + due.settledMinor, 0n);
  if (paidMinor > 0n) throw new ValidationError(input.whenPaid(paidMinor as Minor));
  if (dues.some((due) => due.writtenOffMinor > 0n)) {
    throw new ValidationError(input.whenWrittenOff);
  }

  let periodCount = 0;
  let takenOff = 0n;
  for (const due of dues) {
    const owed = due.amountMinor - due.waivedMinor;
    if (owed === 0n) continue;
    await applyAdjustmentTx(tx, {
      businessId: input.businessId,
      obligationId: due.id,
      adjustmentType: "agreed_discount",
      amountMinor: owed as Minor,
      sign: -1,
      reason: input.reason,
      occurredOn: input.today,
      userId: input.userId,
    });
    periodCount += 1;
    takenOff += owed;
  }
  return { periodCount, amountMinor: takenOff as Minor };
}
