import { expect, test } from "vitest";

/**
 * M-28 (GAP-321): the reads that hold every sheet, and every screen that saves,
 * while they are old. A new one fails here until someone has decided, and so
 * does one whose reads are changed.
 *
 * Held is for a figure or a value from a read that is sent back: filled in, or
 * sent unseen. `free` is for the rest, which send what is typed; one that shows
 * a figure from a read says beside it when that is old (`MayBeOld`). `list`
 * is one that only shows.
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
  "features/admin/UsersListScreen.tsx: Business allowance": 'held by [["admin", "users"]]',
  "features/cash/PartnerSetupScreen.tsx: Set ownership shares": 'held by [["business-member"]]',
  "features/costs/ReceiptSheet.tsx: Receipts":
    'list from [["attachments", subjectType, subjectId]]',
  // Waits for nothing, as on Home itself: the days of a day's work save while old (M-28, M-61).
  "features/daily/RecordOneDaySheet.tsx: Record a day by itself":
    'list from [listKey, ["day-record", dailyLeaseId, chosen?.businessDate ?? null]]',
  "features/history/EntityHistorySheet.tsx: Change history":
    'list from [["audit-log", table, recordId]]',
  "features/home/HomeScreen.tsx: What needs attention":
    'list from [ ["home", "paperwork-warnings"], UNCONFIRMED_DAYS_KEY, ["reports", "receivables"], ["home", "deposit-releases"], ["trip", "in-progress"], ]',
  "features/incidents/RecoveryReceivedSheet.tsx: Mark received":
    'held by [["incident", incidentId]]',
  "features/incidents/SettleInsuranceClaimSheet.tsx: Settle insurance claim":
    'held by [["incident", incidentId]]',
  "features/leases/AdjustmentsSheet.tsx: Adjustments": 'list from [["adjustment", obligationId]]',
  "features/leases/RenewLeaseSheet.tsx: Renew": 'held by [["lease", leaseId]]',
  "features/leases/WriteOffObligationSheet.tsx: Write off":
    'held by [["lease", leaseId, "obligation"]]',
  "features/people/AdvanceSettlementsSheet.tsx: Settlements":
    'list from [["advance", advanceId, "settlement"]]',
  "features/people/WriteOffRecoveriesSheet.tsx: Recoveries":
    'list from [["write-off", writeOffId, "recovery"]]',
  "features/period/CorrectPaymentSheet.tsx: Correct this payment": 'held by [["payment"]]',
  "features/vehicles/ChangeVehicleArrangementSheet.tsx: Change arrangement":
    'held by [["vehicle", vehicleId]]',
  "features/vehicles/RenewVehicleDocumentSheet.tsx: Renew paperwork":
    'held by [["vehicle", vehicleId, "document"]], if initialDocument !== undefined',
  "features/vehicles/SetServiceIntervalSheet.tsx: Service interval":
    'held by [["vehicle", vehicleId]]',
  'features/vehicles/SettleVehicleLoanSheet.tsx: fullyPaid ? "Close the loan" : "Settle and close"':
    "held by [vehicleLoansKey(vehicleId)]",
  'features/costs/RecordExpenseSheet.tsx: editing !== undefined ? "Edit expense" : "Record expense"':
    "held by [editingFrom], if editing !== undefined && editingFrom !== undefined",
  "features/daily/SomethingElseSheet.tsx: Something else": "free",
  "features/home/ReleaseDepositSheet.tsx: Release this deposit": "free",
  "features/leases/CancelRentalSection.tsx: Cancel this rental": "free",
  "features/members/MembersScreen.tsx: Change role": "free",
  'features/people/CustomerDetailScreen.tsx: customer.archivedAt !== null && customer.archivedAt !== undefined ? "Unarchive customer?" : "Archive customer?"':
    "free",
  "features/people/DepositMovementSheet.tsx: Record deposit movement": "free",
  'features/people/DriverDetailScreen.tsx: driverQuery.data.archivedAt !== null && driverQuery.data.archivedAt !== undefined ? "Unarchive driver?" : "Archive driver?"':
    "free",
  "features/people/EditCustomerSheet.tsx: Edit customer details": "free",
  "features/people/EditDriverSheet.tsx: Edit driver details": "free",
  "features/vehicles/EditVehicleSheet.tsx: Edit vehicle details": "free",
  "features/vehicles/RecordLoanPaymentSheet.tsx: Record a loan payment": "free",
  'features/vehicles/VehicleOverviewScreen.tsx: vehicle.lifecycle === "archived" ? "Unarchive vehicle?" : "Archive vehicle?"':
    "free",
  "features/vehicles/VoidLoanPaymentSheet.tsx: Void loan payment": "free",
  "components/MoneyField.tsx: label": "free",
  // Its own rule: what it owes is read again before each save (GAP-318).
  "features/leases/CollectPaymentSheet.tsx: Collect payment": "free",
  // Its own rule: `latestOnly`, no figures at all once they are old.
  "features/opening-balance/OpeningBalanceScreen.tsx: Go live?": "free",
  "./ActionSheet.tsx: title": "free",
  "components/EntityPicker.tsx: label": "free",
  "components/ReasonPicker.tsx: title": "free",
  "components/SignOutRow.tsx: Sign out?": "free",
  // They name kinds of entry from this page or this device, not from a read (GAP-347).
  'components/LostEntriesNotice.tsx: notSaved > 0 ? entriesAre(notSaved, "was not saved", "were not saved") : entriesAre(inDoubt, "may not have been saved", "may not have been saved")':
    "free",
  "features/setup/BusinessSwitcherSheet.tsx: Change business?": "free",
  "features/admin/AdminManagementScreen.tsx: Revoke admin access?": "free",
  "features/admin/RequestQueueScreen.tsx: Approve this request?": "free",
  "features/admin/RequestQueueScreen.tsx: Decline this request?": "free",
  "features/admin/UsersListScreen.tsx: Grant admin access?": "free",
  "features/cash/CashScreen.tsx: Record banking": "free",
  "features/cash/MileagePackagesScreen.tsx: Add mileage package": "free",
  "features/cash/PartnerDetailScreen.tsx: Capital contribution": "free",
  "features/cash/PartnerDetailScreen.tsx: Partner payout": "free",
  "features/cash/PartnerDetailScreen.tsx: title": "free",
  "features/cash/PartnerSetupScreen.tsx: Revoke sharing?": "free",
  "features/cash/PartnerSetupScreen.tsx: Share vehicle": "free",
  "features/costs/FuelFillSheet.tsx: Log a fuel fill": "free",
  "features/costs/ReceiptSheet.tsx: Remove receipt": "free",
  "features/costs/VoidExpenseSheet.tsx: Void expense": "free",
  "features/incidents/CustomerContributionSheet.tsx: Customer contribution": "free",
  "features/incidents/InsuranceClaimSheet.tsx: Submit insurance claim": "free",
  "features/incidents/OffRoadSheet.tsx: Off-road days": "free",
  "features/incidents/ReportIncidentSheet.tsx: Report incident": "free",
  "features/incidents/VoidIncidentRecoverySheet.tsx: Void contribution": "free",
  "features/leases/AdjustObligationSheet.tsx: Adjust or waive": "free",
  "features/leases/AdjustmentsSheet.tsx: Void adjustment": "free",
  "features/leases/PostClosureChargeSheet.tsx: Record late charge": "free",
  "features/leases/ReadOdometerSheet.tsx: Read the odometer": "free",
  "features/members/MembersScreen.tsx: Invite member": "free",
  "features/members/MembersScreen.tsx: Revoke access?": "free",
  "features/opening-balance/AddOpeningBalanceEntrySheet.tsx: Add a starting figure": "free",
  "features/people/AdvanceSettlementsSheet.tsx: Void settlement": "free",
  "features/people/AdvanceSheet.tsx: title": "free",
  "features/people/DepositSheet.tsx: Record a deposit": "free",
  "features/people/DriverDetailScreen.tsx: Driver account link": "free",
  "features/people/DriverDetailScreen.tsx: Unlink account?": "free",
  "features/people/OffsetSheet.tsx: Offset": "free",
  "features/people/PayDriverSheet.tsx: Pay the driver": "free",
  "features/people/PeopleListScreen.tsx: Add a customer": "free",
  "features/people/PeopleListScreen.tsx: Add a driver": "free",
  "features/people/SettleAdvanceSheet.tsx: Settle advance": "free",
  "features/people/VoidAdvanceSheet.tsx: Void advance": "free",
  "features/people/VoidDepositMovementSheet.tsx: Void deposit movement": "free",
  "features/people/VoidObligationSheet.tsx: Void charge": "free",
  "features/people/VoidOffsetSheet.tsx: Void offset": "free",
  "features/people/VoidWriteOffSheet.tsx: Void write-off": "free",
  "features/people/WriteOffBalanceSheet.tsx: Write off balance": "free",
  "features/people/WriteOffRecoveriesSheet.tsx: Void recovery": "free",
  "features/people/WriteOffRecoverySheet.tsx: Record recovery": "free",
  "features/quick-add/QuickPaymentSheet.tsx: titleFor(direction)": "free",
  "features/reports/VehicleMonthReportScreen.tsx: Choose a month": "free",
  "features/review/ReviewVehicleDetailScreen.tsx: Choose a month": "free",
  "features/setup/BusinessSwitcherSheet.tsx: Businesses": "free",
  "features/trips/BookTripScreen.tsx: Add a new customer": "free",
  "features/trips/BookTripScreen.tsx: Add a new driver": "free",
  "features/trips/CancelTripSheet.tsx: Cancel trip": "free",
  "features/trips/CloseTripSheet.tsx: Close trip": "free",
  "features/vehicles/ChangeDailyLeaseDriverSheet.tsx: Add a driver": "free",
  // Change driver, the amount, End and Skip send which daily lease, a date and
  // what was entered. They wait only for a list a save has made out of date (GAP-323).
  "features/vehicles/ChangeDailyLeaseDriverSheet.tsx: Change driver": "free",
  "features/vehicles/ChangeDailyLeaseRateSheet.tsx: Change the daily lease amount": "free",
  "features/vehicles/EndDailyLeaseSheet.tsx: End daily lease": "free",
  "features/vehicles/MarkVehicleUnavailableSheet.tsx: Mark unavailable": "free",
  "features/vehicles/RecordVehicleLoanSheet.tsx: Record a vehicle loan": "free",
  "features/vehicles/SkipDailyLeaseDaySheet.tsx: Skip daily lease day": "free",
  "features/vehicles/StartDailyLeaseScreen.tsx: Add a driver": "free",
  "features/vehicles/StartLeaseScreen.tsx: Add a new customer": "free",
  "features/vehicles/VehicleListScreen.tsx: Add a vehicle": "free",
  "features/vehicles/VoidLeaseDayExceptionSheet.tsx: Undo skipped day": "free",
  "features/vehicles/VoidVehicleUnavailabilitySheet.tsx: Void unavailable period": "free",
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
  "features/period/CloseMonthScreen.tsx": 'held by [["accounting-period", "checklist"]]',
  "features/reports/ExportTransactionsScreen.tsx": "sends only the dates chosen",
  "features/settings/BusinessSettingsScreen.tsx": "held by [BUSINESS_SETTINGS_QUERY_KEY]",
  "features/setup/CreateBusinessForm.tsx": "sends only what was typed",
  "features/setup/RedeemInviteForm.tsx": "sends only what was typed",
  "features/trips/BookTripScreen.tsx":
    'held by step === STEP_LABELS.length - 1 && feeIsHis ? [["driver"]] : undefined',
  "features/trips/TripDetailScreen.tsx": "confirming sends only which trip",
  "features/vehicles/CreateVehicleForm.tsx": "sends only what was typed",
  "features/vehicles/StartDailyLeaseScreen.tsx": "sends only what was typed",
  "features/vehicles/StartLeaseScreen.tsx":
    'held by step === STEP_LABELS.length - 1 && selectedPackage !== null ? [["mileage-package"]] : undefined',
  "features/vehicles/VehicleOverviewScreen.tsx": "saves through its sheets",
};

/** What a tag names, as it is written. */
function ruleOf(tag: string): string {
  const named = /(heldBy|showsFrom)=\{(.*?)\}(?= \w+=|>?$)/.exec(tag);
  if (named !== null) {
    return `${named[1] === "heldBy" ? "held by" : "list from"} ${(named[2] ?? "").trim()}`;
  }
  const sometimes = /\{\.\.\.\((.*?) \? \{ heldBy: (.*?) \} : \{\}/.exec(tag);
  return sometimes === null
    ? "free"
    : `held by ${sometimes[2] ?? ""}, if ${(sometimes[1] ?? "").trim()}`;
}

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
    const tag = source.slice(index, end).replace(/\s+/g, " ").trim();
    const title = /title=(?:"([^"]*)"|\{([^}]*)\})/.exec(tag);
    return {
      name: `${file}: ${(title?.[1] ?? title?.[2] ?? "").trim()}`,
      rule: ruleOf(tag),
      text: source.slice(index, source.indexOf("</Sheet>", end)),
    };
  });
}
const sheets = files.flatMap(([file, source]) => sheetsIn(file, source));

test("every sheet is listed with what it does while a figure is old", () => {
  expect(sheets.length).toBeGreaterThan(90);
  expect(Object.fromEntries(sheets.map(({ name, rule }) => [name, rule]))).toEqual(SHEETS);
});

test("a sheet that is not held says so beside each figure it shows from a read", () => {
  const ANSWER_TO_ITS_OWN_SAVE = "features/leases/ReadOdometerSheet.tsx: Read the odometer";
  // Its pad: whoever gives it an expected amount says where that is from.
  const PAD = "components/MoneyField.tsx: label";
  const silent = sheets.filter(
    ({ name, rule, text }) =>
      rule === "free" &&
      /<Money\s|expectedMinor=|heldMinor\)/.test(text) &&
      !/<MayBeOld|expectedFrom/.test(text) &&
      ![ANSWER_TO_ITS_OWN_SAVE, PAD].includes(name),
  );
  expect(silent.map(({ name }) => name)).toEqual([]);
});

test("everything else that saves is listed, and says why if it is not held", () => {
  const screens = files.filter(
    ([file, source]) =>
      file.startsWith("features/") &&
      !file.endsWith("Sheet.tsx") &&
      /\buse(Entry|Kept)?Mutation\(/.test(source),
  );
  const found = screens.map(([file, source]) => {
    const tag = /<Screen\s[^<]*?\sheldBy=\{([\s\S]*?)\}\n?\s*(?=\w+=|>)/.exec(source);
    const listed = SCREENS[file] ?? "not listed";
    return [
      file,
      tag !== null
        ? `held by ${(tag[1] ?? "").replace(/\s+/g, " ").trim()}`
        : listed.startsWith("held")
          ? "not held"
          : listed,
    ];
  });
  expect(Object.fromEntries(found)).toEqual(SCREENS);
});
