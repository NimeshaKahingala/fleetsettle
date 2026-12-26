import { expect, test } from "@playwright/test";
import { mockReviewEndpoints } from "./support/reviewMocks.js";

/** Addresses nobody reached by a tap: shared, cut short, or made up. */

const SIZES = [
  { width: 360, height: 640 },
  { width: 1280, height: 800 },
];

for (const size of SIZES) {
  test.describe(`GAP-256: a vehicle's Review address at ${size.width.toString()}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(size);
      await mockReviewEndpoints(page);
    });

    test("without a period shows the open month, and Back goes to the vehicles", async ({
      page,
    }) => {
      await page.goto("/review/vehicles/v1");
      await expect(page.getByRole("heading", { name: "NB-1234", level: 1 })).toBeVisible();
      await expect(page.getByRole("button", { name: /2026-12-01 – 2026-12-31/ })).toBeVisible();
      await page.getByRole("button", { name: "Back" }).click();
      await expect(page).toHaveURL(/\/review\/vehicles$/);
    });

    test("with a month that is not there says so and offers the others", async ({ page }) => {
      await page.route("**/api/reports/vehicle-month?periodId=p-gone&**", (route) =>
        route.fulfill({ status: 404, json: { error: "Not found", code: "NOT_FOUND" } }),
      );
      await page.goto("/review/vehicles/v1?periodId=p-gone");
      await expect(page.getByText("That month isn't here any more.")).toBeVisible();
      await page.getByRole("button", { name: /Choose a month/ }).click();
      await page.getByRole("button", { name: /2026-11-01/ }).click();
      await expect(page.getByRole("heading", { name: "NB-1234", level: 1 })).toBeVisible();
    });
  });
}
