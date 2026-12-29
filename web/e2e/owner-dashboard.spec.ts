import { expect, test, type Page } from "@playwright/test";
import { monthReport, PERIODS } from "./support/dashboardFigures.js";
import { mockDashboardReads } from "./support/dashboardMocks.js";
import { mockJson, mockOperateDashboardEndpoints } from "./support/mocks.js";
import { mockReviewEndpoints } from "./support/reviewMocks.js";

/** M-52 / GAP-261: the owner's dashboard. What it asks for, where it shows and where it leads are only provable in a browser. */

const DESKTOP = { width: 1280, height: 800 };
const SIX = "from=2026-07-01&to=2026-12-31";

type Role = "owner" | "owner_manager" | "manager" | "driver";

/** Everything asked for, as sent. */
async function mockFor(page: Page, role: Role = "owner"): Promise<string[]> {
  await mockOperateDashboardEndpoints(page);
  await mockReviewEndpoints(page);
  await mockJson(page, "**/api/me", 200, { userId: "u1", businessId: "b1", role });
  await mockJson(page, "**/api/session", 200, {
    userId: "u1",
    isPlatformAdmin: false,
    businesses: [{ businessId: "b1", name: "Test Fleet", role }],
    pendingRequest: null,
    hadMembership: true,
  });
  await mockJson(page, "**/api/accounting-period", 200, PERIODS);
  await page.route("**/api/reports/overheads?**", (route) =>
    route.fulfill({ json: { totalMinor: "940000" } }),
  );
  await page.route("**/api/reports/vehicle-month?**", (route) =>
    route.fulfill({
      json: monthReport(new URL(route.request().url()).searchParams.get("periodId") ?? ""),
    }),
  );
  await mockDashboardReads(page);
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname, search } = new URL(request.url());
    if (pathname.startsWith("/api/")) asked.push(pathname + search);
  });
  return asked;
}

const region = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const months = (page: Page) => region(page, "Profit by month").getByRole("row");

/** The last panel to have figures, so everything above it is laid out. */
async function expectLoaded(page: Page) {
  await expect(region(page, "Profit by month").getByText("Rs 199,800")).toBeVisible();
  await expect(region(page, "Profit by vehicle").getByText("Rs 788,900")).toBeVisible();
  await expect(region(page, "Lost days").getByText("16 of 128 days")).toBeVisible();
  await expect(region(page, "Who owes us").getByText("Rs 181,000.50")).toBeVisible();
  await expect(
    region(page, "Who is overdue, and by how long").getByText("Rs 162,000", { exact: true }),
  ).toBeVisible();
  await expect(region(page, "What can we safely take out").getByText("Rs 416,500")).toBeVisible();
  await expect(region(page, "Where is our cash").getByText("Rs 450,000")).toBeVisible();
}

for (const width of [1024, 1280, 1440]) {
  test(`at ${width.toString()}px every panel has its figures and nothing scrolls sideways`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockFor(page);
    await page.goto("/review?months=12");
    await expectLoaded(page);
    await expect(months(page)).toHaveCount(2 + 12);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const overflow = (selector: string) =>
      page.locator(selector).evaluateAll((els) => els.map((el) => el.scrollWidth - el.clientWidth));
    expect(await overflow("header + div")).toEqual([0]);
    expect(await overflow("section table")).toEqual([0, 0]);
    expect(await overflow("section .overflow-x-auto")).toEqual([0]);
  });
}

test("a missing month is a dash, a real zero is a 0, and a loss hangs below the line", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await mockFor(page);
  await page.goto("/review");
  await expectLoaded(page);
  const charts = region(page, "Profit by month").getByTestId("month-columns");
  // All vehicles, the bus and the car that joined in September. The unused car has none.
  await expect(charts).toHaveCount(3);
  const car = charts.nth(2);
  await expect(car.getByTestId("month-gap")).toHaveText(["—", "—"]);
  await expect(car.getByTestId("month-column")).toHaveCount(4);
  await expect(car.getByTestId("month-column").nth(1)).toHaveText("0");

  const bus = charts.nth(1).getByTestId("month-column");
  const box = async (i: number) => {
    const found = await bus.nth(i).locator("span").first().boundingBox();
    if (found === null) throw new Error("expected a column");
    return found;
  };
  const [august, september] = [await box(1), await box(2)];
  // August stands on the line that September's loss hangs from.
  expect(september.y).toBeCloseTo(august.y + august.height, 0);
});

test("the span is in the address, survives a reload, and is not a step Back goes through", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await mockFor(page);
  await page.goto("/review/money");
  await page.getByRole("button", { name: "This month" }).click();
  await expectLoaded(page);
  await expect(months(page)).toHaveCount(2 + 6);

  await page.getByRole("button", { name: "12 months" }).click();
  await expect(page).toHaveURL(/\/review\?months=12$/);
  await expect(months(page)).toHaveCount(2 + 12);
  await page.reload();
  await expect(page.getByRole("button", { name: "12 months" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(months(page)).toHaveCount(2 + 12);
  await page.goBack();
  await expect(page).toHaveURL(/\/review\/money$/);

  await page.goto("/review?months=7");
  await expect(months(page)).toHaveCount(2 + 6);
});

const monthAsks = (count: number) =>
  PERIODS.slice(0, count).map((p) => `/api/reports/vehicle-month?periodId=${p.id}`);

test("it asks once for each month and each report, and twelve months ask only for what is new", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  const asked = await mockFor(page);
  await page.goto("/review");
  await expectLoaded(page);
  await page.waitForLoadState("networkidle");
  const ageing = asked.filter((path) => /ageing\?asOfDate=\d{4}-\d\d-\d\d$/.test(path));
  expect(ageing).toHaveLength(1);
  expect([...asked].sort()).toEqual(
    [
      "/api/session",
      "/api/accounting-period",
      "/api/home/paperwork-warnings",
      "/api/partner/u1",
      ...PERIODS.slice(0, 2).map((p) => `/api/reports/overheads?periodId=${p.id}`),
      ...monthAsks(6),
      `/api/reports/vehicle-year?${SIX}`,
      `/api/reports/lost-days?${SIX}`,
      "/api/reports/receivables",
      "/api/reports/distributable-cash",
      "/api/reports/cash-position",
      ...ageing,
    ].sort(),
  );

  asked.length = 0;
  await page.getByRole("button", { name: "12 months" }).click();
  await expect(months(page)).toHaveCount(2 + 12);
  await expect(region(page, "Profit by month").getByText("Loading…")).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  expect([...asked].sort()).toEqual(
    [
      ...monthAsks(12).slice(6),
      "/api/reports/vehicle-year?from=2026-01-01&to=2026-12-31",
      "/api/reports/lost-days?from=2026-01-01&to=2026-12-31",
    ].sort(),
  );
});

/** Panel, the address it must lead to, and figures that must be on both sides of the link. */
const LINKS: { panel: string; report: string; address: RegExp; figures: string[] }[] = [
  {
    panel: "Profit by month",
    report: "How was this month",
    address: /\/reports\/vehicle-month\?periodId=p-2026-12$/,
    figures: ["Rs 248,000", "Rs 48,200", "Rs 199,800", "Rs 138,000", "Rs 61,800"],
  },
  {
    panel: "Profit by vehicle",
    report: "How was the year",
    address: new RegExp(`/reports/vehicle-year\\?${SIX}$`),
    figures: ["Rs 788,900", "Rs 1,245,000", "Rs 456,100", "Rs 603,500", "Rs 185,400", "Rs 56,400"],
  },
  {
    panel: "Lost days",
    report: "Lost days",
    address: new RegExp(`/reports/lost-days\\?${SIX}$`),
    figures: ["9 / 21", "Rs 67,500", "7 / 107", "Rs 52,500"],
  },
  {
    panel: "Who owes us",
    report: "Who owes us",
    address: /\/reports\/receivables$/,
    figures: ["Rs 120,000", "Rs 45,000.50", "Rs 9,000", "Rs 3,000", "Rs 2,500"],
  },
  {
    panel: "Who is overdue, and by how long",
    report: "Who is overdue, and by how long",
    address: /\/reports\/ageing\?asOfDate=\d{4}-\d\d-\d\d$/,
    figures: ["Rs 120,000", "Rs 9,000"],
  },
  {
    panel: "What can we safely take out",
    report: "What can we safely take out",
    address: /\/reports\/distributable-cash$/,
    figures: ["Rs 416,500", "Rs 562,500", "Rs 50,000", "Rs 96,000"],
  },
  {
    panel: "Where is our cash",
    report: "Where is our cash",
    address: /\/reports\/cash-position$/,
    figures: ["Rs 38,500", "Rs 124,000", "Rs 450,000", "Rs 7,500", "Rs 50,000"],
  },
];

for (const { panel, report, address, figures } of LINKS) {
  test(`${panel} leads to its report, for the same dates, with the same figures`, async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await mockFor(page);
    await page.goto("/review");
    await expectLoaded(page);
    const text = async (locator: ReturnType<Page["locator"]>) =>
      (await locator.innerText()).replaceAll(".00", "");
    const shown = await text(region(page, panel));
    for (const figure of figures) expect(shown).toContain(figure);

    await region(page, panel)
      .getByRole("button", { name: `Open report: ${report}` })
      .click();
    await expect(page).toHaveURL(address);
    await expect(page.getByRole("heading", { name: report, level: 1 })).toBeVisible();
    for (const figure of figures) {
      await expect
        .poll(async () => text(page.locator("header + div")), { message: figure })
        .toContain(figure);
    }
    await page.goBack();
    await expect(page).toHaveURL(/\/review$/);
    await expectLoaded(page);
  });
}

for (const width of [1024, 1280, 1440]) {
  test(`at ${width.toString()}px the months' buttons are full size and 8px apart`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockFor(page);
    await page.goto("/review?months=12");
    await expectLoaded(page);
    const buttons = months(page).getByRole("button");
    await expect(buttons).toHaveCount(12);
    const boxes = await buttons.evaluateAll((all) =>
      all.map((b) => {
        const { top, bottom, width: across, height } = b.getBoundingClientRect();
        return { top, bottom, across, height };
      }),
    );
    boxes.forEach((box, i) => {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.across).toBeGreaterThanOrEqual(44);
      const above = boxes[i - 1];
      if (above !== undefined) expect(box.top - above.bottom).toBeGreaterThanOrEqual(8);
    });
  });
}

/** December's own answer, changed for the bus alone. The year's stays as it is. */
async function mockDecember(
  page: Page,
  change: { moreEarned: bigint; late: { amountMinor: string; line: "entry" | "waiver" }[] },
) {
  await page.route("**/api/reports/vehicle-month?periodId=p-2026-12", (route) => {
    const report = monthReport("p-2026-12");
    const more = (minor: string) => (BigInt(minor) + change.moreEarned).toString();
    return route.fulfill({
      json: {
        ...report,
        vehicles: report.vehicles.map((v) =>
          v.vehicleId === "v1"
            ? {
                ...v,
                earnedMinor: more(v.earnedMinor),
                profitMinor: more(v.profitMinor),
                lateFacts: change.late.map((line) => ({
                  ...line,
                  id: "late-1",
                  label: "Mileage excess",
                  sign: "earned",
                  belongsToPeriodStart: "2026-05-01",
                })),
              }
            : v,
        ),
      },
    });
  });
}
const CAN_DIFFER = /so the two can add up to different amounts/;

test("on 5 January with December still open, the year says where January's entries are", async ({
  page,
}) => {
  // Half past midnight in Colombo is still the 4th in UTC: the business's day is the one that counts.
  await page.clock.setFixedTime(new Date("2027-01-04T19:00:00Z"));
  await page.setViewportSize(DESKTOP);
  await mockFor(page);
  await mockDecember(page, { moreEarned: 2000000n, late: [] });
  await page.goto("/review");
  await expect(months(page).filter({ hasText: "December 2026" })).toContainText("Rs 219,800");
  const year = region(page, "Profit by vehicle");
  await expect(year).toContainText("Rs 788,900");
  await expect(year).toContainText(CAN_DIFFER);
  await expect(year).toContainText(
    "December 2026 has ended but is still open. Entries dated after 31 Dec 2026, apart from money from an insurer, are counted in that month above, and not here.",
  );
});

test("the last day of an open month is not after it, in the business's own time", async ({
  page,
}) => {
  // 23:00 on 31 December in Colombo.
  await page.clock.setFixedTime(new Date("2026-12-31T17:30:00Z"));
  await page.setViewportSize(DESKTOP);
  await mockFor(page);
  await page.goto("/review");
  await expectLoaded(page);
  const year = region(page, "Profit by vehicle");
  await expect(year).toContainText(CAN_DIFFER);
  await expect(year).not.toContainText("has ended");
});

test("a late charge waived in full is not given as a reason the two differ", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await mockFor(page);
  // October's own late repair would be a true reason; this is about December's pair alone.
  await page.route("**/api/reports/vehicle-month?periodId=p-2026-10", (route) => {
    const report = monthReport("p-2026-10");
    return route.fulfill({
      json: { ...report, vehicles: report.vehicles.map((v) => ({ ...v, lateFacts: [] })) },
    });
  });
  await mockDecember(page, {
    moreEarned: 0n,
    late: [
      { amountMinor: "34000", line: "entry" },
      { amountMinor: "-34000", line: "waiver" },
    ],
  });
  await page.goto("/review");
  await expectLoaded(page);
  await expect(months(page).filter({ hasText: "December 2026" })).toContainText("has late entries");
  await expect(months(page).filter({ hasText: "October 2026" })).toContainText("Rs 174,000");
  const year = region(page, "Profit by vehicle");
  await expect(year).toContainText(CAN_DIFFER);
  await expect(year).not.toContainText("late entries from before");
  await expect(year).not.toContainText("add up to a different");
});

/** August and December answer with other figures once `written()` is true, as a server would after a write. */
async function mockWrittenMonths(page: Page, written: () => boolean) {
  await page.route(/vehicle-month\?periodId=p-2026-(08|12)$/, (route) => {
    const report = monthReport(new URL(route.request().url()).searchParams.get("periodId") ?? "");
    const vehicles = report.vehicles.map((v) =>
      written() && v.vehicleId === "v1"
        ? { ...v, earnedMinor: "77700", costsMinor: "0", profitMinor: "77700" }
        : v,
    );
    return route.fulfill({ json: { ...report, vehicles } });
  });
}
const monthRow = (page: Page, name: string) => months(page).filter({ hasText: name });
const monthsIn = (asked: string[]) => asked.filter((path) => path.includes("vehicle-month")).sort();
/** As the browser tells the page when the person comes back to it. */
const comeBack = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));

test("an expense recorded over the dashboard has every month read again, once", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  const asked = await mockFor(page, "owner_manager");
  let written = false;
  await mockWrittenMonths(page, () => written);
  await mockJson(page, "**/api/vehicle", 200, []);
  await page.route("**/api/expense", (route) => {
    written = true;
    return route.fulfill({ status: 201, json: { id: "e1" } });
  });
  await page.goto("/review");
  await expectLoaded(page);
  await expect(monthRow(page, "August 2026")).toContainText("Rs 170,000");

  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: /^Expense/ }).click();
  await page.getByRole("button", { name: "Enter amount" }).click();
  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).last().click();
  await page.getByRole("button", { name: "Choose category" }).click();
  await page.getByRole("button", { name: "Servicing" }).click();
  asked.length = 0;
  await page.getByRole("button", { name: "Record expense" }).click();

  await expect(monthRow(page, "August 2026")).toContainText("Rs 777");
  await expect(monthRow(page, "December 2026")).toContainText("Rs 777");
  await expect.poll(() => monthsIn(asked)).toEqual([...monthAsks(6)].sort());

  // The write has been allowed for: coming back asks for no more than it did before there was one.
  await expect.poll(() => asked.filter((path) => path.includes("cash-position"))).toHaveLength(1);
  asked.length = 0;
  await comeBack(page);
  await expect.poll(() => asked.some((path) => path.includes("cash-position"))).toBe(true);
  await expect.poll(() => monthsIn(asked)).toEqual([...monthAsks(2)].sort());
});

test("a write still being saved when the dashboard opens is in its figures once it is saved", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await mockFor(page, "owner_manager");
  let written = false;
  await mockWrittenMonths(page, () => written);
  await mockJson(page, "**/api/lease/l1", 200, {
    id: "l1",
    vehicleId: "v1",
    customerId: "c1",
    status: "active",
    startDate: "2026-01-12",
    endDate: null,
    billingDay: 12,
    rentAmountMinor: "7000000",
    mileageDailyLimitKm: 100,
    mileageExcessRateMinor: "5000",
    reminderDaysBefore: 3,
  });
  await mockJson(page, "**/api/lease/l1/obligation", 200, [
    {
      id: "o1",
      kind: "rent",
      dueOn: "2026-08-12",
      effectiveDueOn: "2026-08-12",
      amountMinor: "7000000",
      settledMinor: "0",
      waivedMinor: "0",
      writtenOffMinor: "0",
      status: "pending",
    },
  ]);
  let save: () => void = () => undefined;
  const saving = new Promise<void>((resolve) => {
    save = resolve;
  });
  await page.route("**/api/adjustment", async (route) => {
    await saving;
    written = true;
    await route.fulfill({ status: 201, json: { id: "a1" } });
  });
  const go = (to: string) =>
    page.evaluate((path) => {
      history.pushState({}, "", path);
      dispatchEvent(new PopStateEvent("popstate"));
    }, to);

  await page.goto("/review");
  await expectLoaded(page);
  await go("/leases/l1");
  await page.getByText("Rent", { exact: true }).last().click();
  await page.getByRole("button", { name: "Adjust or waive" }).click();
  await page.getByRole("button", { name: "Enter amount" }).click();
  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).last().click();
  const sent = page.waitForRequest("**/api/adjustment");
  await page.getByRole("button", { name: "Save adjustment" }).click();
  await sent;
  await go("/review");
  await expectLoaded(page);
  await expect(monthRow(page, "August 2026")).toContainText("Rs 170,000");

  save();
  await expect(monthRow(page, "August 2026")).toContainText("Rs 777");
});

test("a month in the table opens that month's own report", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await mockFor(page);
  await page.goto("/review");
  await expectLoaded(page);
  await page.getByRole("button", { name: "September 2026" }).click();
  await expect(page).toHaveURL(/vehicle-month\?periodId=p-2026-09$/);
  await expect(page.getByText("Rs −16,200").first()).toBeVisible();
});

test("a panel that fails says so, offers another try and leaves the rest standing", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await mockFor(page);
  const refusal = { error: { code: "BAD", message: "no", requestId: "r1" } };
  await mockJson(page, /cash-position/, 409, refusal);
  await mockJson(page, /vehicle-month\?periodId=p-2026-10/, 409, refusal);
  await page.goto("/review");
  const cash = region(page, "Where is our cash");
  await expect(cash.getByText("The cash position couldn't be loaded.")).toBeVisible();
  await expect(cash.getByText(/Rs/)).toHaveCount(0);
  const trend = region(page, "Profit by month");
  await expect(trend.getByText("October 2026 couldn't be loaded.")).toBeVisible();
  await expect(trend.getByRole("row", { name: /October 2026/ })).not.toContainText("Rs");
  await expect(trend.getByRole("row", { name: /November 2026/ })).toContainText("Rs 197,800");
  await expect(region(page, "Who owes us").getByText("Rs 181,000.50")).toBeVisible();

  await page.unroute(/cash-position/);
  await page.unroute(/vehicle-month\?periodId=p-2026-10/);
  await mockDashboardReads(page);
  await cash.getByRole("button", { name: "Try again" }).click();
  await expect(cash.getByText("Rs 450,000")).toBeVisible();
  await trend.getByRole("button", { name: "Try again" }).click();
  await expect(trend.getByRole("row", { name: /October 2026/ })).toContainText("Rs 134,000");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

const DASHBOARD_READS =
  /reports\/(vehicle-year|receivables|ageing|distributable-cash|cash-position|lost-days)|p-2026-(0|10)/;

test("a phone keeps today's screen: no dashboard, and none of its requests", async ({ page }) => {
  const asked = await mockFor(page);
  for (const size of [
    { width: 360, height: 640 },
    { width: 1023, height: 700 },
  ]) {
    await page.setViewportSize(size);
    await page.goto("/review?months=12");
    await expect(page.getByText("What I'm owed")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Over time" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Open report/ })).toHaveCount(0);
  }
  expect(asked.filter((path) => DASHBOARD_READS.test(path))).toEqual([]);
});

test("nothing is asked for before the role is known", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const asked = await mockFor(page);
  let answer = () => {};
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("**/api/session", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/review");
  await expect(page.getByText("Loading…")).toBeVisible();
  expect(new Set(asked)).toEqual(new Set(["/api/session"]));
  answer();
  await expectLoaded(page);
});

for (const width of [1024, 1280]) {
  test(`at ${width.toString()}px who owes us and who is overdue say what their reports say`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockFor(page);
    await page.goto("/review");
    await expectLoaded(page);
    // Each name or age is the first words of its line, with nothing around them.
    const wordsIn = (panel: string) =>
      region(page, panel)
        .locator(".min-h-10 > span:first-child")
        .evaluateAll((all) => all.map((el) => el.firstChild?.textContent ?? ""));
    const names = await wordsIn("Who owes us");
    const ages = await wordsIn("Who is overdue, and by how long");
    expect(names).toContain("Unnamed driver");
    expect(ages).toContain("61–90 days");

    const column = (n: number) =>
      page
        .locator(`tbody td:nth-child(${n.toString()})`)
        .evaluateAll((all) => all.map((el) => el.textContent));
    await page.goto("/reports/receivables");
    await expect(page.getByRole("cell", { name: "Nimal Perera" })).toBeVisible();
    expect(names).toEqual((await column(1)).slice(0, 5));
    await page.goto("/reports/ageing?asOfDate=2026-12-26");
    await expect(page.getByRole("cell", { name: "Nimal Perera" })).toBeVisible();
    // The panel lists every age, the report only those somebody is at.
    expect(ages).toEqual(expect.arrayContaining(await column(3)));
  });
}

test("an owner-manager has the same dashboard", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await mockFor(page, "owner_manager");
  await page.goto("/review");
  await expectLoaded(page);
});

for (const [role, home] of [
  ["manager", "/"],
  ["driver", "/me"],
] as const) {
  test(`a ${role} is never shown it and never asks for an owner's report`, async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const asked = await mockFor(page, role);
    await mockJson(page, /\/api\/driver\//, 404, { error: { code: "NOT_FOUND", message: "no" } });
    await page.goto("/review?months=12");
    await expect(page).toHaveURL((url) => url.pathname === home);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Over time" })).toHaveCount(0);
    // Receivables is left out: a manager's own Home reads it.
    const owners = /vehicle-year|ageing|distributable-cash|cash-position|lost-days|p-2026-(0|10)/;
    expect(asked.filter((path) => owners.test(path))).toEqual([]);
  });
}
