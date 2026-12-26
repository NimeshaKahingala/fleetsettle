import { add, asBusinessDate, format, parse, ZERO } from "@fleetsettle/shared";
import type { AccountingPeriodListRow, MeResponse } from "@fleetsettle/shared/schemas";
import { screen, waitFor, within } from "@testing-library/react";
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
  renderWithProviders(<OwnerDashboard {...props} />, { get: get as never });
  return { get, ...props };
}

const panel = (name: string) => screen.getByRole("region", { name });
/** Every amount printed in `el`. Text nodes are read apart, or "Rs 0" beside "61 days" is Rs 061. */
function amountsIn(el: Element): Set<string> {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const texts: string[] = [];
  while (walker.nextNode() !== null) texts.push(walker.currentNode.textContent ?? "");
  const text = texts.join(" ").replace(/\s+/g, " ").replaceAll(".00", "");
  return new Set(text.match(/Rs −?\d[\d,]*(?<!,)(\.\d\d)?/g));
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
    "No daily-lease days in these months.",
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

  test("late entries are said to be allowed for, and to make the year differ when they are older than it", async () => {
    open();
    expect(await month("October 2026")).toHaveTextContent("has late entries");
    expect(screen.getByText(/The figures above already allow for the late entries/)).toBeVisible();
    expect(await screen.findByText(/late entries from before July 2026/)).toBeInTheDocument();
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
