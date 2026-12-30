import { expect, test, type Locator, type Page } from "@playwright/test";
import { closeTopSheet, press, waitUntilTopSheetTakesKeys, WAYS_OUT } from "./support/keyboard.js";
import { ME_OPERATE, SESSION_OPERATE, mockJson } from "./support/mocks.js";
import { mockVehicles } from "./support/vehicles.js";

/**
 * GAP-50 — found 6 August 2026 driving a real browser against QA, twice in
 * twenty minutes, and reproduced here so it stays found.
 *
 * Chrome refuses to apply `aria-hidden` to an element that contains the
 * focused one and says so in the console: *"Blocked aria-hidden on an element
 * because its descendant retained focus."* It is a real WCAG problem, not a
 * lint opinion — the fix Chrome applies on our behalf is to ignore the
 * `aria-hidden`, which leaves the whole background exposed to a screen reader
 * while a modal sheet is open.
 *
 * This has to be an e2e test rather than a unit one: the message comes from
 * the browser's own accessibility layer, and jsdom has neither. It arrives via
 * CDP's `Log` domain rather than `Runtime.consoleAPICalled`, so
 * `page.on("console")` does **not** see it — hence the explicit CDP session
 * below. That difference is the whole reason this class of bug survived every
 * previous automated pass.
 */

/**
 * Collects console output **with the accessibility tree switched on**.
 *
 * `Accessibility.enable` is the load-bearing line and it is not optional:
 * headless Chromium computes the a11y tree lazily, and with no client asking
 * for it the `aria-hidden` check never runs and the warning is never emitted.
 * Verified both ways before this test was written — the same deliberate
 * violation produces nothing without it and two entries with it. A version of
 * this test that omits it passes against known-broken code, which is worse
 * than having no test at all.
 */
async function collectConsoleWithA11y(page: Page): Promise<string[]> {
  const entries: string[] = [];
  const session = await page.context().newCDPSession(page);
  await session.send("Log.enable");
  await session.send("Accessibility.enable");
  session.on("Log.entryAdded", ({ entry }) => entries.push(entry.text));
  page.on("console", (message) => entries.push(message.text()));
  return entries;
}

function ariaHiddenWarnings(entries: string[]): string[] {
  return entries.filter((text) => /aria-hidden/i.test(text));
}

test("opening and closing a sheet leaves no aria-hidden-on-focused-element warning", async ({
  page,
}) => {
  const log = await collectConsoleWithA11y(page);

  await mockJson(page, "**/api/me", 200, ME_OPERATE);
  await mockJson(page, "**/api/session", 200, SESSION_OPERATE);
  await mockJson(page, "**/api/vehicle", 200, []);

  await page.goto("/vehicles");

  // The violation fires on **open**, not close, which is the opposite of what
  // GAP-50 was first written up as. vaul defaults `autoFocus` to `false` and
  // calls `preventDefault()` on Radix's open-auto-focus, so focus never moves
  // into the drawer — it stays on the trigger, which Radix then marks
  // `aria-hidden` along with the rest of the background.
  await page.getByRole("button", { name: "Add a vehicle" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  expect(ariaHiddenWarnings(log)).toEqual([]);
});

test("a sheet opened from inside another sheet is clean too", async ({ page }) => {
  const log = await collectConsoleWithA11y(page);

  await mockJson(page, "**/api/me", 200, ME_OPERATE);
  await mockJson(page, "**/api/session", 200, SESSION_OPERATE);
  await mockJson(page, "**/api/driver", 200, []);
  await mockJson(page, "**/api/customer", 200, []);

  await page.goto("/people");

  // The stacked case, and the one that reproduced live with a Radix-generated
  // dialog div named as the offending ancestor rather than a plain button —
  // `ActionSheet` is built on `Sheet`, so the depth doubles the layers Radix
  // has to hide and unhide. `ActionSheet`'s row closes the chooser and opens
  // the form sheet, so both transitions are exercised in one pass.
  // Scoped to the app bar: the tab bar carries its own `＋` quick-add, also
  // named "Add", and an unscoped locator matches both.
  await page.locator("header").getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Add a driver" }).click();
  await expect(page.getByRole("heading", { name: "Add a driver" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();

  expect(ariaHiddenWarnings(log)).toEqual([]);
});

test("focus returns to the control that opened the sheet", async ({ page }) => {
  await mockJson(page, "**/api/me", 200, ME_OPERATE);
  await mockJson(page, "**/api/session", 200, SESSION_OPERATE);
  await mockJson(page, "**/api/vehicle", 200, []);

  await page.goto("/vehicles");

  await page.getByRole("button", { name: "Add a vehicle" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();

  // The half of GAP-50's fix most at risk from the fix itself: silencing the
  // warning by dropping focus to <body> trades a console message for a real
  // keyboard-navigation regression. `Sheet`'s own doc comment promises focus
  // restore (M-23), so it is asserted rather than assumed.
  await expect(page.getByRole("button", { name: "Add a vehicle" })).toBeFocused();
});

/**
 * GAP-252: the opener is gone by the time the sheet closes. Driven by
 * keyboard, because that is who loses their place. One test per kind of
 * route, not per sheet: the way back is decided in `lib/returnFocus.ts`.
 */
const SIZES = [
  { width: 360, height: 640 },
  { width: 1280, height: 800 },
];

for (const size of SIZES) {
  for (const way of WAYS_OUT) {
    const how = `at ${size.width.toString()}px, by ${way}`;

    test(`${how}: a sheet opened from a menu gives focus back to the menu's own button`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await mockVehicles(page);
      await page.goto("/vehicles/v1");
      await press(page, "Vehicle actions");
      await press(page, "Edit details");
      await closeTopSheet(page, "Edit vehicle details", way);
      await expect(page.getByRole("button", { name: "Vehicle actions" })).toBeFocused();
    });

    test(`${how}: sheets opened from sheets give focus back one step at a time`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await mockVehicles(page);
      await mockJson(page, "**/api/driver", 200, []);
      await page.goto("/vehicles/v1");
      await press(page, "Vehicle actions");
      await press(page, "Change daily lease driver");
      await press(page, "Choose driver");
      // The picker closes as this opens, taking the button pressed with it.
      await press(page, "Add a new driver");
      await closeTopSheet(page, "Add a driver", way);
      await expect(page.getByRole("button", { name: "Choose driver" })).toBeFocused();

      await closeTopSheet(page, "Change driver", way);
      await expect(page.getByRole("button", { name: "Vehicle actions" })).toBeFocused();
    });
  }

  test(`at ${size.width.toString()}px, a sheet that leaves with its screen puts focus on the next one`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await mockVehicles(page);
    await page.goto("/vehicles");
    await page.getByRole("button", { name: /CAB-1002/ }).click();
    await press(page, "Vehicle actions");
    await press(page, "Edit details");
    await expect(page.getByRole("dialog", { name: "Edit vehicle details" })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Alone on a phone, the screen's heading; beside a detail, the list's pane.
    await expect(page.locator(":focus")).toHaveAccessibleName("Vehicles");
  });
  test(`at ${size.width.toString()}px, New trip puts focus on the trip's own screen, not back on ＋`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await mockVehicles(page);
    await page.goto("/vehicles");
    await page.locator("nav").getByRole("button", { name: "Add", exact: true }).focus();
    await page.keyboard.press("Enter");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^New trip/ })
      .focus();
    await page.keyboard.press("Enter");
    await press(page, "WP CAB-1002");
    await expect(page).toHaveURL(/\/vehicles\/v2\/trip\/new$/);
    await expect(page.locator('[role="dialog"]')).toHaveCount(0);
    await expect(page.locator("header h1")).toBeFocused();
  });

  test(`at ${size.width.toString()}px, closing a sheet leaves the page where it was scrolled`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const row = await openVehicleWithExpense(page);
    // All but the top 20px of the row is below the edge of the scroll region.
    const before = await scrollSoThatTopIs(row, "20px above the bottom edge");
    const { x, y } = (await row.boundingBox()) ?? { x: 0, y: 0 };
    await page.mouse.click(x + 30, y + 10);
    await page.getByRole("dialog").getByRole("button", { name: "Void", exact: true }).click();
    await closeTopSheet(page, "Void expense", "Close");
    await expect(row).toBeFocused();
    expect(await scrollTopAround(row)).toBe(before);
  });

  test(`at ${size.width.toString()}px, an opener that has gone out of view is brought back for the keyboard`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const row = await openVehicleWithExpense(page);
    await row.focus();
    await page.keyboard.press("Enter");
    // Within the menu: the vehicle's loan payment has a Void of its own.
    await page.getByRole("dialog").getByRole("button", { name: "Void", exact: true }).focus();
    await page.keyboard.press("Enter");
    // Stands in for a turned phone, or rows arriving above it, while the sheet is up.
    await scrollSoThatTopIs(row, "past the bottom edge");
    await expect(row).not.toBeInViewport();
    await closeTopSheet(page, "Void expense", "Escape");
    await expect(row).toBeFocused();
    await expect(row).toBeInViewport({ ratio: 1 });
  });

  test(`at ${size.width.toString()}px, an opener that has gone out of view stays there for the mouse`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const row = await openVehicleWithExpense(page);
    await row.click();
    await page.getByRole("dialog").getByRole("button", { name: "Void", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Void expense" });
    await expect(sheet).toBeVisible();
    const before = await scrollSoThatTopIs(row, "past the bottom edge");
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(row).toBeFocused();
    expect(await scrollTopAround(row)).toBe(before);
  });
}

test("going back to another vehicle closes a sheet opened from the list, and leaves focus in the list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await mockVehicles(page);
  await page.goto("/vehicles");
  const list = page.getByRole("region", { name: "Vehicles", exact: true });
  await list.getByRole("button", { name: /CAB-1002/ }).click();
  await list.getByRole("button", { name: /CAB-1003/ }).click();
  // The address changes before the list knows of it, and the list closes this
  // sheet whenever the chosen vehicle changes: opened too soon, it would go.
  await expect(list.locator("[aria-current]")).toContainText("CAB-1003");
  await press(page, "Add a vehicle");
  await expect(page.getByRole("dialog", { name: "Add a vehicle" })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/v2$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(list.getByRole("heading", { name: "Vehicles", exact: true })).toBeFocused();
});

const EXPENSE = {
  id: "e1",
  vehicleId: "v1",
  tripId: null,
  incidentId: null,
  category: "repairs",
  amountMinor: "800000",
  spentOn: "2026-12-20",
  borneBy: "us",
  borneByDriverId: null,
  borneByCustomerId: null,
  paidByUserId: null,
  litres: null,
  note: null,
  odometerReadingId: null,
  odometerReadingKm: null,
  odometerReadingSource: null,
  replacesId: null,
  voidedAt: null,
  voidedReason: null,
};

async function openVehicleWithExpense(page: Page): Promise<Locator> {
  await mockVehicles(page);
  await mockJson(page, "**/api/vehicle/v1/expense", 200, [EXPENSE]);
  await mockJson(page, "**/api/attachment?*", 200, []);
  await page.goto("/vehicles/v1");
  await expect(page.getByText("Payments · 1")).toBeVisible();
  // A section landing late above the row would move the scroll position itself.
  await page.waitForLoadState("networkidle");
  // By text, not role: an open sheet hides the row from the accessibility tree.
  const row = page.locator("button", { hasText: /^Repairs/ });
  await expect(row).toBeVisible();
  return row;
}

function scrollTopAround(row: Locator): Promise<number> {
  return row.evaluate((el) => el.closest(".overflow-y-auto")?.scrollTop ?? -1);
}

async function scrollSoThatTopIs(
  row: Locator,
  where: "20px above the bottom edge" | "past the bottom edge",
): Promise<number> {
  const overlap = where === "past the bottom edge" ? -10 : 20;
  await row.evaluate((el, px) => {
    const region = el.closest(".overflow-y-auto");
    if (region === null) throw new Error("the row is in no scroll region");
    region.scrollTop += el.getBoundingClientRect().top - region.getBoundingClientRect().bottom + px;
  }, overlap);
  return scrollTopAround(row);
}

/** Voids the vehicle's one expense by keyboard, and holds back the list that no longer has it. */
async function voidExpenseByKeyboard(page: Page, refreshTakes: number): Promise<Locator> {
  const row = await openVehicleWithExpense(page);
  await page.route("**/api/expense/e1/void", async (route) => {
    await page.route("**/api/vehicle/v1/expense", async (refresh) => {
      await new Promise((done) => setTimeout(done, refreshTakes));
      const voided = { voidedAt: "2026-12-21T04:00:00Z", voidedReason: "Entered twice" };
      await refresh.fulfill({ status: 200, json: [{ ...EXPENSE, ...voided }] });
    });
    await route.fulfill({ status: 200, json: { id: "e1" } });
  });
  await row.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "Void", exact: true }).focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Void expense" });
  await sheet.getByLabel("Reason").fill("Entered twice");
  await sheet.getByRole("button", { name: "Void expense" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  return row;
}

/** GAP-265: the refresh after a save lands once the sheet has closed and focus has gone back. */
for (const delay of [0, 600, 2000]) {
  test(`a void whose refresh takes ${delay.toString()}ms leaves focus on the row's section, not the top of the page`, async ({
    page,
  }) => {
    const row = await voidExpenseByKeyboard(page, delay);
    if (delay === 2000) await expect(row).toBeFocused();

    await expect(row).toHaveCount(0);
    const heading = page.getByRole("heading", { name: "Costs · 0" });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ ratio: 1 });
  });
}

for (const by of ["Home", "the wheel"]) {
  test(`someone who has scrolled away by ${by} is not pulled back when the refresh lands`, async ({
    page,
  }) => {
    const row = await voidExpenseByKeyboard(page, 2500);
    await expect(row).toBeFocused();
    const heading = page.getByRole("heading", { name: "Costs · 0" });
    const region = page.locator(".overflow-y-auto", { has: page.getByText("Registration") });
    const scrollTop = () => region.evaluate((el) => el.scrollTop);
    expect(await scrollTop()).toBeGreaterThan(0);
    if (by === "Home") await page.keyboard.press("Home");
    else {
      await page.mouse.move(180, 300);
      await page.mouse.wheel(0, -5000);
    }
    await expect.poll(scrollTop).toBe(0);
    await expect(row).toBeVisible(); // The refresh has not landed yet.

    await expect(heading).toBeFocused();
    expect(await scrollTop()).toBe(0);
  });
}

for (const way of [...WAYS_OUT, "outside"] as const) {
  test(`the centred dialog, closed by ${way}, gives focus back to its button`, async ({ page }) => {
    await mockJson(page, "**/api/session", 200, SESSION_OPERATE);
    await mockJson(page, "**/api/payment", 200, []);
    await mockJson(page, "**/api/accounting-period/checklist", 200, {
      period: { id: "p1", periodStart: "2026-12-01", periodEnd: "2026-12-31" },
      checklist: {
        unconfirmedDays: 0,
        openTrips: 0,
        unreconciledAdvances: 0,
        pendingObligations: 0,
        openIncidents: 0,
      },
    });
    await page.goto("/period/close");
    await press(page, "Close this month");
    const title = "Close 1 December 2026 – 31 December 2026 permanently";
    if (way === "outside") {
      await waitUntilTopSheetTakesKeys(page, title);
      await page.mouse.click(180, 20);
      await expect(page.getByRole("dialog")).toHaveCount(0);
    } else {
      await closeTopSheet(page, title, way);
    }
    await expect(page.getByRole("button", { name: "Close this month" })).toBeFocused();
  });
}

for (const way of WAYS_OUT) {
  test(`a receipt photo, closed by ${way}, gives focus back to its thumbnail`, async ({ page }) => {
    await openVehicleWithExpense(page);
    const photo = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );
    await mockJson(page, "**/api/attachment?*", 200, [{ id: "r1", sizeBytes: photo.length }]);
    await page.route("**/api/attachment/r1", (route) =>
      route.fulfill({ status: 200, contentType: "image/png", body: photo }),
    );
    await page.reload();
    await press(page, "1 receipt");
    const thumbnail = page.getByRole("button", { name: "Receipt 1 of 1" });
    await thumbnail.focus();
    await page.keyboard.press("Enter");
    const viewer = await waitUntilTopSheetTakesKeys(page, "Receipt");
    if (way === "Escape") await page.keyboard.press("Escape");
    else await viewer.getByRole("button", { name: "Close receipt view" }).click();
    await expect(viewer).toHaveCount(0);
    await expect(thumbnail).toBeFocused();
  });
}
