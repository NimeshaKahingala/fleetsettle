import { addDays, businessToday } from "@fleetsettle/shared";
import type { Page } from "@playwright/test";
import { ME_OPERATE, SESSION_OPERATE, mockJson, mockOperateDashboardEndpoints } from "./mocks.js";

const DAILY_LEASE_AMOUNT = "1500000";
const ago = (days: number) => addDays(businessToday(), -days);

const alert = (n: number, docType: string, daysAgo: number) => ({
  subjectType: "vehicle",
  subjectId: `v${n.toString()}`,
  subjectLabel: `NB-100${n.toString()}`,
  docType,
  expiryDate: ago(daysAgo),
  isExpired: daysAgo > 0,
});
const lease = (n: number, driverName: string) => ({
  id: `dl${n.toString()}`,
  vehicleId: `v${n.toString()}`,
  vehicleRegistration: `NB-100${n.toString()}`,
  vehicleType: "Bus",
  driverId: `d${n.toString()}`,
  driverName,
  dailyLeaseAmountMinor: DAILY_LEASE_AMOUNT,
});
const earlierDay = (n: number, daysAgo: number, driverName: string) => ({
  id: `dr${n.toString()}-${daysAgo.toString()}`,
  dailyLeaseId: `dl${n.toString()}`,
  vehicleId: `v${n.toString()}`,
  vehicleRegistration: `NB-100${n.toString()}`,
  driverId: `d${n.toString()}`,
  driverName,
  businessDate: ago(daysAgo),
  expectedMinor: DAILY_LEASE_AMOUNT,
});
const rent = (n: number, partyName: string, outstandingMinor: string, dueDaysAgo: number) => ({
  partyType: "customer",
  partyId: `c${n.toString()}`,
  partyName,
  outstandingMinor,
  oldestDueOn: ago(dueDaysAgo),
});
const deposit = (n: number, partyName: string) => ({
  depositId: `dep${n.toString()}`,
  partyType: "customer",
  partyId: `c${n.toString()}`,
  partyName,
  holdReleaseDate: ago(n),
  heldMinor: "5000000",
});
const trip = (n: number, destination: string | null) => ({
  id: `t${n.toString()}`,
  vehicleId: `v${n.toString()}`,
  vehicleRegistration: `CAB-900${n.toString()}`,
  customerId: "c1",
  customerName: "Perera Tours",
  driverId: null,
  driverName: null,
  startDate: ago(2),
  endDate: ago(0),
  destination,
});

export interface HomeWork {
  alerts?: ReturnType<typeof alert>[];
  today?: ReturnType<typeof lease>[];
  earlier?: ReturnType<typeof earlierDay>[];
  rent?: ReturnType<typeof rent>[];
  deposits?: ReturnType<typeof deposit>[];
  trips?: ReturnType<typeof trip>[];
}

/** Every section Home has, most past the three rows it shows before "Show all". */
export const FULL_DAY: HomeWork = {
  alerts: [alert(1, "insurance", 5), alert(2, "revenue_licence", 1), alert(3, "insurance", -6)],
  today: [lease(1, "Nimal Silva"), lease(2, "Kamal Fernando")],
  earlier: [
    earlierDay(3, 4, "Sunil Jayasinghe"),
    earlierDay(1, 2, "Nimal Silva"),
    earlierDay(1, 1, "Nimal Silva"),
  ],
  rent: [
    rent(1, "Perera Tours", "13400000", 40),
    rent(2, "Lakshan Wickramasinghe Transport and Travels", "7500000", 12),
    rent(3, "Dilani Gunawardena", "4500000", 3),
    rent(4, "Ruwan Bandara", "6000000", -2),
  ],
  deposits: [deposit(5, "Ishara Rathnayake"), deposit(6, "Tharindu Mendis")],
  trips: [trip(1, "Kandy"), trip(2, null)],
};

export const ONE_ALERT: HomeWork = { alerts: [alert(1, "insurance", 5)] };
/** Something on each side, but not enough of it to fill two panes. */
export const QUIET_DAY: HomeWork = {
  today: [lease(1, "Nimal Silva")],
  rent: [rent(1, "Perera Tours", "13400000", 12)],
};
/** Five day cards, which §3.2 draws as one summary row. */
export const COLLAPSED_BUSES: HomeWork = {
  today: [1, 2, 3, 4, 5].map((n) => lease(n, `Driver ${n.toString()}`)),
  rent: QUIET_DAY.rent ?? [],
};
/** Plenty waiting, nothing in the primary pane. */
export const ONLY_WAITING: HomeWork = {
  rent: FULL_DAY.rent ?? [],
  deposits: FULL_DAY.deposits ?? [],
};

export async function openHomeWith(page: Page, work: HomeWork): Promise<void> {
  await mockJson(page, "**/api/me", 200, ME_OPERATE);
  await mockJson(page, "**/api/session", 200, SESSION_OPERATE);
  await mockOperateDashboardEndpoints(page);
  await mockJson(page, "**/api/home/paperwork-warnings", 200, work.alerts ?? []);
  await mockJson(page, "**/api/daily-lease", 200, work.today ?? []);
  await mockJson(page, "**/api/day-record", 200, work.earlier ?? []);
  await mockJson(page, "**/api/reports/receivables", 200, work.rent ?? []);
  await mockJson(page, "**/api/home/deposit-releases", 200, work.deposits ?? []);
  await mockJson(page, "**/api/trip", 200, work.trips ?? []);
  // Each day card also reads its own day and its lease.
  await mockJson(page, "**/api/day-record/**", 404, {
    code: "NOT_FOUND",
    error: "not yet confirmed",
    requestId: "req-1",
  });
  await mockJson(page, "**/api/daily-lease/**", 200, {
    id: "dl1",
    vehicleId: "v1",
    driverId: "d1",
    patternType: "every_day",
    patternWeekdays: null,
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    dailyLeaseAmountMinor: DAILY_LEASE_AMOUNT,
  });
  await page.goto("/");
}
