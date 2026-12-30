import { expect, test, type Page } from "@playwright/test";
import { press, waitUntilTopSheetTakesKeys } from "./support/keyboard.js";
import { mockJson } from "./support/mocks.js";
import { mockVehicles } from "./support/vehicles.js";

/**
 * GAP-265 review: a dialog the server's refusal opened must not give focus back
 * to the button that was refused. Pressing Enter once more, or holding it a
 * moment too long, would send it again before anyone has read what changed.
 */

const SIZES = [
  { width: 360, height: 640 },
  { width: 1280, height: 800 },
];

const ENTER = {
  "Enter held down": async (page: Page) => {
    for (let i = 0; i < 6; i++) {
      await page.keyboard.down("Enter"); // Each after the first is an auto-repeat.
      await page.waitForTimeout(50);
    }
    await page.keyboard.up("Enter");
  },
  "Enter pressed twice": async (page: Page) => {
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
    await page.keyboard.press("Enter");
  },
};

/** Refuses the first; a second would succeed, as it did in the review. */
async function refuseOnce(page: Page, path: string, code: string, details?: object) {
  const sent: unknown[] = [];
  await page.route(path, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    sent.push(route.request().postDataJSON());
    await route.fulfill(
      sent.length === 1
        ? { status: 409, json: { code, error: "Refused", requestId: "r1", details } }
        : { status: 201, json: { id: "t1", status: "booked" } },
    );
  });
  return sent;
}

for (const size of SIZES) {
  for (const [how, enter] of Object.entries(ENTER)) {
    test.describe(`${how}, at ${size.width.toString()}px`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize(size);
        await mockVehicles(page);
        await mockJson(page, "**/api/customer", 200, []);
        await mockJson(page, "**/api/driver", 200, []);
        await mockJson(page, "**/api/home/paperwork-warnings", 200, []);
      });

      // "Hold instead" is an outline button, and commits just the same.
      for (const button of ["Book trip", "Hold instead"]) {
        test(`the date offered after ${button} is refused is not booked unseen`, async ({
          page,
        }) => {
          const sent = await refuseOnce(page, "**/api/trip", "VEHICLE_DOUBLE_BOOKED", {
            conflict: {
              sourceType: "trip",
              from: "2026-12-30",
              to: "2026-12-30",
              destination: null,
              holderLabel: "Perera Tours",
            },
            nextFreeFrom: "2027-01-05",
          });
          await page.goto("/vehicles/v1/trip/new");
          await press(page, "Next");
          await press(page, "Next");
          await press(page, button);
          await waitUntilTopSheetTakesKeys(page, "Vehicle is already booked");
          await page.getByRole("button", { name: /^Use 5 Jan/ }).focus();
          await enter(page);
          await page.waitForLoadState("networkidle");
          expect(sent).toHaveLength(1);

          await expect(page.getByRole("dialog")).toHaveCount(0);
          await expect(page.getByText("2027-01-05")).toBeVisible();
          await expect(page.locator("header h1")).toBeFocused();
        });
      }

      test("a trip the server would not close is not sent again", async ({ page }) => {
        const sent = await refuseOnce(page, "**/api/trip/t1/close", "TRIP_ADVANCE_UNSETTLED");
        await mockJson(page, "**/api/trip/t1/expense", 200, []);
        await mockJson(page, "**/api/trip/t1", 200, {
          id: "t1",
          vehicleId: "v1",
          customerId: null,
          driverId: null,
          status: "booked",
          startDate: "2026-12-28",
          endDate: "2026-12-28",
          destination: "Kandy",
          agreedAmountMinor: "4500000",
          driverFeeMinor: "0",
          closingDate: null,
          cancelReason: null,
          advanceDisposition: null,
          holdExpiresOn: null,
          receivable: null,
        });
        await page.goto("/trips/t1");
        await press(page, "Close trip");
        const sheet = await waitUntilTopSheetTakesKeys(page, "Close trip");
        await sheet.getByRole("button", { name: "Close trip" }).focus();
        await page.keyboard.press("Enter");
        await waitUntilTopSheetTakesKeys(page, "An advance is still open");
        await page.getByRole("button", { name: "OK" }).focus();
        await enter(page);
        await page.waitForLoadState("networkidle");
        expect(sent).toHaveLength(1);

        await expect(page.getByRole("dialog")).toHaveCount(1);
        await expect(sheet).toBeFocused();
      });
    });
  }
}
