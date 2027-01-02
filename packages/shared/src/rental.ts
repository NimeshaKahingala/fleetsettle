/**
 * GAP-278: a rental cancelled before it started is closed with its last day
 * before its first, which nothing else produces. It had no days, so it is not
 * shown or counted as a rental the vehicle was out on.
 */
export function neverRan(rental: {
  status: string;
  startDate: string;
  endDate: string | null;
}): boolean {
  return rental.status === "closed" && rental.endDate !== null && rental.endDate < rental.startDate;
}

/**
 * GAP-310: a day of a rental's billing that comes after the rental's own last
 * day, once it is being closed or is closed. The customer never had it. While a
 * rental runs its last day is only the one agreed, so nothing is after it yet.
 */
export function isAfterRentalEnded(
  rental: { status: string; endDate: string | null },
  date: string,
): boolean {
  return (
    (rental.status === "closing" || rental.status === "closed") &&
    rental.endDate !== null &&
    date > rental.endDate
  );
}
