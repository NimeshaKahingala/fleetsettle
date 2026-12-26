import { expect, test, type Locator, type Page } from "@playwright/test";
import { mockJson } from "./support/mocks.js";
import { mockReviewEndpoints } from "./support/reviewMocks.js";

/** M-49 / GAP-247. jsdom evaluates no container query, so which form shows, and that no figure is missing from the narrow one, is only provable here. */

const PHONE = { width: 360, height: 640 };
const LAPTOP = { width: 1024, height: 768 };
const DESKTOP = { width: 1280, height: 800 };
const REGISTRATIONS = ["NB-1234", "KL-4521", "KP-8890"];

async function open(
  page: Page,
  path: string,
  size: { width: number; height: number },
  figures?: "usual" | "extreme",
) {
  await page.setViewportSize(size);
  await mockReviewEndpoints(page, figures);
  await page.goto(path);
}

async function openMonth(page: Page, size: { width: number; height: number }) {
  await open(page, "/review", size);
  await expect(page.getByRole("button", { name: /NB-1234/ })).toBeVisible();
  await expect(page.getByText("What I'm owed")).toBeVisible();
}

const compareButton = (page: Page) =>
  page.getByRole("button", { name: /^(Compare with|Hide) November 2026$/ });
const panel = (page: Page, subject: string) =>
  page.getByRole("group", { name: `${subject}, month by month` });

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error("expected the element to be laid out");
  return found;
}

async function expectNoSidewaysScroll(page: Page, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  // The page body cannot scroll at all; the scroll region is where an overflow would hide.
  const region = page.locator("header + div");
  expect(await region.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
}

/** Every amount, percentage and "not available" a reader can see. The dashboard beneath is desktop-only (M-52), so it is left out. */
async function visibleFigures(page: Page): Promise<Set<string>> {
  const text = await page.locator("header + div > :first-child").innerText();
  return new Set(text.match(/Rs −?[\d,.]+|\d+%|no share held/g));
}

test("a phone shows the month as cards, and the comparison only once asked for", async ({
  page,
}) => {
  await openMonth(page, PHONE);
  await expect(page.getByTestId("amount-bar").first()).toBeHidden();
  await expect(page.getByText("Belongs to November 2026")).toBeVisible();
  expect((await box(compareButton(page))).height).toBeGreaterThanOrEqual(44);

  await compareButton(page).click();
  for (const registration of REGISTRATIONS) await expect(panel(page, registration)).toBeVisible();
  await expectNoSidewaysScroll(page, 360);
  await page.setViewportSize({ width: 320, height: 640 });
  await expectNoSidewaysScroll(page, 320);
});

for (const { size, perRow } of [
  { size: LAPTOP, perRow: 2 },
  { size: DESKTOP, perRow: 3 },
]) {
  test(`at ${size.width.toString()}px the vehicles stand ${perRow.toString()} across, comparison open`, async ({
    page,
  }) => {
    await openMonth(page, size);
    await expect(compareButton(page)).toBeHidden();
    const tops = await Promise.all(
      REGISTRATIONS.map(async (r) => (await box(page.getByRole("button", { name: r }))).y),
    );
    expect(tops.filter((y) => y === tops[0])).toHaveLength(perRow);
    await expectNoSidewaysScroll(page, size.width);
  });
}

test("§14: every figure on the wide form is on the phone form", async ({ page }) => {
  await openMonth(page, DESKTOP);
  await expect(panel(page, "NB-1234").getByText("Rs 165,000")).toBeVisible();
  const wide = await visibleFigures(page);
  expect(wide.size).toBeGreaterThan(20);

  await page.setViewportSize(PHONE);
  await compareButton(page).click();
  const phone = await visibleFigures(page);
  expect([...wide].filter((figure) => !phone.has(figure))).toEqual([]);
});

test("equal amounts draw equal bars on different vehicles, and a missing one draws none", async ({
  page,
}) => {
  await openMonth(page, DESKTOP);
  const drawn = (registration: string, index: number) =>
    box(panel(page, registration).getByTestId("amount-bar").nth(index).locator("span").first());
  await expect(panel(page, "KP-8890").getByText("Rs 70,000")).toBeVisible();
  // Both cars earned Rs 70,000 in November; the bus's Rs 180,000 is on the same scale.
  const [car, otherCar, bus] = [
    await drawn("KL-4521", 1),
    await drawn("KP-8890", 1),
    await drawn("NB-1234", 0),
  ];
  expect(car.width).toBeGreaterThan(20);
  // A bar shares its line with an amount; a longer amount must not shorten the track.
  expect(otherCar.width).toBeCloseTo(car.width, 0);
  expect(bus.width / 180).toBeCloseTo(car.width / 70, 1);

  const lossMaking = panel(page, "KP-8890");
  await expect(lossMaking.getByLabel("Not available: no share held")).toBeVisible();
  await expect(lossMaking.getByTestId("amount-bar")).toHaveCount(7);
});

test("last month failing to load says so and draws only this month", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await mockReviewEndpoints(page);
  await mockJson(page, "**/api/reports/vehicle-month?periodId=p-nov", 403, {
    error: { code: "FORBIDDEN", message: "no", requestId: "r1" },
  });
  await page.goto("/review");
  await expect(page.getByText("You don't have access to last month.")).toBeVisible();
  await expect(panel(page, "KP-8890").getByTestId("amount-bar")).toHaveCount(4);
});

test("My money: bars beside the figures from lg, the same figures without them on a phone", async ({
  page,
}) => {
  await open(page, "/review/money", LAPTOP);
  await expect(page.getByText("Rs 1,500,000")).toBeVisible();
  await expect(page.getByTestId("amount-bar")).toHaveCount(4);
  await expect(page.getByTestId("amount-bar").first()).toBeVisible();
  await expectNoSidewaysScroll(page, LAPTOP.width);
  const wide = await visibleFigures(page);

  await page.setViewportSize(PHONE);
  await expect(page.getByTestId("amount-bar").first()).toBeHidden();
  expect(await visibleFigures(page)).toEqual(wide);
  await expectNoSidewaysScroll(page, PHONE.width);
});

for (const path of ["/review/vehicles", "/review/vehicles/v1?periodId=p-dec"]) {
  test(`${path} keeps the late entry's label and never scrolls sideways`, async ({ page }) => {
    await open(page, path, PHONE);
    await expect(page.getByText("Belongs to November 2026")).toBeVisible();
    for (const width of [320, 360, 1024, 1280]) {
      await page.setViewportSize({ width, height: 768 });
      await expectNoSidewaysScroll(page, width);
    }
  });
}

/**
 * Every printed figure that reaches its card's edge, or runs into other
 * text. A clipped amount reads as a different, plausible one (§8.2), and
 * neither fault has to make the page scroll.
 */
async function brokenFigures(page: Page): Promise<string[]> {
  return page.locator("header + div").evaluate((region) => {
    const lines: { text: string; rect: DOMRect; node: Node }[] = [];
    const walker = document.createTreeWalker(region, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node.parentElement?.closest(".sr-only") !== null) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.width > 0) lines.push({ text: node.textContent ?? "", rect, node });
      }
    }
    const faults: string[] = [];
    if (region.scrollWidth > region.clientWidth) faults.push("the screen scrolls sideways");
    for (const { text, rect, node } of lines.filter((line) => /\d/.test(line.text))) {
      const card = node.parentElement?.closest(".shadow-card") ?? region;
      const edge = card.getBoundingClientRect();
      // Clear of the border, not merely inside the padding: the vehicle's three
      // tiles have always let "180,000" run a few px into theirs at 360px.
      const inset = 4;
      if (rect.right > edge.right - inset + 0.5 || rect.left < edge.left + inset - 0.5) {
        faults.push(`"${text}" leaves its card`);
      }
      for (const other of lines) {
        // "Rs " and its figure are two text nodes of one amount.
        if (other.node.parentElement === node.parentElement) continue;
        const across =
          (rect.right < other.rect.right ? rect.right : other.rect.right) -
          (rect.left > other.rect.left ? rect.left : other.rect.left);
        const down =
          (rect.bottom < other.rect.bottom ? rect.bottom : other.rect.bottom) -
          (rect.top > other.rect.top ? rect.top : other.rect.top);
        if (across > 0.5 && down > 4) faults.push(`"${text}" runs into "${other.text}"`);
      }
    }
    return faults;
  });
}

const WIDTHS = [320, 360, 896, 1024, 1280, 1440, 1920];

for (const [path, ready] of [
  ["/review", "What I'm owed"],
  ["/review/money", "Holding (business cash in hand)"],
  ["/review/vehicles", "KP-8890"],
  ["/review/vehicles/v1?periodId=p-dec", "Belongs to November 2026"],
] as const) {
  for (const figures of ["usual", "extreme"] as const) {
    test(`§8.2: ${path} never clips or overlaps an amount, ${figures} figures`, async ({
      page,
    }) => {
      await open(page, path, PHONE, figures);
      await expect(page.getByText(ready).first()).toBeVisible();
      if (path === "/review") await compareButton(page).click();
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 800 });
        expect(await brokenFigures(page), `at ${width.toString()}px`).toEqual([]);
      }
    });
  }
}

test("a scrollbar that takes up room still leaves three vehicles across at 1280px and two at 1024px", async ({
  page,
}) => {
  await openMonth(page, DESKTOP);
  // Playwright hides scrollbars. A classic one takes 15px from the content box; so does this.
  await page.addStyleTag({ content: "header + div { padding-right: calc(1rem + 15px); }" });
  const perRow = async () => {
    const tops = await Promise.all(
      REGISTRATIONS.map(async (r) => (await box(page.getByRole("button", { name: r }))).y),
    );
    return tops.filter((y) => y === tops[0]).length;
  };
  for (const [width, expected] of [
    [1280, 3],
    [1440, 3],
    [1920, 3],
    [1024, 2],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    expect(await perRow(), `at ${width.toString()}px`).toBe(expected);
  }
});

/** Each drawn bar in a vehicle's panel, in reading order: Dec, Nov for each measure in turn. */
const bars = (page: Page, registration: string) =>
  panel(page, registration).getByTestId("amount-bar").locator("span:first-child:not(:last-child)");

test("equal amounts draw equal bars however small, filled or outlined, and a small loss stays left of zero", async ({
  page,
}) => {
  const small = (id: string, registration: string, earned: string, profit: string) => ({
    vehicleId: id,
    registration,
    earnedMinor: earned,
    costsMinor: "0",
    profitMinor: profit,
    ownerShares: [],
    lateFacts: [],
  });
  await page.setViewportSize(DESKTOP);
  await mockReviewEndpoints(page);
  await page.route("**/api/reports/vehicle-month?**", (route) =>
    route.fulfill({
      json: {
        period: { id: "p", periodStart: "2026-12-01", periodEnd: "2026-12-31" },
        vehicles: [
          small("v1", "NB-1234", "900000000", "900000000"),
          small("v2", "KL-4521", "7000000", "-100"),
        ],
      },
    }),
  );
  await page.goto("/review");
  await expect(panel(page, "KL-4521").getByText("No change").first()).toBeVisible();

  const small70k = bars(page, "KL-4521");
  await expect(small70k).toHaveCount(4);
  const [december, november, loss] = [
    await box(small70k.nth(0)),
    await box(small70k.nth(1)),
    await box(small70k.nth(2)),
  ];
  expect(december.width).toBe(november.width);
  expect(december.x).toBe(november.x);
  expect(loss.x + loss.width).toBeCloseTo(december.x, 0);
});

test("a track too narrow to compare on draws no bars and promises no scale; the amounts stay", async ({
  page,
}) => {
  await open(page, "/review", { width: 320, height: 640 }, "extreme");
  await compareButton(page).click();
  const bus = panel(page, "NB-1234");
  await expect(bus.getByText("Rs 1,329,067.50")).toBeVisible();
  await expect(page.getByTestId("amount-bar")).toHaveCount(0);
  await expect(page.getByText("All vehicle bars share one scale")).toHaveCount(0);
  await expect(page.getByText(/December 2026, still open/)).toBeVisible();

  await page.setViewportSize(DESKTOP);
  await expect(bus.getByTestId("amount-bar")).toHaveCount(8);
  await expect(page.getByText("All vehicle bars share one scale")).toBeVisible();
});

test("a long headline is full size where its card has room and steps down where it has not", async ({
  page,
}) => {
  await open(page, "/review", DESKTOP, "extreme");
  const amount = page
    .getByText(/^My share this month so far$/)
    .locator("xpath=..")
    .getByText(/^Rs/);
  await expect(amount).toHaveCSS("font-size", "36px");
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(amount).toHaveCSS("font-size", "22px");
});

for (const size of [PHONE, DESKTOP]) {
  test(`GAP-251: a car that joined this month and one with no entries never read Rs 0 at ${size.width.toString()}px`, async ({
    page,
  }) => {
    const row = (id: string, registration: string, earned: string) => ({
      vehicleId: id,
      registration,
      earnedMinor: earned,
      costsMinor: "0",
      profitMinor: earned,
      ownerShares: [
        { userId: "u1", displayName: "Nimal", shareBp: 10000, profitShareMinor: earned },
      ],
      lateFacts: [],
      noEntriesYet: earned === "0",
    });
    const bus = row("v1", "NB-1234", "18000000");
    const fleet = {
      "p-dec": [bus, row("v2", "KL-4521", "7000000"), row("v3", "KP-8890", "0")],
      "p-nov": [bus],
    };
    await page.setViewportSize(size);
    await mockReviewEndpoints(page);
    await page.route("**/api/reports/vehicle-month?**", (route) => {
      const params = new URL(route.request().url()).searchParams;
      const id = params.get("periodId") as keyof typeof fleet;
      const only = params.get("vehicleId");
      const month = id === "p-dec" ? "2026-12" : "2026-11";
      return route.fulfill({
        json: {
          period: { id, periodStart: `${month}-01`, periodEnd: `${month}-30` },
          vehicles: fleet[id].filter((v) => only === null || v.vehicleId === only),
        },
      });
    });
    await page.goto("/review");
    if (size === PHONE) await compareButton(page).click();

    const joined = panel(page, "KL-4521");
    await expect(joined.getByLabel("Not available: not in the fleet yet")).toHaveCount(4);
    await expect(joined.getByLabel("Not available: can't compare")).toHaveCount(4);
    await expect(joined).not.toContainText("%");
    await expect(joined.getByText("Rs 0")).toHaveCount(1); // December's own Spent, a real zero

    const unused = page.getByRole("button", { name: /KP-8890/ });
    await expect(unused.getByLabel("Not available: no entries yet")).toBeVisible();
    await expect(unused).not.toContainText("Rs");
    await expect(panel(page, "KP-8890")).toHaveCount(0);

    // The business's own totals: Rs 250,000 against November's Rs 180,000.
    await expect(panel(page, "All vehicles").getByText("39% · Rs 70,000 more")).toHaveCount(3);
    await expectNoSidewaysScroll(page, size.width);
    expect(await brokenFigures(page)).toEqual([]);

    await page.getByRole("button", { name: /KL-4521/ }).click();
    await expect(page.getByText("Rs 70,000").first()).toBeVisible();
    await page.getByRole("button", { name: /2026-12-01/ }).click();
    await page.getByRole("button", { name: /2026-11-01/ }).click();
    await expect(page.getByText(/^Not in the fleet yet/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "KL-4521" })).toBeVisible();
    await expect(page.getByText(/^Rs/)).toHaveCount(0);
  });
}
