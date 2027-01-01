import { asBusinessDate } from "@fleetsettle/shared";
import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { mockMatchMedia } from "../../test/mockMatchMedia.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { AgeingReportScreen } from "./AgeingReportScreen.js";
import { CashPositionReportScreen } from "./CashPositionReportScreen.js";
import { DistributableCashReportScreen } from "./DistributableCashReportScreen.js";
import { FuelEfficiencyReportScreen } from "./FuelEfficiencyReportScreen.js";
import { GoodwillReportScreen } from "./GoodwillReportScreen.js";
import { LostDaysReportScreen } from "./LostDaysReportScreen.js";
import { ReceivablesReportScreen } from "./ReceivablesReportScreen.js";
import { layOutAt } from "./testLayout.js";
import { TripRankingReportScreen } from "./TripRankingReportScreen.js";
import { UtilisationReportScreen } from "./UtilisationReportScreen.js";
import { VehicleMonthReportScreen } from "./VehicleMonthReportScreen.js";
import { VehicleYearReportScreen } from "./VehicleYearReportScreen.js";

const FROM = asBusinessDate("2026-11-01");
const TO = asBusinessDate("2026-11-30");
const noop = () => undefined;
const window_ = { from: FROM, to: TO, today: TO, onParamsChange: noop, onBack: noop };

/** Each report, and an answer with nothing in it — where the report can have nothing in it. */
const REPORTS: [name: string, screen: React.ReactElement, empty?: unknown][] = [
  [
    "vehicle-month",
    <VehicleMonthReportScreen key="r" periodId="p1" onPeriodChange={noop} onBack={noop} />,
    { period: { id: "p1", periodStart: FROM, periodEnd: TO }, vehicles: [] },
  ],
  [
    "vehicle-year",
    <VehicleYearReportScreen key="r" {...window_} />,
    { from: FROM, to: TO, vehicles: [], overheadsMinor: "0" },
  ],
  ["trips", <TripRankingReportScreen key="r" onBack={noop} />, []],
  [
    "fuel-efficiency",
    <FuelEfficiencyReportScreen key="r" vehicleId="v1" {...window_} />,
    { vehicleId: "v1", points: [] },
  ],
  ["receivables", <ReceivablesReportScreen key="r" onBack={noop} />, []],
  [
    "ageing",
    <AgeingReportScreen key="r" asOfDate={TO} today={TO} onParamsChange={noop} onBack={noop} />,
    [],
  ],
  [
    "cash-position",
    <CashPositionReportScreen key="r" onBack={noop} />,
    { partners: [], depositsHeldMinor: "0", banked: [], driverAdvances: [] },
  ],
  ["distributable-cash", <DistributableCashReportScreen key="r" onBack={noop} />],
  [
    "lost-days",
    <LostDaysReportScreen key="r" {...window_} />,
    { byWeekday: [], byMonth: [], byReason: [] },
  ],
  ["goodwill", <GoodwillReportScreen key="r" {...window_} />, { totalMinor: "0", byType: [] }],
  ["utilisation", <UtilisationReportScreen key="r" vehicleId="v1" {...window_} />],
];

/** Answers the pickers' own reads, and the report's with whatever is given. */
function answering(report: () => Promise<unknown>) {
  return vi.fn((path: string) => {
    if (path === "/api/vehicle") return Promise.resolve([{ id: "v1", registration: "NB-1234" }]);
    if (path === "/api/accounting-period") return Promise.resolve([]);
    return report();
  }) as never;
}

function expectNothingToTake() {
  expect(screen.queryByRole("button", { name: "Download CSV" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Print" })).not.toBeInTheDocument();
  act(() => void window.dispatchEvent(new Event("beforeprint")));
  expect(document.querySelector(".print-area")).toBeNull();
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each(REPORTS)("%s hands nothing over", (_name, report) => {
  test("while it is loading", async () => {
    layOutAt(1000);
    renderWithProviders(report, { get: answering(() => new Promise(noop)) });
    expect((await screen.findAllByText(/^Loading/)).length).toBeGreaterThan(0);
    expectNothingToTake();
  });

  test("when the read was refused", async () => {
    layOutAt(1000);
    const refused = () => Promise.reject(new ApiError(403, "FORBIDDEN_CAPABILITY", "No", "r1"));
    renderWithProviders(report, { get: answering(refused) });
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expectNothingToTake();
  });
});

test.each(REPORTS.filter(([, , empty]) => empty !== undefined))(
  "%s hands nothing over when nothing is listed",
  async (_name, report, empty) => {
    layOutAt(1000);
    renderWithProviders(report, { get: answering(() => Promise.resolve(empty)) });
    expect((await screen.findAllByText(/^(No|Nothing) /)).length).toBeGreaterThan(0);
    expectNothingToTake();
  },
);

const OWED = [
  {
    partyType: "customer",
    partyId: "c1",
    partyName: "Lanka Tours",
    outstandingMinor: "100",
    oldestDueOn: "2026-11-02",
  },
];
const VEHICLE = {
  vehicleId: "v1",
  registration: "NB-1234",
  earnedMinor: "100",
  costsMinor: "0",
  profitMinor: "100",
  noEntriesYet: false,
  ownerShares: [],
};
const LOST = { driverId: "d1", driverName: "Sunil", lost: 1, ran: 1, leaseEligible: 2 };

/** For each report, an answer with something in it to hand over. */
const FULL: Record<string, unknown> = {
  "vehicle-month": {
    period: { id: "p1", periodStart: FROM, periodEnd: TO },
    vehicles: [VEHICLE],
  },
  "vehicle-year": { from: FROM, to: TO, vehicles: [VEHICLE], overheadsMinor: "0" },
  trips: [
    {
      id: "t1",
      vehicleId: "v1",
      registration: "NB-1234",
      agreedAmountMinor: "100",
      costsMinor: "0",
      driverFeeMinor: "0",
      profitMinor: "100",
      distanceKm: null,
      profitPerKmMinor: null,
    },
  ],
  "fuel-efficiency": {
    vehicleId: "v1",
    points: [{ spentOn: FROM, amountMinor: "100", litres: 1, kmPerLitre: null }],
  },
  receivables: OWED,
  ageing: [{ ...OWED[0], bucket: "current" }],
  "cash-position": {
    partners: [],
    depositsHeldMinor: "100",
    banked: [],
    driverAdvances: [],
  },
  "distributable-cash": {
    cashOnHandMinor: "100",
    depositsHeldMinor: "0",
    loanInstalmentsDueMinor: "0",
    distributableMinor: "100",
  },
  "lost-days": {
    byWeekday: [{ ...LOST, lostValueMinor: "100", weekday: 1 }],
    byMonth: [{ ...LOST, lostValueMinor: "100", month: "2026-11" }],
    byReason: [],
  },
  goodwill: { totalMinor: "100", byType: [{ adjustmentType: "waiver", totalMinor: "100" }] },
  utilisation: {
    vehicleId: "v1",
    from: FROM,
    to: TO,
    earningDays: 1,
    idleDays: 0,
    offRoadDays: 0,
    totalDays: 1,
    revenuePerAvailableDayMinor: "100",
  },
};

test.each(REPORTS)(
  "%s takes its buttons and its page back when a later read fails",
  async (name, report) => {
    layOutAt(1000);
    let answer = () => Promise.resolve(FULL[name]);
    const { queryClient } = renderWithProviders(report, { get: answering(() => answer()) });
    expect(await screen.findByRole("button", { name: "Download CSV" })).toBeInTheDocument();
    answer = () => Promise.reject(new ApiError(500, "INTERNAL_ERROR", "No", "r1"));
    await act(() => queryClient.invalidateQueries({ queryKey: ["reports"] }));
    await waitFor(expectNothingToTake);
    // The figures stay (GAP-321): the app's own row says that they are old.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  },
);

const ME = { userId: "u1", businessId: "b1", role: "owner" } as const;

test.each([
  [767, 0],
  [768, 1],
])("at %ipx of content there are %i of each button", async (width, count) => {
  layOutAt(width);
  renderWithProviders(<ReceivablesReportScreen onBack={noop} />, {
    get: answering(() => Promise.resolve(OWED)),
  });
  expect(await screen.findByText("Lanka Tours")).toBeInTheDocument();
  expect(screen.queryAllByRole("button", { name: "Download CSV" })).toHaveLength(count);
  expect(screen.queryAllByRole("button", { name: "Print" })).toHaveLength(count);
});

test("the page is there only while it prints, however the browser says so", async () => {
  const media = mockMatchMedia();
  renderWithProviders(
    <ReceivablesReportScreen onBack={noop} />,
    { get: answering(() => Promise.resolve(OWED)) },
    undefined,
    ME,
  );
  await screen.findByText("Lanka Tours");
  const paper = () => document.querySelector(".print-area");
  expect(paper()).toBeNull();
  act(() => void window.dispatchEvent(new Event("beforeprint")));
  expect(paper()).toHaveTextContent("Lanka Tours");
  act(() => void window.dispatchEvent(new Event("afterprint")));
  expect(paper()).toBeNull();
  media.change("print");
  expect(paper()).toHaveTextContent("Lanka Tours");
  media.change();
  expect(paper()).toBeNull();
});

test("M-28: with no connection the page can still be printed, and says that its figures are old", async () => {
  mockMatchMedia();
  const { queryClient } = renderWithProviders(
    <ReceivablesReportScreen onBack={noop} />,
    { get: answering(() => Promise.resolve(OWED)) },
    undefined,
    ME,
  );
  await screen.findByText("Lanka Tours");
  const page = () => {
    act(() => void window.dispatchEvent(new Event("beforeprint")));
    const words = document.querySelector(".print-area")?.textContent;
    act(() => void window.dispatchEvent(new Event("afterprint")));
    return words;
  };
  expect(page()).not.toContain("may have changed");
  onlineManager.setOnline(false);
  try {
    await act(async () => {
      void queryClient.refetchQueries();
      await Promise.resolve();
    });
    // Not in a `waitFor`: printing changes the page, which would call it again.
    expect(page()).toMatch(/No connection\. What is shown was read on .* and may have changed\./);
  } finally {
    onlineManager.setOnline(true);
  }
});

/** The four with no dates of their own, which are as of the day they were read. */
const AS_READ = ["trips", "receivables", "cash-position", "distributable-cash"];

test.each(REPORTS)("%s says when it was read, drawn again the next day", async (name, report) => {
  layOutAt(1000);
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-30T18:00:00Z") });
  const { rerender } = renderWithProviders(
    report,
    { get: answering(() => Promise.resolve(FULL[name])) },
    undefined,
    ME,
  );
  await screen.findByRole("button", { name: "Download CSV" });
  vi.setSystemTime(new Date("2026-12-01T01:40:00Z"));
  // A copy: React skips drawing an element it has already drawn.
  rerender(cloneElement(report));
  act(() => void window.dispatchEvent(new Event("beforeprint")));
  const paper = document.querySelector(".print-area");
  expect(paper).toHaveTextContent("Figures read on 30 Nov 2026, 23:30");
  expect(paper).toHaveTextContent("Printed on 1 Dec 2026, 07:10");
  if (AS_READ.includes(name)) {
    expect(paper).toHaveTextContent("As of 30 Nov 2026");
    expect(document.title).toMatch(/-2026-11-30$/);
  }
});

describe("the tab's title, which Save as PDF offers as a name", () => {
  const print = (event: "beforeprint" | "afterprint") =>
    act(() => void window.dispatchEvent(new Event(event)));

  async function printing() {
    document.title = "FleetSettle";
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-30T20:00:00Z"));
    const rendered = renderWithProviders(
      <ReceivablesReportScreen onBack={noop} />,
      { get: answering(() => Promise.resolve(OWED)) },
      undefined,
      ME,
    );
    await screen.findByText("Lanka Tours");
    print("beforeprint");
    expect(document.title).toBe("fleetsettle-who-owes-us-2026-12-01");
    return rendered;
  }

  // A browser sends `afterprint` when its dialog closes, whether it printed or was cancelled.
  test("comes back when the dialog closes, and again the second time", async () => {
    await printing();
    print("afterprint");
    expect(document.title).toBe("FleetSettle");
    print("beforeprint");
    expect(document.title).toBe("fleetsettle-who-owes-us-2026-12-01");
    print("afterprint");
    expect(document.title).toBe("FleetSettle");
  });

  test("comes back if the report goes while the dialog is open", async () => {
    const { unmount } = await printing();
    unmount();
    expect(document.title).toBe("FleetSettle");
  });
});
