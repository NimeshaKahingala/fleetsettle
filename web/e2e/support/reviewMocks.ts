import type { Page } from "@playwright/test";
import type { LateFactLine } from "@fleetsettle/shared/schemas";
import { mockDashboardReads } from "./dashboardMocks.js";
import { LATE_OF_EVERY_KIND, LATE_WAIVED_IN_FULL } from "./lateLines.js";
import { mockJson } from "./mocks.js";

/** A bus and two cars, two months, two partners: the business the Review shell is for. */
const DECEMBER = { id: "p-dec", periodStart: "2026-12-01", periodEnd: "2026-12-31" };
const NOVEMBER = { id: "p-nov", periodStart: "2026-11-01", periodEnd: "2026-11-30" };

function vehicle(
  vehicleId: string,
  registration: string,
  [earnedMinor, costsMinor, profitMinor]: [string, string, string],
  myShareMinor: string | null,
  lateFacts: LateFactLine[] = [],
) {
  const partner = { userId: "u2", displayName: "Ruwan", shareBp: 5000 };
  return {
    vehicleId,
    registration,
    earnedMinor,
    costsMinor,
    profitMinor,
    ownerShares:
      myShareMinor === null
        ? [{ ...partner, shareBp: 10000, profitShareMinor: profitMinor }]
        : [
            { userId: "u1", displayName: "Nimal", shareBp: 5000, profitShareMinor: myShareMinor },
            { ...partner, profitShareMinor: myShareMinor },
          ],
    lateFacts,
    noEntriesYet: false,
  };
}

const LATE_REPAIR: LateFactLine = {
  id: "late-1",
  line: "entry",
  label: "Repairs",
  amountMinor: "1850000",
  sign: "cost",
  belongsToPeriodStart: "2026-11-01",
};

const REPORTS = {
  "p-dec": {
    period: DECEMBER,
    vehicles: [
      vehicle("v1", "NB-1234", ["18000000", "4600000", "13400000"], "6700000", [LATE_REPAIR]),
      vehicle("v2", "KL-4521", ["7000000", "820000", "6180000"], "3090000"),
      vehicle("v3", "KP-8890", ["2450000", "3100000", "-650000"], "-325000"),
    ],
  },
  "p-nov": {
    period: NOVEMBER,
    vehicles: [
      vehicle("v1", "NB-1234", ["16500000", "5200000", "11300000"], "5650000"),
      vehicle("v2", "KL-4521", ["7000000", "0", "7000000"], "3500000"),
      // Not this partner's vehicle until December: a share not available, never Rs 0.
      vehicle("v3", "KP-8890", ["7000000", "1240000", "5760000"], null),
    ],
  },
};

/**
 * The figures that break a layout: a fleet loss, cents on everything, and
 * more than Rs 1,000,000, together. Shares are printed too, so half of each.
 * The bus has a late line of every kind; one car has only a waived charge.
 */
const EXTREME_REPORTS = {
  "p-dec": {
    period: DECEMBER,
    vehicles: [
      vehicle(
        "v1",
        "NB-1234",
        ["132906750", "265813550", "-132906800"],
        "-66453400",
        LATE_OF_EVERY_KIND,
      ),
      vehicle("v2", "KL-4521", ["25000050", "150000000", "-124999950"], "-62499975"),
      vehicle("v3", "KP-8890", ["0", "0", "0"], "0", LATE_WAIVED_IN_FULL),
    ],
  },
  "p-nov": {
    period: NOVEMBER,
    vehicles: [
      vehicle("v1", "NB-1234", ["245000025", "112000075", "132999950"], "66499975"),
      vehicle("v2", "KL-4521", ["0", "125000050", "-125000050"], "-62500025"),
      vehicle("v3", "KP-8890", ["7000000", "1240000", "5760000"], null),
    ],
  },
};

export async function mockReviewEndpoints(page: Page, figures: "usual" | "extreme" = "usual") {
  const extreme = figures === "extreme";
  const reports = extreme ? EXTREME_REPORTS : REPORTS;
  await Promise.all([
    mockDashboardReads(page, figures),
    mockJson(page, "**/api/me", 200, { userId: "u1", businessId: "b1", role: "owner" }),
    mockJson(page, "**/api/session", 200, {
      userId: "u1",
      isPlatformAdmin: false,
      businesses: [{ businessId: "b1", name: "Test Fleet", role: "owner" }],
      pendingRequest: null,
      hadMembership: true,
    }),
    mockJson(page, "**/api/accounting-period", 200, [
      { ...DECEMBER, status: "open", closedAt: null },
      { ...NOVEMBER, status: "closed", closedAt: "2026-12-02T04:00:00Z" },
    ]),
    page.route("**/api/reports/vehicle-month?**", async (route) => {
      const params = new URL(route.request().url()).searchParams;
      const report = reports[params.get("periodId") as keyof typeof REPORTS];
      const vehicleId = params.get("vehicleId");
      const vehicles = report.vehicles.filter(
        (v) => vehicleId === null || v.vehicleId === vehicleId,
      );
      await route.fulfill({ json: { ...report, vehicles } });
    }),
    mockJson(page, "**/api/reports/overheads?periodId=p-dec", 200, {
      totalMinor: extreme ? "132906750" : "940000",
    }),
    mockJson(page, "**/api/reports/overheads?periodId=p-nov", 200, { totalMinor: "0" }),
    mockJson(page, "**/api/home/paperwork-warnings", 200, [
      {
        subjectType: "vehicle",
        subjectId: "v2",
        subjectLabel: "KL-4521",
        docType: "insurance",
        expiryDate: "2027-01-15",
        isExpired: false,
      },
    ]),
    mockJson(page, "**/api/partner/u1", 200, {
      userId: "u1",
      displayName: "Nimal",
      period: DECEMBER,
      putIn: {
        contributionsMinor: extreme ? "1232906750" : "150000000",
        outOfPocketMinor: "2475050",
      },
      takenOut: { payoutsMinor: "96000000", settlementsMinor: "4000000" },
      earned: { profitShareMinor: "9465000", managementFeeMinor: "0" },
      holdingMinor: extreme ? "-132906750" : "3850000",
      balanceMinor: extreme ? "-132906750" : "124000000",
    }),
  ]);
}

/**
 * GAP-251, over `mockReviewEndpoints`: KL-4521's first entry is in December
 * and KP-8890 (`v3`) has none. As the server does, November lists neither,
 * and a month it does not know is a 404.
 */
export async function mockNewVehicles(page: Page) {
  const row = (id: string, registration: string, earned: string) => ({
    ...vehicle(id, registration, [earned, "0", earned], earned),
    ownerShares: [{ userId: "u1", displayName: "Nimal", shareBp: 10000, profitShareMinor: earned }],
    noEntriesYet: earned === "0",
  });
  const bus = row("v1", "NB-1234", "18000000");
  const months = [
    {
      period: DECEMBER,
      vehicles: [bus, row("v2", "KL-4521", "7000000"), row("v3", "KP-8890", "0")],
    },
    { period: NOVEMBER, vehicles: [bus] },
  ];
  await page.route("**/api/reports/vehicle-month?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const only = params.get("vehicleId");
    const month = months.find((m) => m.period.id === params.get("periodId"));
    return month === undefined
      ? route.fulfill({ status: 404, json: { error: "Not found", code: "NOT_FOUND" } })
      : route.fulfill({
          json: {
            ...month,
            vehicles: month.vehicles.filter((v) => only === null || v.vehicleId === only),
          },
        });
  });
}
