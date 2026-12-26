import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoHorizontalScrollAt360And320 } from "./support/mocks.js";
import {
  FULL_DAY,
  ONE_ALERT,
  ONLY_WAITING,
  QUIET_DAY,
  openHomeWith,
  type HomeWork,
} from "./support/homeWorkload.js";

/**
 * M-47 / GAP-245: Home's two panes from `lg`. The rule itself is unit-tested
 * in `homeLayout.test.ts`; this is what needs a real layout to see.
 */

const PHONE = { width: 360, height: 640 };
const LAPTOP = { width: 1024, height: 768 };
const DESKTOP = { width: 1280, height: 800 };

const waiting = (page: Page) => page.getByRole("complementary", { name: "Waiting work" });

async function boxOf(page: Page, text: string) {
  const found = await page.getByText(text, { exact: true }).first().boundingBox();
  if (found === null) throw new Error(`expected "${text}" to be laid out`);
  return found;
}

for (const size of [LAPTOP, DESKTOP]) {
  test(`a full day at ${size.width.toString()}px: alerts and days left, waiting work right`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openHomeWith(page, FULL_DAY);
    await expect(page.getByText("Expected from Kamal Fernando")).toBeVisible();
    await expect(page.getByText("Trips in progress · 2")).toBeVisible();

    const left = [
      await boxOf(page, "Paperwork expired"),
      await boxOf(page, "Expected from Nimal Silva"),
      await boxOf(page, "Earlier days · 3"),
    ];
    const right = [
      await boxOf(page, "Rent due · 4"),
      await boxOf(page, "Deposits to release · 2"),
      await boxOf(page, "Trips in progress · 2"),
    ];
    for (const pane of [left, right]) {
      const tops = pane.map((box) => box.y);
      expect(tops).toEqual([...tops].sort((a, b) => a - b));
    }
    const paneEdge = await waiting(page).evaluate((el) => el.getBoundingClientRect().left);
    for (const box of left) expect(box.x + box.width).toBeLessThan(paneEdge);
    for (const box of right) expect(box.x).toBeGreaterThanOrEqual(paneEdge);
    // Rent due starts beside the first alert, not below the alerts.
    expect(right[0]?.y).toBeLessThan((left[0]?.y ?? 0) + 44);

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
  });
}

/** The primary column: 1120px of content at 1280px, less the 24px gap, at 1.15 parts of 2. */
const PRIMARY = { x: 124, width: 630 };

const primaryPane = (page: Page) => page.locator("header + div > div > div").first();

async function expectPrimaryColumn(pane: Locator): Promise<void> {
  const found = await pane.boundingBox();
  expect(found?.x).toBeCloseTo(PRIMARY.x, 0);
  expect(found?.width).toBeCloseTo(PRIMARY.width, 0);
}

const SPARSE: { name: string; work: HomeWork; marker: string }[] = [
  { name: "one alert", work: ONE_ALERT, marker: "Paperwork expired" },
  { name: "one day card and one rent row", work: QUIET_DAY, marker: "Expected from Nimal Silva" },
  { name: "waiting work only", work: ONLY_WAITING, marker: "Rent due · 4" },
];

for (const { name, work, marker } of SPARSE) {
  test(`${name}: the primary pane is where a full day has it`, async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await openHomeWith(page, work);
    await expect(page.getByText(marker, { exact: true })).toBeVisible();
    await expectPrimaryColumn(primaryPane(page));
  });
}

test("waiting work with nothing to do beside it goes under the summary, not beside a blank", async ({
  page,
}) => {
  await page.setViewportSize(DESKTOP);
  await openHomeWith(page, ONLY_WAITING);
  await expectPrimaryColumn(waiting(page));
});

test("nothing at all: the message is centred across both columns", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await openHomeWith(page, {});
  await expect(page.getByText("Nothing needs you today", { exact: true })).toBeVisible();
  const { x, width } = await boxOf(page, "Nothing needs you today");
  // Centred in what the 88px rail leaves.
  expect(x + width / 2).toBeCloseTo(88 + (DESKTOP.width - 88) / 2, 0);
});

const RENT = "**/api/reports/receivables";
const rentRow: HomeWork = { rent: QUIET_DAY.rent ?? [] };

/** Each read in turn is the last to land, or the one a refetch empties. */
const READS = [
  { path: "**/api/home/paperwork-warnings", rows: FULL_DAY.alerts },
  { path: "**/api/day-record", rows: FULL_DAY.earlier },
  { path: RENT, rows: FULL_DAY.rent },
  { path: "**/api/home/deposit-releases", rows: FULL_DAY.deposits },
  { path: "**/api/trip", rows: FULL_DAY.trips },
];

for (const { path, rows } of READS) {
  test(`"Paid in full" and "Didn't run" keep their x when ${path} lands late, then empties`, async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let body: unknown[] = rows ?? [];
    // Few enough rows that the read under test is what makes the day a full one.
    await openHomeWith(page, { today: FULL_DAY.today ?? [], ...rentRow }, async () => {
      await page.route(path, async (route) => {
        await held;
        await route.fulfill({ json: body });
      });
    });
    await expect(page.getByText("Expected from Kamal Fernando")).toBeVisible();
    await expect(waiting(page)).toHaveCount(path === RENT ? 0 : 1);
    const buttons = ["Paid in full", "Didn't run"].map((name) =>
      page.getByRole("button", { name }).first(),
    );
    const xs = () => Promise.all(buttons.map(async (b) => (await b.boundingBox())?.x));
    const controls = page.locator("header + div button");
    const alone = await controls.count();
    const before = await xs();
    expect(before[0]).toBeGreaterThan(0);

    release();
    await expect.poll(() => controls.count()).toBeGreaterThan(alone);
    expect(await xs()).toEqual(before);

    body = [];
    await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(() => controls.count()).toBe(alone);
    expect(await xs()).toEqual(before);
  });
}

/** The name of every control in the scroll region, in the order Tab reaches it. */
async function tabOrder(page: Page): Promise<string[]> {
  const controls = page.locator("header + div button");
  const count = await controls.count();
  await controls.first().focus();
  const names: string[] = [];
  for (let i = 0; i < count; i += 1) {
    names.push(
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.innerText ?? ""),
    );
    await page.keyboard.press("Tab");
  }
  return names;
}

test("Tab goes through the same controls in the same order on a phone and in two panes", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await openHomeWith(page, FULL_DAY);
  await expect(page.getByText("Confirm all 2 at expected amount")).toBeVisible();
  await expect(page.getByText("Expected from Sunil Jayasinghe")).toBeVisible();
  const phone = await tabOrder(page);
  expect(phone[0]).toBe("View vehicle");
  expect(phone.at(-1)).toContain("CAB-9002");

  await page.setViewportSize(DESKTOP);
  await expect(page.getByRole("navigation")).toHaveCSS("width", "88px");
  expect(await tabOrder(page)).toEqual(phone);
});

test("crossing lg keeps an expanded section and the amount entered for a day", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await openHomeWith(page, FULL_DAY);
  await page.getByRole("button", { name: "Show all (4)" }).click();
  await page.getByRole("button", { name: "Something else" }).first().click();
  await page.getByRole("button", { name: "Enter earned today" }).click();
  const pad = page.getByRole("dialog", { name: "Earned today" });
  for (const digit of ["7", "5", "0", "0", "0", "0"]) {
    await pad.getByRole("button", { name: digit, exact: true }).click();
  }
  await pad.getByRole("button", { name: "Save" }).click();
  await expect(pad).toBeHidden();
  const sheet = page.getByRole("dialog", { name: "Something else" });
  await expect(sheet.getByText("Rs 7,500")).toBeVisible();

  for (const size of [PHONE, DESKTOP]) {
    await page.setViewportSize(size);
    await expect(page.locator("nav")).toHaveCSS("width", size === PHONE ? "360px" : "88px");
    await expect(sheet.getByText("Rs 7,500")).toBeVisible();
    // The fourth rent row, shown only while the section is expanded.
    await expect(page.getByText("Ruwan Bandara")).toBeAttached();
  }
});

test("a full day has no horizontal scroll at 360px or 320px", async ({ page }) => {
  await openHomeWith(page, FULL_DAY);
  await expect(page.getByText("Trips in progress · 2")).toBeVisible();
  await expectNoHorizontalScrollAt360And320(page);
});
