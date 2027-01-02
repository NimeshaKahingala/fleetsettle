import type { BusinessDate, Minor } from "@fleetsettle/shared";
import type { Tx } from "../db/client.js";
import type { BillingPeriodRow } from "../queries/billing-period.js";
import {
  findBillingPeriodRentObligation,
  type ObligationForAdjustment,
} from "../queries/obligation.js";
import { applyAdjustmentTx } from "./adjustment.js";
import { stillOwed } from "./obligation-status.js";

/** The rent dues raised for these billing periods. */
export async function rentDueIdsOf(tx: Tx, periods: BillingPeriodRow[]): Promise<string[]> {
  const ids: string[] = [];
  for (const period of periods) {
    const rent = await findBillingPeriodRentObligation(tx, period.id);
    if (rent !== undefined) ids.push(rent.id);
  }
  return ids;
}

export interface RentNotOwed {
  businessId: string;
  /** Locked by the caller, who has already decided what happens to money recorded against them. */
  dues: ObligationForAdjustment[];
  /** Kept on each entry, and shown to whoever asks why nothing is owed. */
  reason: string;
  today: BusinessDate;
  userId: string;
}

export interface RentTakenOff {
  periodCount: number;
  amountMinor: Minor;
}

/**
 * F-2.6: rent raised for months the customer never had, for a rental cancelled
 * before it started (GAP-278) and for the months after a closing date (GAP-310).
 *
 * The rent due stays, less everything still owed on it, by an entry in the open
 * month that says why. Not voided: the month a due was entered in may be closed
 * by now, and a void there is refused for good (0008). An `agreed_discount` and
 * not a waiver: a waiver is a goodwill figure (UC-77), and nobody was let off
 * money that never fell due.
 *
 * What to do about money or a loss already recorded on one of them is the
 * caller's: a cancellation refuses, a close gives the money back first
 * (`rent-paid-ahead.ts`).
 */
export async function takeRentDueToNothing(tx: Tx, input: RentNotOwed): Promise<RentTakenOff> {
  let periodCount = 0;
  let takenOff = 0n;
  for (const due of input.dues) {
    const owed = stillOwed(due);
    if (owed === 0n) continue;
    await applyAdjustmentTx(tx, {
      businessId: input.businessId,
      obligationId: due.id,
      adjustmentType: "agreed_discount",
      amountMinor: owed,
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
