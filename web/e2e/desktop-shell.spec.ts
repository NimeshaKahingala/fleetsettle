import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  ME_OPERATE,
  SESSION_OPERATE,
  mockJson,
  mockOperateDashboardEndpoints,
} from "./support/mocks.js";

/**
 * M-45 / GAP-243. What `AppShell.test.tsx` cannot see: jsdom has no layout
 * and evaluates no media query, so geometry and the breakpoint itself are
 * only provable here.
 */

const PHONE = { width: 360, height: 640 };
const JUST_BELOW = { width: 1023, height: 768 };
const LAPTOP = { width: 1024, height: 768 };
const DESKTOP = { width: 1280, height: 800 };

async function openHome(page: Page, size: { width: number; height: number }): Promise<Locator> {
  await page.setViewportSize(size);
  await mockJson(page, "**/api/me", 200, ME_OPERATE);
  await mockJson(page, "**/api/session", 200, SESSION_OPERATE);
  await mockOperateDashboardEndpoints(page);
  await page.goto("/");
  const nav = page.getByRole("navigation");
  await expect(nav).toHaveCount(1);
  return nav;
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error("expected the element to be laid out");
  return found;
}

for (const size of [PHONE, JUST_BELOW]) {
  test(`at ${size.width.toString()}px the bar runs along the bottom`, async ({ page }) => {
    const nav = await box(await openHome(page, size));
    expect(nav).toEqual({ x: 0, y: size.height - 56, width: size.width, height: 56 });
  });
}

for (const size of [LAPTOP, DESKTOP]) {
  test(`at ${size.width.toString()}px the rail runs down the left, with full-size, spaced targets`, async ({
    page,
  }) => {
    const nav = await openHome(page, size);
    expect(await box(nav)).toEqual({ x: 0, y: 0, width: 88, height: size.height });

    const targets = await Promise.all((await nav.getByRole("button").all()).map(box));
    expect(targets).toHaveLength(5);
    targets.forEach((target, index) => {
      expect(target.width).toBeGreaterThanOrEqual(44);
      expect(target.height).toBeGreaterThanOrEqual(44);
      const above = targets[index - 1];
      if (above !== undefined) {
        expect(target.y - (above.y + above.height)).toBeGreaterThanOrEqual(8);
      }
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
  });
}

test("the first Tab lands on the rail's first button, which opens quick add as a centred 420px sheet", async ({
  page,
}) => {
  const nav = await openHome(page, DESKTOP);
  await page.keyboard.press("Tab");
  await expect(nav.getByRole("button", { name: "Add", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");

  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  const { x, width } = await box(sheet);
  expect({ x, width }).toEqual({ x: (DESKTOP.width - 420) / 2, width: 420 });
});

test("narrowing the window swaps the rail for the bar without leaving the page", async ({
  page,
}) => {
  const nav = await openHome(page, DESKTOP);
  await page.setViewportSize(PHONE);
  await expect.poll(async () => (await box(nav)).height).toBe(56);
  await expect(nav).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(PHONE.width);
});
