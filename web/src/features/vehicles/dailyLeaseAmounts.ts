import type { VehicleDailyLeaseHistoryRow } from "@fleetsettle/shared/schemas";

type AgreedAmount = VehicleDailyLeaseHistoryRow["amounts"][number];

/**
 * GAP-315: every amount agreed for a daily lease. A release puts the web out
 * before the Worker, so for a while the answer has no `amounts`. Then it is the
 * one amount given, for all of the daily lease's days.
 */
export function agreedAmounts(row: VehicleDailyLeaseHistoryRow): AgreedAmount[] {
  const { amounts }: { amounts?: AgreedAmount[] } = row;
  return amounts ?? [row];
}

/** The amount agreed for one date (`YYYY-MM-DD`), or undefined when none is. */
export function agreedAmountOn(
  row: VehicleDailyLeaseHistoryRow,
  date: string,
): AgreedAmount | undefined {
  return agreedAmounts(row).find(
    (agreed) =>
      agreed.effectiveFrom <= date && (agreed.effectiveTo === null || agreed.effectiveTo >= date),
  );
}
