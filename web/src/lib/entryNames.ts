/**
 * GAP-347: what a kind of entry is called when it is named away from its own
 * sheet, by the `entry` its save is filed under (`useEntryMutation`). A test
 * fails when a kind has no name here.
 */
export const ENTRY_NAMES: Record<string, string> = {
  "adjust-due": "Change to a due",
  advance: "Advance",
  "archive-customer": "Customer archived",
  "archive-driver": "Driver archived",
  banking: "Banking",
  "book-trip": "Trip booking",
  "cancel-rental": "Rental cancelled",
  "cancel-trip": "Trip cancelled",
  "capital-contribution": "Partner contribution",
  "change-arrangement": "Change of arrangement",
  "change-daily-lease-amount": "Change of daily lease amount",
  "change-daily-lease-driver": "Change of driver",
  "close-lease": "Rental closed",
  "close-trip": "Trip closed",
  "collect-payment": "Payment collected",
  "confirm-day": "Day confirmed",
  "confirm-days": "Days confirmed",
  "correct-payment": "Payment correction",
  "customer-contribution": "Customer contribution",
  deposit: "Deposit",
  "deposit-movement": "Deposit movement",
  "edit-customer": "Customer details",
  "edit-driver": "Driver details",
  "edit-vehicle": "Vehicle details",
  "end-daily-lease": "Daily lease ended",
  expense: "Expense",
  fuel: "Fuel fill",
  "insurance-claim": "Insurance claim",
  "late-charge": "Late charge",
  "loan-payment": "Loan payment",
  "management-agreement": "Management agreement",
  "mark-unavailable": "Unavailable days",
  "mileage-package": "Mileage package",
  "off-road": "Off-road days",
  offset: "Offset",
  "opening-balance": "Opening balances",
  "ownership-shares": "Ownership shares",
  "partner-payout": "Partner payout",
  "pay-driver": "Driver payment",
  "quick-payment": "Quick payment",
  "read-odometer": "Odometer reading",
  "recovery-received": "Incident money received",
  "release-deposit": "Deposit released",
  "remove-receipt": "Receipt removed",
  "renew-lease": "Rental renewed",
  "renew-paperwork": "Paperwork renewed",
  "report-incident": "Incident",
  "service-interval": "Service interval",
  "settle-advance": "Advance settled",
  "settle-insurance-claim": "Insurance claim settled",
  "settle-vehicle-loan": "Vehicle loan settled",
  "skip-daily-lease-day": "Daily lease day skipped",
  "start-daily-lease": "New daily lease",
  "start-lease": "New rental",
  "undo-skipped-day": "Skipped day undone",
  "vehicle-loan": "Vehicle loan",
  "void-adjustment": "Adjustment voided",
  "void-advance": "Advance voided",
  "void-advance-settlement": "Advance settlement voided",
  "void-banking": "Banking voided",
  "void-capital-contribution": "Partner contribution voided",
  "void-charge": "Charge voided",
  "void-deposit-movement": "Deposit movement voided",
  "void-expense": "Expense voided",
  "void-incident-recovery": "Customer contribution voided",
  "void-loan-payment": "Loan payment voided",
  "void-offset": "Offset voided",
  "void-partner-payout": "Partner payout voided",
  "void-unavailability": "Unavailable days voided",
  "void-write-off": "Write-off voided",
  "void-write-off-recovery": "Recovery voided",
  "write-off-balance": "Balance written off",
  "write-off-due": "Due written off",
  "write-off-recovery": "Recovery",
};

const OTHER = "Other change";

/** One line for each kind, in the order they were saved: "Fuel fill (2)", "Expense". */
export function entryLines(kinds: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const kind of kinds) {
    const name = (Object.hasOwn(ENTRY_NAMES, kind) ? ENTRY_NAMES[kind] : undefined) ?? OTHER;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => (count === 1 ? name : `${name} (${count.toString()})`));
}

/** "1 entry is", "2 entries are". */
export const entriesAre = (count: number, one: string, more: string): string =>
  count === 1 ? `1 entry ${one}` : `${count.toString()} entries ${more}`;
