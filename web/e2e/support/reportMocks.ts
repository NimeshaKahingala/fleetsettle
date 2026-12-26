import type {
  AgeingResponse,
  CashPositionResponse,
  DistributableCashResponse,
  FuelEfficiencyResponse,
  GoodwillResponse,
  LostDaysResponse,
  RankedTripsResponse,
  ReceivablesResponse,
  ReportPartyType,
  UtilisationResponse,
  VehicleMonthResponse,
  VehicleYearResponse,
} from "@fleetsettle/shared/schemas";
import type { Page } from "@playwright/test";
import { ME_OPERATE, SESSION_OPERATE, mockJson } from "./mocks.js";

/**
 * One realistic month behind every report (GAP-246): a cost posted late from
 * an already-settled month, a trip with no closing odometer, a fuel fill with
 * no reading, and a loan with no instalment figure — the cases a table gets
 * wrong quietly. Registrations and amounts are chosen so that text order,
 * string-of-digits order and true money order all disagree.
 */
const owners = (kamal: string, ruwan: string) => [
  { userId: "u1", displayName: "Kamal Silva", shareBp: 5000, profitShareMinor: kamal },
  { userId: "u2", displayName: "Ruwan Dias", shareBp: 5000, profitShareMinor: ruwan },
];

const VEHICLES: VehicleMonthResponse["vehicles"] = [
  {
    vehicleId: "v1",
    registration: "NB-1234",
    earnedMinor: "18000000",
    costsMinor: "4600000",
    profitMinor: "13400000",
    noEntriesYet: false,
    ownerShares: owners("6700000", "6700000"),
    lateFacts: [
      {
        id: "late-1",
        line: "entry",
        label: "Brake repair",
        amountMinor: "850000",
        sign: "cost",
        belongsToPeriodStart: "2026-10-01",
      },
    ],
  },
  {
    vehicleId: "v2",
    registration: "CAB-5678",
    earnedMinor: "9500000",
    costsMinor: "1250050",
    profitMinor: "8249950",
    noEntriesYet: false,
    ownerShares: owners("4124975", "4124975"),
  },
  {
    vehicleId: "v3",
    registration: "CAA-9012",
    earnedMinor: "500000",
    costsMinor: "800000",
    profitMinor: "-300000",
    noEntriesYet: false,
    ownerShares: owners("-150000", "-150000"),
  },
];

const PERIODS = [
  { id: "p2", periodStart: "2026-11-01", periodEnd: "2026-11-30", status: "open" },
  { id: "p1", periodStart: "2026-10-01", periodEnd: "2026-10-31", status: "closed" },
];

const VEHICLE_MONTH: VehicleMonthResponse = {
  period: { id: "p2", periodStart: "2026-11-01", periodEnd: "2026-11-30" },
  vehicles: VEHICLES,
};

const VEHICLE_YEAR: VehicleYearResponse = {
  from: "2026-01-01",
  to: "2026-11-30",
  vehicles: VEHICLES.map((v) => ({
    vehicleId: v.vehicleId,
    registration: v.registration,
    earnedMinor: `${v.earnedMinor}0`,
    costsMinor: `${v.costsMinor}0`,
    profitMinor: `${v.profitMinor}0`,
    noEntriesYet: v.noEntriesYet,
    ownerShares: v.ownerShares.map((s) => ({ ...s, profitShareMinor: `${s.profitShareMinor}0` })),
  })),
  overheadsMinor: "7250000",
};

const party = (
  partyType: ReportPartyType,
  partyId: string,
  partyName: string | null,
  outstandingMinor: string,
) => ({ partyType, partyId, partyName, outstandingMinor });

/** As the Worker sends it: largest outstanding first. */
const RECEIVABLES: ReceivablesResponse = [
  { ...party("customer", "c1", "Nimal Perera", "12000000"), oldestDueOn: "2026-11-12" },
  { ...party("customer", "c2", "Lanka Tours", "4500050"), oldestDueOn: "2026-09-30" },
  { ...party("driver", "d1", "Sunil Fernando", "900000"), oldestDueOn: "2026-11-02" },
  { ...party("driver", "d2", null, "300000"), oldestDueOn: "2026-10-15" },
];

/** One row per party *and* age: Lanka Tours appears twice. */
const AGEING: AgeingResponse = [
  { ...party("customer", "c2", "Lanka Tours", "1500050"), bucket: "current" },
  { ...party("customer", "c2", "Lanka Tours", "3000000"), bucket: "61-90" },
  { ...party("customer", "c1", "Nimal Perera", "12000000"), bucket: "1-30" },
  { ...party("driver", "d1", "Sunil Fernando", "900000"), bucket: "over-90" },
  { ...party("driver", "d2", null, "300000"), bucket: "31-60" },
];

const CASH_POSITION: CashPositionResponse = {
  partners: [
    { userId: "u1", displayName: "Kamal Silva", heldMinor: "8250000" },
    { userId: "u2", displayName: "Ruwan Dias", heldMinor: "12400000" },
  ],
  depositsHeldMinor: "5000000",
  banked: [
    { destination: "Commercial Bank", heldMinor: "45000000" },
    { destination: "Sampath Bank", heldMinor: "9999900" },
  ],
  driverAdvances: [
    { driverId: "d1", driverName: "Sunil Fernando", outstandingMinor: "750000" },
    { driverId: "d2", driverName: null, outstandingMinor: "1200000" },
  ],
};

const DISTRIBUTABLE: DistributableCashResponse = {
  cashOnHandMinor: "75649900",
  depositsHeldMinor: "5000000",
  loanInstalmentsDueMinor: null,
  distributableMinor: null,
};

/** As the Worker sends it: most profit first. */
const TRIPS: RankedTripsResponse = [
  {
    id: "t1",
    vehicleId: "v1",
    registration: "NB-1234",
    agreedAmountMinor: "9500000",
    costsMinor: "2100000",
    driverFeeMinor: "600000",
    profitMinor: "6800000",
    distanceKm: 420,
    profitPerKmMinor: "16190",
  },
  {
    id: "t2",
    vehicleId: "v2",
    registration: "CAB-5678",
    agreedAmountMinor: "4000000",
    costsMinor: "900050",
    driverFeeMinor: "350000",
    profitMinor: "2749950",
    distanceKm: null,
    profitPerKmMinor: null,
  },
  {
    id: "t3",
    vehicleId: "v3",
    registration: "CAA-9012",
    agreedAmountMinor: "1500000",
    costsMinor: "1700000",
    driverFeeMinor: "250000",
    profitMinor: "-450000",
    distanceKm: 130,
    profitPerKmMinor: "-3462",
  },
];

/** Two fills on 9 Nov: a date is not a row's identity. */
const FUEL: FuelEfficiencyResponse = {
  vehicleId: "v1",
  points: [
    { spentOn: "2026-11-02", amountMinor: "1850000", litres: 52.1, kmPerLitre: null },
    { spentOn: "2026-11-09", amountMinor: "2100000", litres: 60, kmPerLitre: 6.42 },
    { spentOn: "2026-11-09", amountMinor: "450000", litres: null, kmPerLitre: null },
    { spentOn: "2026-11-18", amountMinor: "990000", litres: 28.4, kmPerLitre: 10.15 },
  ],
};

const lost = (driverId: string, driverName: string | null, lostDays: number, ran: number) => ({
  driverId,
  driverName,
  lost: lostDays,
  ran,
  leaseEligible: lostDays + ran,
  lostValueMinor: `${(lostDays * 7500).toString()}00`,
});

const LOST_DAYS: LostDaysResponse = {
  byWeekday: [
    { ...lost("d1", "Sunil Fernando", 3, 9), weekday: 5 },
    { ...lost("d1", "Sunil Fernando", 1, 11), weekday: 1 },
    { ...lost("d2", null, 10, 2), weekday: 5 },
  ],
  byMonth: [
    { ...lost("d1", "Sunil Fernando", 4, 20), month: "2026-10" },
    { ...lost("d2", null, 10, 2), month: "2026-11" },
  ],
  byReason: [
    {
      driverId: "d1",
      driverName: "Sunil Fernando",
      reason: "breakdown",
      lost: 4,
      lostValueMinor: "3000000",
    },
    {
      driverId: "d2",
      driverName: null,
      reason: "driver_day_off",
      lost: 10,
      lostValueMinor: "7500000",
    },
  ],
};

const GOODWILL: GoodwillResponse = {
  totalMinor: "1725000",
  byType: [
    { adjustmentType: "waiver", totalMinor: "900000" },
    { adjustmentType: "goodwill", totalMinor: "750000" },
    { adjustmentType: "auto_waiver", totalMinor: "75000" },
  ],
};

const UTILISATION: UtilisationResponse = {
  vehicleId: "v1",
  from: "2026-11-01",
  to: "2026-11-30",
  earningDays: 0,
  idleDays: 0,
  offRoadDays: 30,
  totalDays: 30,
  revenuePerAvailableDayMinor: null,
};

const WINDOW = "from=2026-11-01&to=2026-11-30";

/** Every report's address, with the parameters fixed so no screen depends on the day the suite runs. */
export const REPORT_PATHS = {
  catalogue: "/reports",
  "vehicle-month": "/reports/vehicle-month",
  "vehicle-year": "/reports/vehicle-year?from=2026-01-01&to=2026-11-30",
  receivables: "/reports/receivables",
  ageing: "/reports/ageing?asOfDate=2026-11-30",
  "cash-position": "/reports/cash-position",
  "distributable-cash": "/reports/distributable-cash",
  trips: "/reports/trips",
  "fuel-efficiency": `/reports/fuel-efficiency?vehicleId=v1&${WINDOW}`,
  "lost-days": `/reports/lost-days?${WINDOW}`,
  goodwill: `/reports/goodwill?${WINDOW}`,
  utilisation: `/reports/utilisation?vehicleId=v1&${WINDOW}`,
  export: `/reports/export?${WINDOW}`,
} as const;

/** Every field in these answers that a person typed. */
const TYPED = new Set([
  "registration",
  "displayName",
  "partyName",
  "driverName",
  "destination",
  "label",
]);

/** `typedPrefix` goes before every name a person typed, in every report. */
export async function mockReports(page: Page, typedPrefix = ""): Promise<void> {
  const typed = <T>(body: T): T =>
    JSON.parse(
      JSON.stringify(body, (key, value: unknown) =>
        TYPED.has(key) && typeof value === "string" ? typedPrefix + value : value,
      ),
    ) as T;
  await mockJson(page, "**/api/me", 200, ME_OPERATE);
  await mockJson(page, "**/api/session", 200, SESSION_OPERATE);
  await mockJson(page, "**/api/accounting-period", 200, PERIODS);
  await mockJson(
    page,
    "**/api/vehicle",
    200,
    typed([
      {
        id: "v1",
        registration: "NB-1234",
        vehicleType: "Bus",
        lifecycle: "active",
        serviceIntervalKm: null,
        arrangement: "B",
      },
    ]),
  );
  const bodies = {
    "vehicle-month": VEHICLE_MONTH,
    "vehicle-year": VEHICLE_YEAR,
    receivables: RECEIVABLES,
    ageing: AGEING,
    "cash-position": CASH_POSITION,
    "distributable-cash": DISTRIBUTABLE,
    trips: TRIPS,
    "fuel-efficiency": FUEL,
    "lost-days": LOST_DAYS,
    goodwill: GOODWILL,
    utilisation: UTILISATION,
  };
  for (const [name, body] of Object.entries(bodies)) {
    // A pattern, not a glob: `**/api/reports/x**` would also match a longer name.
    await page.route(new RegExp(`/api/reports/${name}(\\?|$)`), (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(typed(body)),
      }),
    );
  }
}
