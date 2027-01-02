import type { LeaseResponse } from "@fleetsettle/shared/schemas";
import { expect, test, type Page } from "@playwright/test";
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

/** The closing screen, in its longest form: the reading's own fields are open too. */
async function openCloseWithReading(page: Page) {
  await page.goto("/leases/l1/close");
  await page.getByLabel("Read the closing odometer now").check();
  await page.getByLabel("Closing odometer (km)").fill("9000");
  await page.getByRole("button", { name: "At return" }).click();
  await page.getByRole("button", { name: "Charge the full period" }).click();
}

test.beforeEach(async ({ page }) => {
  await mockJson(page, "**/api/me", 200, ME_OPERATE);
  await mockJson(page, "**/api/session", 200, SESSION_OPERATE);
  await mockJson(page, "**/api/customer/c1", 200, { id: "c1", name: "Nimal Perera" });
  await mockJson(page, "**/api/lease/l1", 200, lease);
});

/** GAP-354: the reason used to be drawn under the button on a 360×640 phone, so a refused close looked like nothing had happened. */
test("why a close was refused is brought into view, clear of the button", async ({ page }) => {
  await mockJson(page, "**/api/lease/l1/close", 409, {
    code: "PERIOD_CLOSED",
    error:
      "The rental was not closed. Some of the deposit was used for rent after this closing date, " +
      "in a month that is now closed, so it cannot be put back",
    requestId: "r",
  });
  await openCloseWithReading(page);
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

/** GAP-280 (M-61): the reading is part of the close, so it is fixed at the tap with the rest of it. */
test("a close saved with no connection says so, and is sent as it was at the tap", async ({
  page,
}) => {
  const sent: unknown[] = [];
  await page.route("**/api/lease/l1/close", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({
      status: 200,
      json: {
        finalPeriod: {
          billingPeriodId: "bp1",
          obligationId: "o1",
          periodEnd: "2026-02-11",
          daysCount: 31,
          allowanceKm: 3100,
          amountMinor: "7000000",
        },
        laterRentNotOwed: { periodCount: 1, amountMinor: "7000000" },
        creditUsedMinor: "1500000",
      },
    });
  });
  await mockJson(page, "**/api/lease/l1/closure-summary", 200, {
    unpaidObligations: [],
    totalUnpaidMinor: "0",
    openIncidents: [],
  });
  await mockJson(page, "**/api/lease/l1/deposit", 200, null);
  await openCloseWithReading(page);
  await page.context().setOffline(true);
  await page.getByRole("button", { name: "Stop the clock" }).click();
  await expect(page.getByText(/^Your last entry is waiting for a connection/)).toBeAttached();
  await page.getByLabel("Closing odometer (km)").fill("1");
  await expectNoHorizontalScrollAt360And320(page);

  await page.context().setOffline(false);
  await expect(
    page.getByText("Rs 70,000 of rent for the month after the closing date"),
  ).toBeVisible();
  await expect(
    page.getByText("Rs 15,000 already paid now covers what else they owed."),
  ).toBeVisible();
  expect(sent).toEqual([
    expect.objectContaining({
      finalPeriodMode: "full",
      closingOdometerKm: 9000,
      odometerSource: "at_return",
    }),
  ]);
  await expectNoHorizontalScrollAt360And320(page);
});
