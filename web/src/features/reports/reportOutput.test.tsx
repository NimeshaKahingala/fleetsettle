import { asBusinessDate } from "@fleetsettle/shared";
import { act, screen } from "@testing-library/react";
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
  ["cash-position", <CashPositionReportScreen key="r" onBack={noop} />],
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

afterEach(() => vi.restoreAllMocks());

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
