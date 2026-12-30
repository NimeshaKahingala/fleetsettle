import { addDays, neverRan, type BusinessDate } from "@fleetsettle/shared";
import type { Tx, Writer } from "../db/client.js";
import { NotFoundError, ValidationError } from "../errors/app-error.js";
import { findBillingPeriodsForLease } from "../queries/billing-period.js";
import {
  findDepositForBusiness,
  findDepositForLease,
  sumDepositMovements,
  updateDepositStatus,
} from "../queries/driver-money.js";
import {
  deleteLeaseAllocationAfter,
  findLeaseForBusiness,
  updateLeaseStatus,
  type LeaseRow,
} from "../queries/lease.js";
import { lockObligations } from "../queries/obligation.js";
import { rentDueIdsOf, takeRentDueToNothing } from "./rent-not-owed.js";

export interface CancelLeaseInput {
  businessId: string;
  leaseId: string;
  today: BusinessDate;
  userId: string;
}

const REASON = "The rental was cancelled before it started";

const PAID =
  "Money has been recorded against this rental, so it was not cancelled. Correct the " +
  "payment it came from by that amount, then cancel. If the customer really paid it, " +
  "record it again afterwards and it will go towards what they owe next";

const WRITTEN_OFF =
  "Part of this rental's amount has been written off, so it was not cancelled. " +
  "Undo the write-off first";

const NOT_ACTIVE = {
  draft: "This rental was never started, so there is nothing to cancel",
  closing: "This rental is already being closed, so it cannot be cancelled",
  closed: "This rental is already closed, so it cannot be cancelled",
} as const;

/**
 * F-2.6, GAP-278: the way out for a rental whose first day is still ahead.
 * Closing cannot take one: a closing date is never in the future, and no month
 * of the rental covers today.
 *
 * It ends the day before it was to start, so it has no days for anybody who
 * reads its dates, `lease_claimed_days` (0047) included, and `neverRan` can
 * tell it from a rental that ran and was closed. No column says so twice.
 *
 * One transaction. Pressed twice, the second finds it cancelled and changes
 * nothing. The row lock makes a second one wait for the first; no test here can
 * fail without it, because one connection never runs the two at once.
 */
export async function cancelLeaseBeforeItStarts(
  writer: Writer,
  input: CancelLeaseInput,
): Promise<LeaseRow> {
  return writer.transaction(async (tx) => {
    const l = await findLeaseForBusiness(tx, input.businessId, input.leaseId, true);
    if (!l) throw new NotFoundError("No such lease in this business");
    if (neverRan(l)) return l;
    if (l.status !== "active") throw new ValidationError(NOT_ACTIVE[l.status]);
    if (l.startDate <= input.today) {
      throw new ValidationError("This rental has already started. Close it instead");
    }

    const ids = await rentDueIdsOf(tx, await findBillingPeriodsForLease(tx, l.id));
    const dues = await lockObligations(tx, input.businessId, ids);
    if (dues.some((due) => due.settledMinor > 0n)) throw new ValidationError(PAID);
    if (dues.some((due) => due.writtenOffMinor > 0n)) throw new ValidationError(WRITTEN_OFF);
    await takeRentDueToNothing(tx, {
      businessId: input.businessId,
      dues,
      reason: REASON,
      today: input.today,
      userId: input.userId,
    });

    const endDate = addDays(l.startDate as BusinessDate, -1);
    await updateLeaseStatus(tx, l.id, "closed", endDate);
    await deleteLeaseAllocationAfter(tx, l.id, endDate, input.userId);
    await putDepositUpForRelease(tx, input);
    return { ...l, status: "closed", endDate };
  });
}

/** Still money held (INV-4). On hold with today as its release date, so Home lists it as due and the screens that give a deposit back can (F-2.7). */
async function putDepositUpForRelease(tx: Tx, input: CancelLeaseInput): Promise<void> {
  const found = await findDepositForLease(tx, input.businessId, input.leaseId);
  if (found === undefined) return;
  const deposit = await findDepositForBusiness(tx, input.businessId, found.id, true);
  if (deposit?.status !== "held") return;
  if ((await sumDepositMovements(tx, deposit.id)) <= 0n) return;
  await updateDepositStatus(tx, deposit.id, "hold_window", input.today);
}
