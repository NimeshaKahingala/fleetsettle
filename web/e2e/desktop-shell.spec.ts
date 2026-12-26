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

/** Both directions: the nav changes place in the document on each, by a different route. */
const CROSSINGS = [
  { name: "narrowing", from: DESKTOP, to: { width: 900, height: 800 }, navHeight: 56 },
  { name: "widening", from: { width: 900, height: 800 }, to: DESKTOP, navHeight: DESKTOP.height },
];

for (const { name, from, to, navHeight } of CROSSINGS) {
  test(`${name} with quick add open keeps the nav hidden behind it, and closing returns focus to ＋`, async ({
    page,
  }) => {
    const nav = await openHome(page, from);
    await nav.getByRole("button", { name: "Add", exact: true }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    // Role queries skip `aria-hidden` content, so "no navigation" is the
    // claim itself: a screen reader cannot reach it behind the sheet.
    await expect(nav).toHaveCount(0);

    await page.setViewportSize(to);
    await expect
      .poll(async () => (await box(page.locator("nav"))).height, "the crossing happened")
      .toBe(navHeight);
    await expect(sheet).toBeVisible();
    await expect(nav).toHaveCount(0);

    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toBeHidden();
    await expect(nav).toHaveCount(1);
    await expect(nav.getByRole("button", { name: "Add", exact: true })).toBeFocused();
  });

  test(`${name} keeps focus on a nav button that has it`, async ({ page }) => {
    const nav = await openHome(page, from);
    for (const label of ["Add", "People"]) {
      await page.setViewportSize(from);
      const button = nav.getByRole("button", { name: label, exact: true });
      await button.focus();
      await page.setViewportSize(to);
      await expect.poll(async () => (await box(nav)).height).toBe(navHeight);
      await expect(button).toBeFocused();
    }
  });

  test(`${name} keeps an open in-screen sheet, what was typed in it, and the caret`, async ({
    page,
  }) => {
    await mockJson(page, "**/api/vehicle", 200, []);
    await openHome(page, from);
    await page.getByRole("navigation").getByRole("button", { name: "Vehicles" }).click();
    await page.getByRole("button", { name: "Add a vehicle" }).click();
    const field = page.getByLabel("Registration");
    await field.fill("CAB-12");

    await page.setViewportSize(to);
    await expect.poll(async () => (await box(page.locator("nav"))).height).toBe(navHeight);
    await expect(field).toBeFocused();
    await page.keyboard.type("34");
    await expect(field).toHaveValue("CAB-1234");
  });

  test(`${name} mid-form keeps typed input, focus and scroll position on the page itself`, async ({
    page,
  }) => {
    await mockJson(page, "**/api/vehicle/v1", 200, {
      id: "v1",
      registration: "CAB-1234",
      vehicleType: "Bus",
      lifecycle: "active",
      arrangement: "C",
      serviceIntervalKm: null,
    });
    await mockJson(page, "**/api/customer", 200, []);
    await mockJson(page, "**/api/driver", 200, []);
    // Short enough that the form has to scroll at either width.
    const short = { height: 420 };
    await openHome(page, { ...from, ...short });
    await page.goto("/vehicles/v1/trip/new");
    const field = page.getByLabel("Destination (optional)");
    await field.fill("Kan");
    const scroller = page.locator("header + div");
    const before = await scroller.evaluate((el) => {
      el.scrollTop = 60;
      return el.scrollTop;
    });
    expect(before).toBeGreaterThan(0);

    await page.setViewportSize({ ...to, ...short });
    await expect
      .poll(async () => (await box(page.locator("nav"))).width)
      .toBe(to.width >= 1024 ? 88 : to.width);
    await expect(field).toBeFocused();
    // One pixel of slack: a resize can round the offset (seen once, 59 for 60).
    const after = await scroller.evaluate((el) => el.scrollTop);
    expect(
      // eslint-disable-next-line no-restricted-syntax -- scroll offset in pixels, not money
      Math.abs(after - before),
      `scrollTop went from ${before.toString()} to ${after.toString()}`,
    ).toBeLessThanOrEqual(1);
    await page.keyboard.type("dy");
    await expect(field).toHaveValue("Kandy");
  });
}
