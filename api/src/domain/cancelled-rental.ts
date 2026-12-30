import { neverRan } from "@fleetsettle/shared";
import type { Tx } from "../db/client.js";
import { ValidationError } from "../errors/app-error.js";
import type { LeaseRow } from "../queries/lease.js";
import { isRentOfCancelledRental } from "../queries/obligation.js";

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

/** Ask once the due is locked: a cancellation holds that lock until it is saved. */
export async function assertNotRentOfCancelledRental(
  tx: Tx,
  businessId: string,
  obligationId: string,
): Promise<void> {
  if (await isRentOfCancelledRental(tx, businessId, obligationId)) {
    throw new ValidationError(CANCELLED);
  }
}
