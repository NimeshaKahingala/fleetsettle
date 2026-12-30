import { addDays, businessToday } from "@fleetsettle/shared";
import { expect, test, type Page } from "@playwright/test";
import { lease, openRecordableHome } from "./support/homeWorkload.js";
import {
  expectNoHorizontalScrollAt360And320,
  mockJson,
  mockOperateDashboardEndpoints,
} from "./support/mocks.js";
import { mockVehicles } from "./support/vehicles.js";

/**
 * GAP-271: a tab opened before midnight in Colombo, and a save whose answer
 * never comes. 18:30 UTC is midnight there.
 */
const WORDS =
  "The server didn't answer, so this may have been saved. Check what is recorded before saving it again.";
const BEFORE = new Date("2026-12-31T18:28:00Z");
const AFTER = new Date("2026-12-31T18:31:00Z");

async function openFuel(page: Page) {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: /^Fuel/ }).click();
  const sheet = page.getByRole("dialog", { name: "Log a fuel fill" });
  await sheet.getByRole("button", { name: "Enter amount" }).click();
  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  return sheet;
}

for (const size of [
  { width: 360, height: 640 },
  { width: 1280, height: 800 },
]) {
  test(`at ${size.width.toString()}px: the fuel sheet shows the new day, and a lost answer is not called a failure`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.clock.install({ time: BEFORE });
    await mockVehicles(page);
    await mockOperateDashboardEndpoints(page);
    await mockJson(page, "**/api/day-record", 200, []);
    const sent: Record<string, unknown>[] = [];
    let connected = true;
    await page.route("**/api/**", async (route) => {
      if (connected) return route.fallback();
      if (route.request().method() === "POST") {
        sent.push(route.request().postDataJSON() as Record<string, unknown>);
      }
      return route.abort();
    });
    await page.goto("/vehicles/v2");
    await expect(page.getByRole("heading", { name: "WP CAB-1002" })).toBeVisible();

    await page.clock.setSystemTime(AFTER);
    const sheet = await openFuel(page);
    await expect(sheet.getByLabel(/^Date: Fri,? 1 Jan/)).toHaveValue("2027-01-01");
    await page.screenshot({ path: test.info().outputPath("fuel.png") });

    connected = false;
    await sheet.getByRole("button", { name: "Log fuel fill" }).click();
    await expect(sheet.getByText(WORDS)).toBeVisible();
    // Longer than every retry a read makes: the sheet, and what was typed, must outlast them.
    await page.clock.fastForward(30_000);
    await page.waitForTimeout(300);
    await expect(sheet.getByText(WORDS)).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Rs 0.05" })).toBeVisible();
    await sheet.getByText(WORDS).scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("lost.png") });

    // Tried again from the same sheet, it is the same entry.
    await sheet.getByRole("button", { name: "Log fuel fill" }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[0]).toMatchObject({ spentOn: "2027-01-01" });

    if (size.width === 360) await expectNoHorizontalScrollAt360And320(page);

    // Back online, closing the sheet reads again what is behind it.
    connected = true;
    await expect(sheet.getByRole("button", { name: "Log fuel fill" })).toBeEnabled();
    const costs = page.waitForRequest("**/api/vehicle/v2/expense");
    await page.keyboard.press("Escape");
    await costs;
  });
}

test("M-58: the first tap after midnight on Home records the day its card showed", async ({
  page,
}) => {
  const midnight = Date.parse(`${addDays(businessToday(), -1)}T18:30:00Z`);
  await page.clock.install({ time: new Date(midnight - 120_000) });
  const home = await openRecordableHome(page, { today: [lease(1, "Nimal Silva")] });
  const paid = page.getByRole("button", { name: "Paid in full" });
  await expect(paid).toBeVisible();
  await page.clock.setFixedTime(new Date(midnight + 120_000));
  await paid.click();
  await expect.poll(() => home.writes.length).toBe(1);
  expect(home.writes[0]).toContain(addDays(businessToday(), -1));
});
