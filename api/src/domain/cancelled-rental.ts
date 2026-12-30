import { isAfterRentalEnded, neverRan } from "@fleetsettle/shared";
import type { Tx } from "../db/client.js";
import { ValidationError } from "../errors/app-error.js";
import type { LeaseRow } from "../queries/lease.js";
import { findRentalBehindRent, type ObligationForAdjustment } from "../queries/obligation.js";
import { stillOwed } from "./obligation-status.js";

/**
 * F-2.6, GAP-278: a rental cancelled before it started stays as it was left.
 * Its days belong to the next rental and its due was taken to nothing, so
 * anything that would bring either back is refused, in one set of words.
 */
const CANCELLED =
  "This rental was cancelled before it started, so nothing on it can be changed or added";

export function assertRentalNotCancelled(
  rental: Pick<LeaseRow, "status" | "startDate" | "endDate">,
): void {
  if (neverRan(rental)) throw new ValidationError(CANCELLED);
}

/**
 * The rent of a cancelled rental, and rent a close took off for a month after
 * the last day (GAP-310), stay as they were left. Ask once the due is locked: a
 * cancellation or a close holds that lock until it is saved.
 *
 * Such a month with something still owed on it is let through. A rental closed
 * before GAP-310 can have one, and an entry is the only way to take it off.
 */
export async function assertRentCanStillChange(
  tx: Tx,
  businessId: string,
  due: ObligationForAdjustment,
): Promise<void> {
  const rental = await findRentalBehindRent(tx, businessId, due.id);
  if (rental === undefined) return;
  assertRentalNotCancelled(rental);
  if (isAfterRentalEnded(rental, rental.periodStart) && stillOwed(due) === 0n) {
    throw new ValidationError(
      `The rental ended on ${rental.endDate ?? ""}, before this month of it began, ` +
        "so nothing on it can be changed or added",
    );
  }
}
