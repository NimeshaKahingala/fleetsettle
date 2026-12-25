import { expect, test, type Locator, type Page } from "@playwright/test";
import { mockJson } from "./support/mocks.js";
import { mockReviewEndpoints } from "./support/reviewMocks.js";

/** M-49 / GAP-247. jsdom evaluates no container query, so which form shows, and that no figure is missing from the narrow one, is only provable here. */

const PHONE = { width: 360, height: 640 };
const LAPTOP = { width: 1024, height: 768 };
const DESKTOP = { width: 1280, height: 800 };
const REGISTRATIONS = ["NB-1234", "KL-4521", "KP-8890"];

async function open(page: Page, path: string, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await mockReviewEndpoints(page);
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

/** Every amount, percentage and "not available" a reader can see. */
async function visibleFigures(page: Page): Promise<Set<string>> {
  const text = await page.locator("header + div").innerText();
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
