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
