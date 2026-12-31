import { isAfterRentalEnded, neverRan } from "@fleetsettle/shared";
import type { Tx } from "../db/client.js";
import { ValidationError } from "../errors/app-error.js";
import type { LeaseRow } from "../queries/lease.js";
import { findRentalBehindRent } from "../queries/obligation.js";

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
 * On such a month an entry that lowers what is owed is let through, because a
 * rental closed before GAP-310 can have rent standing on it. There is nothing to
 * lower on one a close took off. Undoing an entry never is, whatever is owed.
 */
export async function assertRentCanStillChange(
  tx: Tx,
  businessId: string,
  obligationId: string,
  change: "lowers what is owed" | "anything else",
): Promise<void> {
  const rental = await findRentalBehindRent(tx, businessId, obligationId);
  if (rental === undefined) return;
  assertRentalNotCancelled(rental);
  if (change === "anything else" && isAfterRentalEnded(rental, rental.periodStart)) {
    throw new ValidationError(
      `${endedBefore(rental.endDate ?? "")}, so nothing on it can be changed or added`,
    );
  }
}

/** The reason kept on rent taken off a month that began after the rental's last day, or nothing for any other due. */
export async function whyMonthWasNeverHad(
  tx: Tx,
  businessId: string,
  obligationId: string,
): Promise<string | undefined> {
  const rental = await findRentalBehindRent(tx, businessId, obligationId);
  return rental !== undefined &&
    rental.endDate !== null &&
    isAfterRentalEnded(rental, rental.periodStart)
    ? endedBefore(rental.endDate)
    : undefined;
}

/** Said the same way wherever rent is taken off such a month (GAP-310). */
export const endedBefore = (endDate: string): string =>
  `The rental ended on ${endDate}, before this month of it began`;
