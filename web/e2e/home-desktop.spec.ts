import { expect, test, type Page } from "@playwright/test";
import { expectNoHorizontalScrollAt360And320 } from "./support/mocks.js";
import {
  COLLAPSED_BUSES,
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

const STACKED: { name: string; work: HomeWork; marker: string }[] = [
  { name: "one alert", work: ONE_ALERT, marker: "Paperwork expired" },
  { name: "one day card and one rent row", work: QUIET_DAY, marker: "Rent due · 1" },
  {
    name: "five buses in one summary row and one rent row",
    work: COLLAPSED_BUSES,
    marker: "5 vehicles running today",
  },
  { name: "waiting work only", work: ONLY_WAITING, marker: "Rent due · 4" },
  { name: "nothing at all", work: {}, marker: "Nothing needs you today" },
];

for (const { name, work, marker } of STACKED) {
  test(`${name} stays one centred 640px stack at 1280px`, async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await openHomeWith(page, work);
    await expect(page.getByText(marker, { exact: true })).toBeVisible();
    const stack = await page.locator("header + div > div").boundingBox();
    // Centred in what the 88px rail leaves.
    expect(stack).toMatchObject({ x: 88 + (DESKTOP.width - 88 - 640) / 2, width: 640 });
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
