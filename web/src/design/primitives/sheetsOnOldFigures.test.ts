import { expect, test } from "vitest";

/**
 * M-28 (GAP-321): what every sheet, and every screen that saves, does while a
 * figure it shows is old. A new one fails here until someone has decided, and
 * so does one whose rule is changed.
 *
 * `typed-only` is for one in which nothing comes from a read but names to choose
 * from: no figure shown, filled in or sent. When in doubt it is `hold`, which is
 * also what a sheet does if it says nothing.
 */
const SOURCES = import.meta.glob<string>(
  ["../../**/*.tsx", "!../../**/*.test.tsx", "!../../test/**"],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);
const files = Object.entries(SOURCES).map(
  ([path, source]) => [path.replace("../../", "").replace("../", "design/"), source] as const,
);

const SHEETS: Record<string, string> = {
  "features/admin/UsersListScreen.tsx: Business allowance": "hold",
  "features/cash/PartnerSetupScreen.tsx: Set ownership shares": "hold",
  "features/costs/ReceiptSheet.tsx: Receipts": "hold",
  "features/daily/SomethingElseSheet.tsx: Something else": "hold",
  "features/history/EntityHistorySheet.tsx: Change history": "hold",
  "features/home/HomeScreen.tsx: What needs attention": "hold",
  "features/home/ReleaseDepositSheet.tsx: Release this deposit": "hold",
  "features/incidents/RecoveryReceivedSheet.tsx: Mark received": "hold",
  "features/incidents/SettleInsuranceClaimSheet.tsx: Settle insurance claim": "hold",
  "features/leases/AdjustmentsSheet.tsx: Adjustments": "hold",
  "features/leases/CancelRentalSection.tsx: Cancel this rental": "hold",
  "features/leases/RenewLeaseSheet.tsx: Renew": "hold",
  "features/leases/WriteOffObligationSheet.tsx: Write off": "hold",
  "features/members/MembersScreen.tsx: Change role": "hold",
  "features/people/AdvanceSettlementsSheet.tsx: Settlements": "hold",
  'features/people/CustomerDetailScreen.tsx: customer.archivedAt !== null && customer.archivedAt !== undefined ? "Unarchive customer?" : "Archive customer?"':
    "hold",
  "features/people/DepositMovementSheet.tsx: Record deposit movement": "hold",
  'features/people/DriverDetailScreen.tsx: driverQuery.data.archivedAt !== null && driverQuery.data.archivedAt !== undefined ? "Unarchive driver?" : "Archive driver?"':
    "hold",
  "features/people/EditCustomerSheet.tsx: Edit customer details": "hold",
  "features/people/EditDriverSheet.tsx: Edit driver details": "hold",
  "features/people/WriteOffRecoveriesSheet.tsx: Recoveries": "hold",
  "features/period/CorrectPaymentSheet.tsx: Correct this payment": "hold",
  "features/vehicles/ChangeVehicleArrangementSheet.tsx: Change arrangement": "hold",
  "features/vehicles/EditVehicleSheet.tsx: Edit vehicle details": "hold",
  "features/vehicles/RecordLoanPaymentSheet.tsx: Record a loan payment": "hold",
  "features/vehicles/RenewVehicleDocumentSheet.tsx: Renew paperwork": "hold",
  "features/vehicles/SetServiceIntervalSheet.tsx: Service interval": "hold",
  'features/vehicles/SettleVehicleLoanSheet.tsx: fullyPaid ? "Close the loan" : "Settle and close"':
    "hold",
  'features/vehicles/VehicleOverviewScreen.tsx: vehicle.lifecycle === "archived" ? "Unarchive vehicle?" : "Archive vehicle?"':
    "hold",
  "features/vehicles/VoidLoanPaymentSheet.tsx: Void loan payment": "hold",
  'features/costs/RecordExpenseSheet.tsx: editing !== undefined ? "Edit expense" : "Record expense"':
    'editing !== undefined ? "hold" : "typed-only"',
  "components/MoneyField.tsx: label":
    'expectedMinor !== undefined ? rule === "own-rule" ? rule : "hold" : (rule ?? "typed-only")',
  "features/leases/CollectPaymentSheet.tsx: Collect payment": "own-rule",
  "features/opening-balance/OpeningBalanceScreen.tsx: Go live?": "own-rule",
  "./ActionSheet.tsx: title": "typed-only",
  "components/EntityPicker.tsx: label": "typed-only",
  "components/ReasonPicker.tsx: title": "typed-only",
  "components/SignOutRow.tsx: Sign out?": "typed-only",
  "features/admin/AdminManagementScreen.tsx: Revoke admin access?": "typed-only",
  "features/admin/RequestQueueScreen.tsx: Approve this request?": "typed-only",
  "features/admin/RequestQueueScreen.tsx: Decline this request?": "typed-only",
  "features/admin/UsersListScreen.tsx: Grant admin access?": "typed-only",
  "features/cash/CashScreen.tsx: Record banking": "typed-only",
  "features/cash/MileagePackagesScreen.tsx: Add mileage package": "typed-only",
  "features/cash/PartnerDetailScreen.tsx: Capital contribution": "typed-only",
  "features/cash/PartnerDetailScreen.tsx: Partner payout": "typed-only",
  "features/cash/PartnerDetailScreen.tsx: title": "typed-only",
  "features/cash/PartnerSetupScreen.tsx: Revoke sharing?": "typed-only",
  "features/cash/PartnerSetupScreen.tsx: Share vehicle": "typed-only",
  "features/costs/FuelFillSheet.tsx: Log a fuel fill": "typed-only",
  "features/costs/ReceiptSheet.tsx: Remove receipt": "typed-only",
  "features/costs/VoidExpenseSheet.tsx: Void expense": "typed-only",
  "features/incidents/CustomerContributionSheet.tsx: Customer contribution": "typed-only",
  "features/incidents/InsuranceClaimSheet.tsx: Submit insurance claim": "typed-only",
  "features/incidents/OffRoadSheet.tsx: Off-road days": "typed-only",
  "features/incidents/ReportIncidentSheet.tsx: Report incident": "typed-only",
  "features/incidents/VoidIncidentRecoverySheet.tsx: Void contribution": "typed-only",
  "features/leases/AdjustObligationSheet.tsx: Adjust or waive": "typed-only",
  "features/leases/AdjustmentsSheet.tsx: Void adjustment": "typed-only",
  "features/leases/PostClosureChargeSheet.tsx: Record late charge": "typed-only",
  "features/leases/ReadOdometerSheet.tsx: Read the odometer": "typed-only",
  "features/members/MembersScreen.tsx: Invite member": "typed-only",
  "features/members/MembersScreen.tsx: Revoke access?": "typed-only",
  "features/opening-balance/AddOpeningBalanceEntrySheet.tsx: Add a starting figure": "typed-only",
  "features/people/AdvanceSettlementsSheet.tsx: Void settlement": "typed-only",
  "features/people/AdvanceSheet.tsx: title": "typed-only",
  "features/people/DepositSheet.tsx: Record a deposit": "typed-only",
  "features/people/DriverDetailScreen.tsx: Driver account link": "typed-only",
  "features/people/DriverDetailScreen.tsx: Unlink account?": "typed-only",
  "features/people/OffsetSheet.tsx: Offset": "typed-only",
  "features/people/PayDriverSheet.tsx: Pay the driver": "typed-only",
  "features/people/PeopleListScreen.tsx: Add a customer": "typed-only",
  "features/people/PeopleListScreen.tsx: Add a driver": "typed-only",
  "features/people/SettleAdvanceSheet.tsx: Settle advance": "typed-only",
  "features/people/VoidAdvanceSheet.tsx: Void advance": "typed-only",
  "features/people/VoidDepositMovementSheet.tsx: Void deposit movement": "typed-only",
  "features/people/VoidObligationSheet.tsx: Void charge": "typed-only",
  "features/people/VoidOffsetSheet.tsx: Void offset": "typed-only",
  "features/people/VoidWriteOffSheet.tsx: Void write-off": "typed-only",
  "features/people/WriteOffBalanceSheet.tsx: Write off balance": "typed-only",
  "features/people/WriteOffRecoveriesSheet.tsx: Void recovery": "typed-only",
  "features/people/WriteOffRecoverySheet.tsx: Record recovery": "typed-only",
  "features/quick-add/QuickPaymentSheet.tsx: titleFor(direction)": "typed-only",
  "features/reports/VehicleMonthReportScreen.tsx: Choose a month": "typed-only",
  "features/review/ReviewVehicleDetailScreen.tsx: Choose a month": "typed-only",
  "features/setup/BusinessSwitcherSheet.tsx: Businesses": "typed-only",
  "features/trips/BookTripScreen.tsx: Add a new customer": "typed-only",
  "features/trips/BookTripScreen.tsx: Add a new driver": "typed-only",
  "features/trips/CancelTripSheet.tsx: Cancel trip": "typed-only",
  "features/trips/CloseTripSheet.tsx: Close trip": "typed-only",
  "features/vehicles/ChangeDailyLeaseDriverSheet.tsx: Add a driver": "typed-only",
  "features/vehicles/ChangeDailyLeaseDriverSheet.tsx: Change driver": "typed-only",
  "features/vehicles/ChangeDailyLeaseRateSheet.tsx: Change the daily lease amount": "typed-only",
  "features/vehicles/EndDailyLeaseSheet.tsx: End daily lease": "typed-only",
  "features/vehicles/MarkVehicleUnavailableSheet.tsx: Mark unavailable": "typed-only",
  "features/vehicles/RecordVehicleLoanSheet.tsx: Record a vehicle loan": "typed-only",
  "features/vehicles/SkipDailyLeaseDaySheet.tsx: Skip daily lease day": "typed-only",
  "features/vehicles/StartDailyLeaseScreen.tsx: Add a driver": "typed-only",
  "features/vehicles/StartLeaseScreen.tsx: Add a new customer": "typed-only",
  "features/vehicles/VehicleListScreen.tsx: Add a vehicle": "typed-only",
  "features/vehicles/VoidLeaseDayExceptionSheet.tsx: Undo skipped day": "typed-only",
  "features/vehicles/VoidVehicleUnavailabilitySheet.tsx: Void unavailable period": "typed-only",
};

/** Whatever else saves, and why it goes on if it does not hold. */
const SCREENS: Record<string, string> = {
  "features/admin/AdminManagementScreen.tsx": "saves through its sheets",
  "features/admin/RequestQueueScreen.tsx": "saves through its sheets",
  "features/admin/UsersListScreen.tsx": "saves through its sheets",
  "features/cash/CashScreen.tsx": "saves through its sheets",
  "features/cash/MileagePackagesScreen.tsx": "saves through its sheets",
  "features/cash/PartnerDetailScreen.tsx": "saves through its sheets",
  "features/cash/PartnerSetupScreen.tsx": "saves through its sheets",
  "features/daily/ConfirmDayCard.tsx": 'to do: "Paid in full" sends the expected amount (GAP-373)',
  "features/daily/ConfirmWeekGroupCard.tsx": "sends only dates",
  "features/incidents/IncidentScreen.tsx": "closing sends only which incident",
  "features/leases/CancelRentalSection.tsx": "saves through its sheets",
  "features/leases/CloseLeaseScreen.tsx":
    "to do: its deposit step fills in what is held (GAP-321, left to the work that has the file open)",
  "features/members/MembersScreen.tsx": "saves through its sheets",
  "features/opening-balance/OpeningBalanceScreen.tsx": "own rule: `latestOnly`",
  "features/people/CreateCustomerForm.tsx": "sends only what was typed",
  "features/people/CreateDriverForm.tsx": "sends only what was typed",
  "features/people/CustomerDetailScreen.tsx": "saves through its sheets",
  "features/people/DriverDetailScreen.tsx": "saves through its sheets",
  "features/period/CloseMonthScreen.tsx": "hold",
  "features/reports/ExportTransactionsScreen.tsx": "sends only the dates chosen",
  "features/settings/BusinessSettingsScreen.tsx": "hold",
  "features/setup/CreateBusinessForm.tsx": "sends only what was typed",
  "features/setup/RedeemInviteForm.tsx": "sends only what was typed",
  "features/trips/BookTripScreen.tsx": "hold",
  "features/trips/TripDetailScreen.tsx": "confirming sends only which trip",
  "features/vehicles/CreateVehicleForm.tsx": "sends only what was typed",
  "features/vehicles/StartDailyLeaseScreen.tsx": "sends only what was typed",
  "features/vehicles/StartLeaseScreen.tsx": "hold",
  "features/vehicles/VehicleOverviewScreen.tsx": "saves through its sheets",
};

interface Found {
  name: string;
  rule: string;
  /** The sheet as written, to its end. */
  text: string;
}

function sheetsIn(file: string, source: string): Found[] {
  return [...source.matchAll(/<Sheet(?=\s)/g)].map(({ index }) => {
    let depth = 0;
    let end = index;
    while (!(source[end] === ">" && depth === 0 && source[end - 1] !== "=")) {
      if (source[end] === "{") depth += 1;
      if (source[end] === "}") depth -= 1;
      end += 1;
    }
    const tag = source.slice(index, end).replace(/\s+/g, " ");
    const title = /title=(?:"([^"]*)"|\{([^}]*)\})/.exec(tag);
    const rule = /onOldFigures=(?:"([^"]*)"|\{([^}]*)\})/.exec(tag);
    return {
      name: `${file}: ${(title?.[1] ?? title?.[2] ?? "").trim()}`,
      rule: (rule?.[1] ?? rule?.[2] ?? "hold").trim(),
      text: source.slice(index, source.indexOf("</Sheet>", end)),
    };
  });
}
const sheets = files.flatMap(([file, source]) => sheetsIn(file, source));

test("every sheet is listed with what it does while a figure is old", () => {
  expect(sheets.length).toBeGreaterThan(90);
  expect(Object.fromEntries(sheets.map(({ name, rule }) => [name, rule]))).toEqual(SHEETS);
});

test("a sheet that says it shows no figure from a read shows none", () => {
  const ANSWER_TO_ITS_OWN_SAVE = "features/leases/ReadOdometerSheet.tsx: Read the odometer";
  const showing = sheets.filter(
    ({ name, rule, text }) =>
      rule === "typed-only" &&
      /<Money\s|expectedMinor=/.test(text) &&
      name !== ANSWER_TO_ITS_OWN_SAVE,
  );
  expect(showing.map(({ name }) => name)).toEqual([]);
});

test("everything else that saves is listed, and says why if it does not hold its save", () => {
  const screens = files.filter(
    ([file, source]) =>
      file.startsWith("features/") &&
      !file.endsWith("Sheet.tsx") &&
      /\buse(Entry|Kept)?Mutation\(/.test(source),
  );
  const holds = screens.map(([file, source]) => [
    file,
    source.includes("holdsSavesWhenOld")
      ? "hold"
      : SCREENS[file] === "hold"
        ? "does not hold"
        : (SCREENS[file] ?? "not listed"),
  ]);
  expect(Object.fromEntries(holds)).toEqual(SCREENS);
});
