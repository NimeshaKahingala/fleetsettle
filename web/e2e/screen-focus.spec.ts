import { expect, test, type Page } from "@playwright/test";
import { press } from "./support/keyboard.js";
import { mockJson, mockOperateDashboardEndpoints, SESSION_OPERATE } from "./support/mocks.js";
import { mockVehicles } from "./support/vehicles.js";

/** GAP-265/M-54: on a change of screen, focus goes to the new screen's heading. */

const SIZES = [
  { width: 360, height: 640 },
  { width: 1280, height: 800 },
];

async function mockApp(page: Page) {
  await mockVehicles(page);
  await mockOperateDashboardEndpoints(page);
  await mockJson(page, "**/api/session", 200, { ...SESSION_OPERATE, isPlatformAdmin: true });
}

const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name, exact: true });

/** The ring is drawn by the heading's own outline. */
const ring = (page: Page) =>
  page.locator(":focus").evaluate((el) => getComputedStyle(el).outlineStyle);

for (const size of SIZES) {
  test.describe(`at ${size.width.toString()}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(size);
      await mockApp(page);
    });

    test("by keyboard, every move lands on the new heading with a ring", async ({ page }) => {
      await page.goto("/more");
      await expect(heading(page, "More")).toBeVisible();
      await expect(page.locator(":focus")).toHaveCount(0);

      // A screen loaded on demand: its heading arrives after the change of address.
      await page.route("**/assets/ReportsCatalogueScreen*", async (route) => {
        await new Promise((done) => setTimeout(done, 400));
        await route.continue();
      });
      await page.getByRole("button", { name: /^Reports/ }).focus();
      await page.keyboard.press("Enter");
      await expect(heading(page, "Reports")).toBeFocused();
      expect(await ring(page)).toBe("solid");

      await page.goBack();
      await expect(heading(page, "More")).toBeFocused();

      await page.getByRole("button", { name: /admin panel/i }).focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/admin$/);
      await expect(page.locator("h1")).toBeFocused();
      await press(page, "Leave admin panel");
      await expect(heading(page, "Home")).toBeFocused();
    });

    test("by mouse, focus moves with no ring and no scroll", async ({ page }) => {
      await page.goto("/");
      await page.locator("nav").getByRole("button", { name: "More" }).click();
      await expect(heading(page, "More")).toBeFocused();
      expect(await ring(page)).toBe("none");
      const scrolled = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll(".overflow-y-auto")].map(
          (el) => el.scrollTop,
        ),
      );
      expect(scrolled.filter((top) => top !== 0)).toEqual([]);
    });

    test("arriving at a vehicle from another screen gives its own heading, not the list's", async ({
      page,
    }) => {
      await page.goto("/vehicles/v1/calendar");
      await press(page, "Back");
      await expect(page).toHaveURL(/\/vehicles\/v1$/);
      await expect(heading(page, "WP CAB-1001")).toBeFocused();
    });
  });
}

test("a vehicle chosen on a phone takes focus, and Back gives it to the list's heading", async ({
  page,
}) => {
  await mockApp(page);
  await page.goto("/vehicles");
  await page.getByRole("button", { name: /CAB-1002/ }).focus();
  await page.keyboard.press("Enter");
  await expect(heading(page, "WP CAB-1002")).toBeFocused();
  await press(page, "Back");
  await expect(heading(page, "Vehicles")).toBeFocused();
});

test("a vehicle chosen beside the list leaves focus on its row", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockApp(page);
  await page.goto("/vehicles");
  const row = page.getByRole("button", { name: /CAB-1002/ });
  await row.focus();
  await page.keyboard.press("Enter");
  await expect(heading(page, "WP CAB-1002")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(row).toBeFocused();
});

test("an address that is sent on to another as the app opens moves nothing", async ({ page }) => {
  await mockApp(page);
  await page.goto("/me");
  await expect(heading(page, "Home")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await expect(page.locator(":focus")).toHaveCount(0);
});
