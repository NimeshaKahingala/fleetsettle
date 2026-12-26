import type { LateFactLine } from "@fleetsettle/shared/schemas";

/** Late lines as the Worker sends them (GAP-250): labels in its own words, a waiver directly under its charge, sharing its id, as a minus. */
const line = (
  id: string,
  label: string,
  amountMinor: string,
  sign: LateFactLine["sign"] = "earned",
  kind: LateFactLine["line"] = "entry",
): LateFactLine => ({
  id,
  line: kind,
  label,
  amountMinor,
  sign,
  belongsToPeriodStart: "2026-11-01",
});

/** One of every source that can be late, with cents and seven-figure amounts. Earned 132,906,750; spent 265,813,550. */
export const LATE_OF_EVERY_KIND: LateFactLine[] = [
  line("l1", "Rent", "150000000"),
  line("l1", "Waiver · Rent", "-100000000", "earned", "waiver"),
  line("l2", "Daily lease amount", "750000"),
  line("l3", "Mileage excess", "132906750"),
  line("l3", "Waiver · Mileage excess", "-132906750", "earned", "waiver"),
  line("l4", "Customer contribution", "2156750"),
  line("l5", "Trip income", "80000000"),
  line("l6", "Repairs", "130000050", "cost"),
  line("l7", "Driver fee", "900000", "cost"),
  line("l8", "Management fee", "2006750", "cost"),
  line("l9", "Write-off", "132906750", "cost"),
];

/** A charge waived in full: Rs 0 earned, and still two lines to show. */
export const LATE_WAIVED_IN_FULL: LateFactLine[] = [
  line("w1", "Mileage excess", "40000"),
  line("w1", "Waiver · Mileage excess", "-40000", "earned", "waiver"),
];
