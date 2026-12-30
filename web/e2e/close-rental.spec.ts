import type { LeaseResponse } from "@fleetsettle/shared/schemas";
import { expect, test } from "@playwright/test";
import {
  ME_OPERATE,
  SESSION_OPERATE,
  expectNoHorizontalScrollAt360And320,
  mockJson,
} from "./support/mocks.js";

const lease: LeaseResponse = {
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
};

/** GAP-354: the reason used to be drawn under the button on a 360×640 phone, so a refused close looked like nothing had happened. */
test("why a close was refused is brought into view, clear of the button", async ({ page }) => {
  await mockJson(page, "**/api/me", 200, ME_OPERATE);
  await mockJson(page, "**/api/session", 200, SESSION_OPERATE);
  await mockJson(page, "**/api/customer/c1", 200, { id: "c1", name: "Nimal Perera" });
  await mockJson(page, "**/api/lease/l1", 200, lease);
  await mockJson(page, "**/api/lease/l1/close", 409, {
    code: "PERIOD_CLOSED",
    error:
      "The rental was not closed. Some of the deposit was used for rent after this closing date, " +
      "in a month that is now closed, so it cannot be put back",
    requestId: "r",
  });
  await page.goto("/leases/l1/close");
  // The longest form: the reading's own fields are open too.
  await page.getByLabel("Read the closing odometer now").check();
  await page.getByLabel("Closing odometer (km)").fill("9000");
  await page.getByRole("button", { name: "At return" }).click();
  await page.getByRole("button", { name: "Charge the full period" }).click();
  const stop = page.getByRole("button", { name: "Stop the clock" });
  await stop.click();

  const reason = page.getByRole("alert").filter({ hasText: "The rental was not closed" });
  await expect(reason).toBeInViewport({ ratio: 1 });
  // In the viewport is not enough: the button's bar covers the foot of it.
  await expect
    .poll(async () => {
      const [words, button] = [await reason.boundingBox(), await stop.boundingBox()];
      if (words === null || button === null) return false;
      return words.y >= 0 && words.y + words.height <= button.y;
    })
    .toBe(true);
  await expect(stop).toBeEnabled();
  await expectNoHorizontalScrollAt360And320(page);
});
