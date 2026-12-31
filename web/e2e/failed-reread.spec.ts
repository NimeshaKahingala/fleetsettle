import { expect, test, type Page } from "@playwright/test";
import { earlierDay, lease, openHomeWith } from "./support/homeWorkload.js";
import {
  expectNoHorizontalScrollAt360And320,
  mockJson,
  mockOperateDashboardEndpoints,
} from "./support/mocks.js";
import { mockVehicles } from "./support/vehicles.js";

/**
 * GAP-321 and GAP-343: what a screen shows, and what has been typed on it, when
 * the person comes back to the tab and it cannot be read again.
 */
const MAY_HAVE_BEEN_SAVED =
  "The server didn't answer, so this may have been saved. Check what is recorded before saving it again.";
const START = new Date("2026-12-30T18:40:00Z");
const READ = "What is shown was read on 31 Dec 2026, 00:10 and may have changed.";

type Fault = "none" | "dead" | "signed out" | "broken";

/** What becomes of every request from now on. */
async function server(page: Page) {
  const state = { fault: "none" as Fault, reads: [] as string[], writes: 0 };
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    if (request.method() === "GET") state.reads.push(new URL(request.url()).pathname);
    else state.writes += 1;
    if (state.fault === "none") return route.fallback();
    if (state.fault === "dead" || request.method() !== "GET") return route.abort();
    const [status, code] =
      state.fault === "broken" ? [500, "INTERNAL_ERROR"] : [401, "INVALID_TOKEN"];
    return route.fulfill({ status, json: { code, error: "No", requestId: "r1" } });
  });
  return state;
}

/** Leaving the app and coming back, as the browser tells the page of it. */
const comeBack = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));

/** In steps, so that each retry has its turn. */
async function secondsPass(page: Page, seconds: number) {
  for (let i = 0; i < seconds; i += 5) {
    await page.clock.fastForward(5_000);
    await page.waitForTimeout(60);
  }
}

async function enterFive(page: Page, name: RegExp) {
  await page.getByRole("button", { name }).click();
  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
}

async function fillInDailyLease(page: Page) {
  await page.clock.install({ time: START });
  await mockVehicles(page);
  await mockOperateDashboardEndpoints(page);
  await mockJson(page, "**/api/driver", 200, [{ id: "d1", name: "Sunil", mobile: null }]);
  const api = await server(page);
  await page.goto("/vehicles/v1/daily-lease/new");
  await page.getByRole("button", { name: "Choose driver" }).click();
  await page.getByRole("button", { name: /Sunil/ }).click();
  await enterFive(page, /^Enter .*amount$/);
  return api;
}

async function expectForm(page: Page) {
  await expect(page.getByRole("button", { name: "Rs 0.05" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Sunil/ })).toBeVisible();
}
const start = (page: Page) => page.getByRole("button", { name: "Start daily lease" });

for (const [fault, why] of [
  ["signed out", "You've been signed out."],
  ["dead", "Couldn't refresh."],
] as const) {
  test(`GAP-343: saved with no answer, then back to the tab, ${fault}: the entry and the sentence stay to the end`, async ({
    page,
  }) => {
    const api = await fillInDailyLease(page);
    api.fault = "dead";
    await start(page).click();
    await expect(page.getByText(MAY_HAVE_BEEN_SAVED)).toBeVisible();
    await secondsPass(page, 20);
    api.fault = fault;
    api.reads = [];
    const before = await start(page).boundingBox();
    await comeBack(page);
    await secondsPass(page, 40);
    await expect(page.getByText(MAY_HAVE_BEEN_SAVED)).toBeVisible();
    await expectForm(page);
    await expect(page.getByText(`${why} ${READ}`)).toBeVisible();
    expect(new Set(api.reads)).toEqual(new Set(["/api/session"]));
    // The save button has not moved under the thumb.
    expect(await start(page).boundingBox()).toEqual(before);

    api.fault = "none";
    await comeBack(page);
    await secondsPass(page, 40);
    expect(api.reads).toContain("/api/vehicle/v1");
    await expect(page.getByText(READ)).toHaveCount(0);
    await expect(page.getByText(MAY_HAVE_BEEN_SAVED)).toBeVisible();
    await expectForm(page);
    expect(api.writes).toBe(1);
    await expectNoHorizontalScrollAt360And320(page);
  });
}

test("GAP-343: the fuel sheet, saved with no answer, keeps its entry over a return to the tab", async ({
  page,
}) => {
  await page.clock.install({ time: START });
  await mockVehicles(page);
  await mockOperateDashboardEndpoints(page);
  const api = await server(page);
  await page.goto("/vehicles/v1");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: /^Fuel/ }).click();
  const sheet = page.getByRole("dialog", { name: "Log a fuel fill" });
  const choose = sheet.getByRole("button", { name: "Choose vehicle" });
  if (await choose.isVisible()) {
    await choose.click();
    await page
      .getByRole("button", { name: /CAB-1001/ })
      .last()
      .click();
  }
  await enterFive(page, /^Enter amount$/);
  api.fault = "dead";
  await sheet.getByRole("button", { name: /^(Save|Log|Record)/ }).click();
  await expect(sheet.getByText(MAY_HAVE_BEEN_SAVED)).toBeVisible();
  for (const fault of ["signed out", "dead", "none"] as const) {
    api.fault = fault;
    await comeBack(page);
    await secondsPass(page, 30);
    await expect(sheet.getByText(MAY_HAVE_BEEN_SAVED)).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Rs 0.05" })).toBeVisible();
  }
});

test("GAP-321: with no save at all, a filled-in form stays through a return to the tab that fails", async ({
  page,
}) => {
  const api = await fillInDailyLease(page);
  for (const [fault, why] of [
    ["broken", "Couldn't refresh."],
    ["signed out", "You've been signed out."],
  ] as const) {
    api.fault = fault;
    await comeBack(page);
    await secondsPass(page, 20);
    await expect(page.getByText(`${why} ${READ}`)).toBeVisible();
    await expectForm(page);
  }
});

for (const width of [360, 1280]) {
  test(`GAP-321: at ${width.toString()}px Home keeps its cards where they are, says they are old, and Try again puts it right`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 640 });
    await page.clock.install({ time: START });
    await openHomeWith(page, {
      today: [lease(1, "Nimal Silva")],
      earlier: [earlierDay(1, 1, "Nimal Silva")],
    });
    const paid = page.getByRole("button", { name: "Paid in full" });
    await expect(paid).toHaveCount(2);
    const api = await server(page);
    const before = await paid.first().boundingBox();
    api.fault = "dead";
    await comeBack(page);
    await secondsPass(page, 20);
    const words = page.getByText(`Couldn't refresh. ${READ}`);
    await expect(words).toBeVisible();
    await expect(paid).toHaveCount(2);
    expect(await paid.first().boundingBox()).toEqual(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
    const again = page.getByRole("button", { name: "Try again" });
    expect((await again.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await testInfo.attach("home", { body: await page.screenshot(), contentType: "image/png" });

    api.fault = "none";
    // A second tap where the button was must record nothing.
    const box = await again.boundingBox();
    if (box === null) throw new Error("no button");
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2, { delay: 60 });
    await expect(words).toBeHidden();
    await secondsPass(page, 5);
    expect(api.writes).toBe(0);
    if (width === 360) await expectNoHorizontalScrollAt360And320(page);
  });
}
