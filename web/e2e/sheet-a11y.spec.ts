import { expect, test, type Page } from "@playwright/test";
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
const WAYS_OUT = ["Escape", "Close"] as const;

async function press(page: Page, name: string) {
  const button = page.getByRole("button", { name, exact: true });
  await button.focus();
  await page.keyboard.press("Enter");
}

async function closeTopSheet(page: Page, title: string, way: (typeof WAYS_OUT)[number]) {
  const sheet = page.getByRole("dialog", { name: title, exact: true });
  await expect(sheet).toBeVisible();
  // The sheet or menu it replaced has finished leaving, and Radix has had a
  // frame to hand Escape over to this one; pressed sooner, the key is lost.
  await expect(page.locator('[role="dialog"][data-state="closed"]')).toHaveCount(0);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  if (way === "Escape") await page.keyboard.press("Escape");
  else {
    await sheet.getByRole("button", { name: "Close", exact: true }).focus();
    await page.keyboard.press("Enter");
  }
  await expect(sheet).toHaveCount(0);
}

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
}
