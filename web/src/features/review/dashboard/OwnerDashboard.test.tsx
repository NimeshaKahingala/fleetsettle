import { add, asBusinessDate, format, parse, ZERO } from "@fleetsettle/shared";
import type {
  AccountingPeriodListRow,
  LateFactLine,
  MeResponse,
} from "@fleetsettle/shared/schemas";
import { focusManager } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  AGEING,
  CASH,
  LOST_DAYS,
  monthReport,
  PERIODS,
  RECEIVABLES,
  TAKE_OUT,
  YEAR,
} from "../../../../e2e/support/dashboardFigures.js";
import { ApiError } from "../../../lib/api.js";
import { WIDE_QUERY } from "../../../lib/useIsWide.js";
import { mockMatchMedia } from "../../../test/mockMatchMedia.js";
import { renderWithProviders } from "../../../test/renderWithProviders.js";
import { AgeingReportScreen } from "../../reports/AgeingReportScreen.js";
import { CashPositionReportScreen } from "../../reports/CashPositionReportScreen.js";
import { DistributableCashReportScreen } from "../../reports/DistributableCashReportScreen.js";
import { LostDaysReportScreen } from "../../reports/LostDaysReportScreen.js";
import { ReceivablesReportScreen } from "../../reports/ReceivablesReportScreen.js";
import { VehicleMonthReportScreen } from "../../reports/VehicleMonthReportScreen.js";
import { VehicleYearReportScreen } from "../../reports/VehicleYearReportScreen.js";
import { ReviewThisMonthScreen } from "../ReviewThisMonthScreen.js";
import { OwnerDashboard } from "./OwnerDashboard.js";

const periods = PERIODS as AccountingPeriodListRow[];
const today = asBusinessDate("2026-12-26");
const FROM = asBusinessDate("2026-07-01");
const TO = asBusinessDate("2026-12-31");

const NAMES = {
  "vehicle-year": "Profit by vehicle",
  "lost-days": "Lost days",
  receivables: "Who owes us",
  ageing: "Who is overdue, and by how long",
  "distributable-cash": "What can we safely take out",
  "cash-position": "Where is our cash",
} as const;
type Read = keyof typeof NAMES;

/** An answer per report, by name; a function is called, so it can reject or never settle. */
function api(answers: Partial<Record<Read | "vehicle-month", unknown>> = {}) {
  const usual: Record<string, unknown> = {
    "vehicle-month": (path: string) =>
      Promise.resolve(monthReport(path.split("periodId=")[1] ?? "")),
    "vehicle-year": { ...YEAR, from: FROM, to: TO },
    "lost-days": LOST_DAYS,
    receivables: RECEIVABLES,
    ageing: AGEING,
    "distributable-cash": TAKE_OUT,
    "cash-position": CASH,
    ...answers,
  };
  return vi.fn((path: string): Promise<unknown> => {
    if (path === "/api/accounting-period") return Promise.resolve(periods);
    const answer = usual[/reports\/([a-z-]+)/.exec(path)?.[1] ?? ""];
    if (typeof answer === "function") return (answer as (p: string) => Promise<unknown>)(path);
    return answer === undefined
      ? Promise.reject(new ApiError(404, "NOT_FOUND", "no", "r"))
      : Promise.resolve(answer);
  });
}

function open(
  answers: Parameters<typeof api>[0] = {},
  over: Partial<React.ComponentProps<typeof OwnerDashboard>> = {},
) {
  const get = api(answers);
  const props = {
    periods,
    months: 6 as const,
    onMonthsChange: vi.fn(),
    today,
    onOpenReport: vi.fn(),
    ...over,
  };
  const { queryClient } = renderWithProviders(<OwnerDashboard {...props} />, {
    get: get as never,
  });
  return { get, queryClient, ...props };
}

const panel = (name: string) => screen.getByRole("region", { name });
/** What `el` says, in reading order. Text nodes are read apart, or "Rs 0" beside "61 days" is Rs 061. */
function textOf(el: Element): string {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const texts: string[] = [];
  while (walker.nextNode() !== null) texts.push(walker.currentNode.textContent ?? "");
  return texts.join(" ").replace(/\s+/g, " ").replaceAll(".00", "");
}
/** Every amount printed in `el`, whatever stands beside it. */
function amountsIn(el: Element): Set<string> {
  return new Set(textOf(el).match(/Rs −?\d[\d,]*(?<!,)(\.\d\d)?/g));
}
const month = (name: string) =>
  within(panel("Profit by month")).findByRole("row", { name: new RegExp(name) });

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(Object.entries(NAMES) as [Read, string][])("the %s panel", (read, name) => {
  test("says it is loading, with no figure", async () => {
    open({ [read]: () => new Promise(() => undefined) });
    await month("November 2026");
    expect(within(panel(name)).getByText("Loading…")).toBeInTheDocument();
    expect(panel(name)).not.toHaveTextContent("Rs");
  });

  test("says it failed, shows no figure, and tries again without touching the others", async () => {
    const answer = vi.fn(() => Promise.reject(new ApiError(500, "INTERNAL_ERROR", "no", "r")));
    const { get } = open({ [read]: answer });
    const again = await within(panel(name)).findByRole("button", { name: "Try again" });
    expect(panel(name)).not.toHaveTextContent("Rs");
    expect(panel(name)).not.toHaveTextContent("—");
    expect(await month("November 2026")).toHaveTextContent("Rs 197,800");
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
    const before = get.mock.calls.length;
    await userEvent.click(again);
    await waitFor(() => expect(answer).toHaveBeenCalledTimes(2));
    expect(get.mock.calls.length).toBe(before + 1);
  });
});

test.each([
  ["receivables", [], "No one owes us anything."],
  ["ageing", [], "No one is overdue."],
  [
    "lost-days",
    { byWeekday: [], byMonth: [], byReason: [] },
    "No daily-lease days recorded as run or lost in these months.",
  ],
] as const)("an empty %s says so in words, not as Rs 0", async (read, answer, words) => {
  open({ [read]: answer });
  expect(await within(panel(NAMES[read])).findByText(words)).toBeInTheDocument();
  expect(panel(NAMES[read])).not.toHaveTextContent("Rs");
});

test("what can be taken out is not available, never Rs 0, when a loan has no instalment", async () => {
  open({
    "distributable-cash": { ...TAKE_OUT, loanInstalmentsDueMinor: null, distributableMinor: null },
  });
  const reason = "Not available: a loan has no monthly instalment set";
  expect(
    await within(panel("What can we safely take out")).findAllByLabelText(reason),
  ).toHaveLength(2);
  expect(amountsIn(panel("What can we safely take out"))).toEqual(
    new Set(["Rs 562,500", "Rs 50,000"]),
  );
});

test("with no vehicle listed the totals say no vehicles, in the report's words", async () => {
  open({
    "vehicle-month": (path: string) =>
      Promise.resolve({ ...monthReport(path.split("periodId=")[1] ?? ""), vehicles: [] }),
    "vehicle-year": { from: FROM, to: TO, vehicles: [], overheadsMinor: "0" },
  });
  const reason = "Not available: no vehicles";
  expect(within(await month("July 2026")).getAllByLabelText(reason)).toHaveLength(3);
  expect(await within(panel("Profit by vehicle")).findByLabelText(reason)).toBeInTheDocument();
  expect(screen.queryByText("no entries yet")).not.toBeInTheDocument();
});

test("with no entries for any vehicle the year has no total", async () => {
  open({
    "vehicle-year": {
      ...YEAR,
      from: FROM,
      to: TO,
      vehicles: YEAR.vehicles.map((v) => ({
        ...v,
        earnedMinor: "0",
        costsMinor: "0",
        profitMinor: "0",
        noEntriesYet: true,
      })),
      overheadsMinor: "0",
    },
  });
  const year = panel("Profit by vehicle");
  expect(await within(year).findAllByLabelText("Not available: no entries yet")).toHaveLength(4);
  // Overheads are known, and there were none.
  expect(amountsIn(year)).toEqual(new Set(["Rs 0"]));
});

describe("the months", () => {
  test("the open one is marked as still open, and closed ones are not", async () => {
    open();
    expect(await month("December 2026")).toHaveTextContent("still open");
    expect(await month("November 2026")).not.toHaveTextContent("still open");
    expect((await month("December 2026")).innerHTML).toContain("repeating-linear-gradient");
    expect((await month("November 2026")).innerHTML).not.toContain("repeating-linear-gradient");
    expect(panel("Profit by vehicle")).toHaveTextContent("Includes December 2026, still open.");
  });

  test("a car that joined in September is not in the fleet before, and its Rs 0 in October is real", async () => {
    open();
    expect(await month("August 2026")).toHaveTextContent("not in the fleet yet");
    expect(await month("October 2026")).toHaveTextContent(/Rs 0$/);
    expect(await month("September 2026")).toHaveTextContent("loss Rs −16,200");
  });

  test("one that fails in the middle leaves the rest, and only it is asked for again", async () => {
    let broken = true;
    const { get } = open({
      "vehicle-month": (path: string) =>
        broken && path.endsWith("p-2026-10")
          ? Promise.reject(new ApiError(500, "INTERNAL_ERROR", "no", "r"))
          : Promise.resolve(monthReport(path.split("periodId=")[1] ?? "")),
    });
    const trend = panel("Profit by month");
    expect(await within(trend).findByText(/loading October 2026/)).toBeInTheDocument();
    expect(await month("October 2026")).toHaveTextContent("Couldn’t be loaded");
    expect(await month("October 2026")).not.toHaveTextContent("Rs");
    expect(await month("September 2026")).toHaveTextContent("Rs 242,000");
    broken = false;
    const before = get.mock.calls.length;
    await userEvent.click(within(trend).getByRole("button", { name: "Try again" }));
    await waitFor(async () => expect(await month("October 2026")).toHaveTextContent("Rs 174,000"));
    expect(get.mock.calls.slice(before)).toEqual([
      ["/api/reports/vehicle-month?periodId=p-2026-10"],
    ]);
  });

  test("late entries are said to be allowed for", async () => {
    open();
    expect(await month("October 2026")).toHaveTextContent("has late entries");
    expect(screen.getByText(/The figures above already allow for the late entries/)).toBeVisible();
  });
});

describe("why the months and the year can come to different amounts", () => {
  const BASES =
    /counts each entry on its own date\. Apart from money from an insurer, Profit by month.* so the two can add up to different amounts/;
  const BEFORE = /late entries from before July 2026 ?, which are not counted here/;
  const ENDED =
    /December 2026 has ended but is still open\. Entries dated after 31 Dec 2026 ?, apart from money from an insurer, are counted in that month above, and not here/;
  const notes = async (
    late: LateFactLine[],
    on: string,
    earnedMore = 0n,
  ): Promise<{ year: string; lead: string }> => {
    open(
      {
        "vehicle-month": (path: string) => {
          const report = monthReport(path.split("periodId=")[1] ?? "");
          const last = report.period.id === "p-2026-12";
          return Promise.resolve({
            ...report,
            vehicles: report.vehicles.map((v) => ({
              ...v,
              lateFacts: last && v.vehicleId === "v1" ? late : [],
              ...(last && v.vehicleId === "v1"
                ? {
                    earnedMinor: (BigInt(v.earnedMinor) + earnedMore).toString(),
                    profitMinor: (BigInt(v.profitMinor) + earnedMore).toString(),
                  }
                : {}),
            })),
          });
        },
      },
      { today: asBusinessDate(on) },
    );
    await month("December 2026");
    await waitFor(() => expect(panel("Profit by vehicle")).toHaveTextContent("Rs 788,900"));
    return {
      year: textOf(panel("Profit by vehicle")),
      lead: textOf(await month("December 2026")),
    };
  };
  const line = (amountMinor: string, kind: "entry" | "waiver"): LateFactLine => ({
    id: "l1",
    line: kind,
    label: "Mileage excess",
    amountMinor,
    sign: "earned",
    belongsToPeriodStart: "2026-05-01",
  });

  test("always says they can, and nothing more when nothing more is known", async () => {
    const { year } = await notes([], "2026-12-31");
    expect(year).toMatch(BASES);
    expect(year).not.toMatch(BEFORE);
    expect(year).not.toMatch(/has ended/);
  });

  test("on 5 January with December still open, says where January's entries are", async () => {
    const { year, lead } = await notes([], "2027-01-05", 2000000n);
    expect(lead).toContain("Rs 268,000");
    expect(year).toMatch(BASES);
    expect(year).toMatch(ENDED);
    expect(year).not.toMatch(BEFORE);
  });

  test("names late entries from before the span", async () => {
    const { year } = await notes([line("34000", "entry")], "2026-12-26", 34000n);
    expect(year).toMatch(BASES);
    expect(year).toMatch(BEFORE);
  });

  test("a late charge waived in full is not given as a cause, and nothing claims a difference", async () => {
    const { year } = await notes([line("34000", "entry"), line("-34000", "waiver")], "2026-12-26");
    expect(year).toMatch(BASES);
    expect(year).not.toMatch(BEFORE);
    expect(year).not.toMatch(/add up to a different/);
  });
});

describe("the span", () => {
  test("twelve months of fourteen, chosen through the address", async () => {
    const { onMonthsChange } = open();
    await userEvent.click(screen.getByRole("button", { name: "12 months" }));
    expect(onMonthsChange).toHaveBeenCalledWith(12);
  });

  test("a business of eight months is offered all eight, and one of three has nothing to choose", async () => {
    open({}, { periods: periods.slice(0, 8), months: 12 });
    expect(screen.getByRole("button", { name: "All 8 months" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await month("May 2026");
    expect(within(panel("Profit by month")).getAllByRole("row")).toHaveLength(2 + 8);
  });

  test("three months", async () => {
    open({}, { periods: periods.slice(0, 3) });
    await month("October 2026");
    expect(screen.queryByRole("group", { name: "Months shown" })).not.toBeInTheDocument();
    expect(screen.getByText("Every month so far")).toBeInTheDocument();
  });

  test("no month at all still leaves what is owed and the cash", async () => {
    const { get } = open({}, { periods: [] });
    expect(await screen.findByText("Rs 416,500")).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(4);
  });
});

/** Each figure beside its own words: the comparison below looks at amounts alone. */
test.each<[string, string[]]>([
  [
    "Profit by vehicle",
    [
      "All vehicles Rs 788,900 Earned Rs 1,245,000 , spent Rs 456,100",
      "NB-1234 Rs 603,500 KL-4521 Rs 185,400 KP-8890",
      "Overheads (no vehicle) Not taken off the profit above Rs 56,400",
    ],
  ],
  [
    "Lost days",
    ["Unnamed driver 9 / 21 Rs 67,500", "Sunil Fernando 7 / 107 Rs 52,500", "Breakdown 7"],
  ],
  [
    "Who owes us",
    [
      "6 owe us Rs 181,000.50",
      "Nimal Perera Customer · oldest due 12 Nov 2026 Rs 120,000",
      "Lanka Tours Customer · oldest due 30 Sept 2026 Rs 45,000.50",
      "Sunil Fernando Driver · oldest due 2 Aug 2026 Rs 9,000",
    ],
  ],
  [
    "Who is overdue, and by how long",
    [
      "Overdue Rs 162,000 Current Rs 19,000.50 1–30 days Rs 120,000 31–60 days Rs 0 61–90 days Rs 33,000 Over 90 days Rs 9,000",
    ],
  ],
  [
    "What can we safely take out",
    [
      "Safe to take out Rs 416,500 Cash on hand and in bank Rs 562,500 Less held as deposits Rs 50,000 Less loan instalments due Rs 96,000",
    ],
  ],
  [
    "Where is our cash",
    [
      "Nimal Held Rs 38,500 Ruwan Held Rs 124,000 Commercial Bank In this account Rs 450,000 Sunil Fernando With this driver, as an advance Rs 7,500 Held as deposits Not ours: to be given back Rs 50,000",
    ],
  ],
])("in %s every figure stands beside its own words", async (name, sayings) => {
  open();
  await waitFor(() => expect(amountsIn(panel(name)).size).toBeGreaterThan(1));
  for (const saying of sayings) expect(textOf(panel(name))).toContain(saying);
});

describe("the columns", () => {
  /** One entry per month: how tall its bar is, "0" for a real zero, "gap" for no figure. */
  const columns = (chart: HTMLElement) =>
    [...chart.children].map((slot) => {
      if (slot.querySelector("[data-testid=month-gap]") !== null) return "gap";
      return slot.querySelector<HTMLElement>(".bg-chart-1")?.style.height ?? "0";
    });
  const charts = (name: string) => within(panel(name)).getAllByTestId("month-columns").map(columns);

  test("the charts share one scale, as the page says: the same line, and heights in proportion", async () => {
    open();
    await month("July 2026");
    await month("December 2026");
    const drawn = within(panel("Profit by month")).getAllByTestId("month-columns");
    const lines = drawn.map(
      (chart) => chart.querySelector<HTMLElement>(".bg-ink-faint")?.style.bottom,
    );
    expect(lines).toHaveLength(3);
    expect(new Set(lines).size).toBe(1);
    // November: Rs 197,800 in all, Rs 136,000 the bus and Rs 61,800 the car.
    const [fleet = 0, bus = 0, car = 0] = charts("Profit by month").map((chart) =>
      // eslint-disable-next-line no-restricted-syntax -- a bar's height in percent, not money
      Number(/[\d.]+/.exec(chart[4] ?? "")?.[0]),
    );
    expect(car).toBeGreaterThan(0);
    expect(bus / fleet).toBeCloseTo(136_000 / 197_800, 2);
    expect(car / fleet).toBeCloseTo(61_800 / 197_800, 2);
  });

  test("a month that could not be loaded is a gap in every chart, never a zero", async () => {
    open({
      "vehicle-month": (path: string) =>
        path.endsWith("p-2026-10")
          ? Promise.reject(new ApiError(500, "INTERNAL_ERROR", "no", "r"))
          : Promise.resolve(monthReport(path.split("periodId=")[1] ?? "")),
    });
    await within(panel("Profit by month")).findByText(/loading October 2026/);
    await month("September 2026");
    const drawn = charts("Profit by month");
    expect(drawn).toHaveLength(3);
    for (const chart of drawn) expect(chart[3]).toBe("gap");
    expect(drawn[0]?.filter((c) => c === "gap")).toHaveLength(1);
  });

  test("each month of lost days has its own count", async () => {
    open();
    const chart = await within(panel("Lost days")).findByTestId("month-columns");
    expect(textOf(chart)).toBe("3 Jul — Aug 8 Sep 5 Oct 0 Nov 0 Dec");
    expect(
      within(panel("Lost days"))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "July 2026: 3 days lost",
      "August 2026: no daily-lease day recorded as run or lost",
      "September 2026: 8 days lost",
      "October 2026: 5 days lost",
      "November 2026: 0 days lost",
      "December 2026: 0 days lost",
    ]);
  });
});

describe("coming back to the window", () => {
  const comeBack = () => {
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
  };
  const monthsAsked = (get: ReturnType<typeof api>) =>
    get.mock.calls.map(([path]) => path).filter((path) => path.includes("vehicle-month"));
  afterEach(() => {
    focusManager.setFocused(undefined);
  });

  test("asks again for the open month and none of the closed ones", async () => {
    const { get, queryClient } = open();
    await month("December 2026");
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    get.mockClear();
    comeBack();
    await waitFor(() => expect(monthsAsked(get)).toHaveLength(1));
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(monthsAsked(get)).toEqual(["/api/reports/vehicle-month?periodId=p-2026-12"]);
  });
});

/** The report behind each panel, and the figures that are a column added up rather than printed there. */
const SOURCES: [string, React.ReactElement, string[]][] = [
  [
    "Profit by vehicle",
    <VehicleYearReportScreen
      key="y"
      from={FROM}
      to={TO}
      today={today}
      onParamsChange={() => undefined}
      onBack={() => undefined}
    />,
    [],
  ],
  [
    "Lost days",
    <LostDaysReportScreen
      key="l"
      from={FROM}
      to={TO}
      today={today}
      onParamsChange={() => undefined}
      onBack={() => undefined}
    />,
    [],
  ],
  ["Who owes us", <ReceivablesReportScreen key="r" onBack={() => undefined} />, ["Rs 181,000.50"]],
  [
    "Who is overdue, and by how long",
    <AgeingReportScreen
      key="a"
      asOfDate={today}
      today={today}
      onParamsChange={() => undefined}
      onBack={() => undefined}
    />,
    ["Rs 162,000", "Rs 19,000.50", "Rs 33,000", "Rs 0"],
  ],
  [
    "What can we safely take out",
    <DistributableCashReportScreen key="d" onBack={() => undefined} />,
    [],
  ],
  ["Where is our cash", <CashPositionReportScreen key="c" onBack={() => undefined} />, []],
];

test.each(SOURCES)(
  "every figure in %s is one its report prints, or a column of it added up",
  async (name, report, sums) => {
    open();
    await waitFor(() => expect(amountsIn(panel(name)).size).toBeGreaterThan(1));
    const shown = amountsIn(panel(name));

    const { container } = renderWithProviders(report, { get: api() as never });
    // Lost days opens on a chart of days, with its amounts in the table.
    await waitFor(() => expect(container).toHaveTextContent(/Rs|Table/));
    const printed = amountsIn(container);
    const table = within(container).queryByRole("button", { name: "Table" });
    if (table !== null) await userEvent.click(table);
    for (const amount of amountsIn(container)) printed.add(amount);

    expect(new Set([...shown].filter((amount) => !printed.has(amount)))).toEqual(new Set(sums));
  },
);

test("each month's row is what How was this month prints for it", async () => {
  open();
  for (const [name, id] of [
    ["December 2026", "p-2026-12"],
    ["September 2026", "p-2026-09"],
  ] as const) {
    const shown = amountsIn(await month(name));
    expect(shown.size).toBeGreaterThan(3);
    const { container, unmount } = renderWithProviders(
      <VehicleMonthReportScreen
        periodId={id}
        onPeriodChange={() => undefined}
        onBack={() => undefined}
      />,
      { get: api() as never },
    );
    await userEvent.click(await within(container).findByRole("button", { name: "Table" }));
    const printed = amountsIn(container);
    await userEvent.click(within(container).getByRole("button", { name: "Chart" }));
    for (const amount of amountsIn(container)) printed.add(amount);
    expect([...shown].filter((amount) => !printed.has(amount))).toEqual([]);
    unmount();
  }
});

test("a month's earned, spent and profit each stand under their own heading", async () => {
  open();
  const row = await month("November 2026");
  const headings = within(panel("Profit by month")).getAllByRole("columnheader");
  const money = headings.map((h) => h.textContent).filter((h) => /^(Earned|Spent|Profit)$/.test(h));
  expect(money).toEqual(["Earned", "Spent", "Profit"]);
  const { vehicles } = monthReport("p-2026-11");
  const total = (key: "earnedMinor" | "costsMinor" | "profitMinor") =>
    `Rs ${format(vehicles.reduce((sum, v) => add(sum, parse(v[key])), ZERO))}`;
  const amounts = within(row)
    .getAllByRole("cell")
    .map((cell) => cell.textContent)
    .filter((text) => text.startsWith("Rs"));
  expect(amounts.slice(0, 3)).toEqual([
    total("earnedMinor"),
    total("costsMinor"),
    total("profitMinor"),
  ]);
});

test("an amount too large for a number is printed to the last cent", async () => {
  const huge = "900719925474099301";
  const exact = "Rs 9,007,199,254,740,993.01";
  const raise = <T,>(body: T): T =>
    JSON.parse(
      JSON.stringify(body, (key, value: unknown) => (key.endsWith("Minor") ? huge : value)),
    ) as T;
  open({
    "vehicle-month": (path: string) =>
      Promise.resolve(raise(monthReport(path.split("periodId=")[1] ?? ""))),
    "vehicle-year": raise({ ...YEAR, from: FROM, to: TO, vehicles: YEAR.vehicles.slice(0, 1) }),
    "lost-days": raise({ ...LOST_DAYS, byWeekday: LOST_DAYS.byWeekday.slice(0, 1) }),
    receivables: raise(RECEIVABLES.slice(0, 1)),
    ageing: raise(AGEING.slice(1, 2)),
    "distributable-cash": raise(TAKE_OUT),
    "cash-position": raise(CASH),
  });
  await month("July 2026");
  for (const name of ["Profit by month", ...Object.values(NAMES)]) {
    await waitFor(() => expect(panel(name)).toHaveTextContent(exact));
  }
});

describe("on This month", () => {
  const show = (role: MeResponse["role"]) => {
    const get = api();
    renderWithProviders(
      <ReviewThisMonthScreen
        onSelectVehicle={() => undefined}
        onSelectMyMoney={() => undefined}
        dashboard={{ months: 6, onMonthsChange: vi.fn(), today, onOpenReport: vi.fn() }}
      />,
      { get: get as never },
      undefined,
      { userId: "u1", businessId: "b1", role },
    );
    return get;
  };
  const asked = (get: ReturnType<typeof api>) => get.mock.calls.map(([path]) => path);

  test.each(["owner", "owner_manager"] as const)("an %s has it from lg", async (role) => {
    mockMatchMedia(WIDE_QUERY);
    show(role);
    expect(await screen.findByRole("heading", { name: "Over time" })).toBeInTheDocument();
    expect(await month("July 2026")).toHaveTextContent("Rs 168,000");
  });

  test.each([
    ["owner", []],
    ["manager", [WIDE_QUERY]],
  ] as const)("an %s with %j matching has none of it, and asks for none", async (role, wide) => {
    mockMatchMedia(...wide);
    const get = show(role);
    expect(await screen.findByText("NB-1234")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Over time" })).not.toBeInTheDocument();
    expect(asked(get).filter((p) => /year|lost|receiv|ageing|cash/.test(p))).toEqual([]);
    expect(asked(get).filter((p) => p.includes("vehicle-month"))).toHaveLength(2);
  });
});

test("M-28: a month that worked once and cannot be read again keeps its figures", async () => {
  let down = false;
  const { queryClient } = open({
    "vehicle-month": (path: string) =>
      down
        ? Promise.reject(new TypeError("Failed to fetch"))
        : Promise.resolve(monthReport(path.split("periodId=")[1] ?? "")),
  });
  expect(await month("November 2026")).toHaveTextContent("Rs 197,800");
  down = true;
  await act(() => queryClient.refetchQueries({ queryKey: ["reports", "vehicle-month"] }));
  expect(await month("November 2026")).toHaveTextContent("Rs 197,800");
  expect(within(panel("Profit by month")).queryByRole("button", { name: "Try again" })).toBeNull();
});
