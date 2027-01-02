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
export const lease = (n: number, driverName: string) => ({
  id: `dl${n.toString()}`,
  vehicleId: `v${n.toString()}`,
  vehicleRegistration: `NB-100${n.toString()}`,
  vehicleType: "Bus",
  driverId: `d${n.toString()}`,
  driverName,
  dailyLeaseAmountMinor: DAILY_LEASE_AMOUNT,
});
export const earlierDay = (n: number, daysAgo: number, driverName: string) => ({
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

/** Two drivers with one earlier day each. */
export const TWO_EARLIER_DAYS: HomeWork = {
  today: FULL_DAY.today ?? [],
  earlier: [earlierDay(1, 2, "Nimal Silva"), earlierDay(2, 1, "Kamal Fernando")],
};
/** Two drivers with two earlier days each: two "Confirm all" cards. */
export const TWO_CONFIRM_ALLS: HomeWork = {
  today: FULL_DAY.today ?? [],
  earlier: [
    earlierDay(1, 4, "Nimal Silva"),
    earlierDay(1, 3, "Nimal Silva"),
    earlierDay(2, 2, "Kamal Fernando"),
    earlierDay(2, 1, "Kamal Fernando"),
  ],
};

/** One driver with a day waiting every other day, then a second driver with two. */
export const everyOtherDay = (days: number): HomeWork => ({
  earlier: [
    ...Array.from({ length: days }, (_, i) => earlierDay(1, 2 * (days - i) + 1, "Driver 1")),
    earlierDay(2, 2, "Kamal Fernando"),
    earlierDay(2, 1, "Kamal Fernando"),
  ],
});

export const ONE_ALERT: HomeWork = { alerts: [alert(1, "insurance", 5)] };
/** One thing on each side. */
export const QUIET_DAY: HomeWork = {
  today: [lease(1, "Nimal Silva")],
  rent: [rent(1, "Perera Tours", "13400000", 12)],
};
/** Plenty waiting, nothing in the primary pane. */
export const ONLY_WAITING: HomeWork = {
  rent: FULL_DAY.rent ?? [],
  deposits: FULL_DAY.deposits ?? [],
};

/** `override` registers routes after these, which is how Playwright lets them win. */
export async function openHomeWith(
  page: Page,
  work: HomeWork,
  override?: () => Promise<void>,
): Promise<void> {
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
  await override?.();
  await page.goto("/");
}

export interface RecordableHome {
  /** Every write the Worker was sent, in order: lease, then day and action, or "all". */
  writes: string[];
  /** Days that join the waiting list, as yesterday's do at midnight. */
  arrive: (...rows: ReturnType<typeof earlierDay>[]) => void;
}

/**
 * A Worker that remembers: a recorded day leaves the waiting list and its own
 * read answers with the record, so a refetch says what production's would.
 */
export async function openRecordableHome(
  page: Page,
  work: HomeWork,
  /** Resolves when the Worker may take a write: a slow connection. */
  mayWrite: () => Promise<void> = () => Promise.resolve(),
): Promise<RecordableHome> {
  let waiting = work.earlier ?? [];
  const writes: string[] = [];
  const recorded = new Map<string, unknown>();
  const record = (
    dailyLeaseId: string,
    businessDate: string,
    earned = DAILY_LEASE_AMOUNT,
    received = earned,
  ) => {
    const ran = received === earned ? "ran_paid_full" : "ran_paid_short";
    const day = {
      id: `dr-${dailyLeaseId}-${businessDate}`,
      dailyLeaseId,
      vehicleId: "v1",
      driverId: "d1",
      businessDate,
      state: earned === "0" ? "did_not_run" : ran,
      earnedMinor: earned,
      expectedMinor: DAILY_LEASE_AMOUNT,
      receivedMinor: received,
      lostReason: null,
      note: null,
    };
    recorded.set(`${dailyLeaseId}/${businessDate}`, day);
    waiting = waiting.filter(
      (row) => row.dailyLeaseId !== dailyLeaseId || row.businessDate !== businessDate,
    );
    return day;
  };
  await openHomeWith(page, work, async () => {
    await page.route("**/api/day-record", (route) => route.fulfill({ json: waiting }));
    await page.route("**/api/day-record/*/*", async (route) => {
      const [lease = "", last = ""] = new URL(route.request().url()).pathname.split("/").slice(-2);
      if (last === "confirm-week") {
        writes.push(`${lease} all`);
        const { dates } = route.request().postDataJSON() as { dates: string[] };
        await mayWrite();
        const confirmed = waiting
          .filter((row) => row.dailyLeaseId === lease && dates.includes(row.businessDate))
          .map((row) => record(lease, row.businessDate));
        const total = BigInt(DAILY_LEASE_AMOUNT) * BigInt(confirmed.length);
        await route.fulfill({ json: { confirmed, totalReceivedMinor: total.toString() } });
        return;
      }
      const day = recorded.get(`${lease}/${last}`);
      await (day === undefined ? route.fallback() : route.fulfill({ json: day }));
    });
    await page.route("**/api/day-record/confirm", async (route) => {
      const body = route.request().postDataJSON() as {
        dailyLeaseId: string;
        businessDate: string;
        action: string;
        earnedMinor?: string;
        receivedMinor?: string;
      };
      const { dailyLeaseId, businessDate, action } = body;
      writes.push(`${dailyLeaseId} ${businessDate} ${action}`);
      await mayWrite();
      const earned = action === "did_not_run" ? "0" : body.earnedMinor;
      const day = record(dailyLeaseId, businessDate, earned, body.receivedMinor);
      await route.fulfill({ json: day });
    });
  });
  return {
    writes,
    arrive: (...rows) => {
      waiting = [...waiting, ...rows];
    },
  };
}
