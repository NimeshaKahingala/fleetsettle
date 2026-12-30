import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { expect, test as base, type Page } from "@playwright/test";
import { openHomeWith, QUIET_DAY } from "./support/homeWorkload.js";
import { mockJson, mockOperateDashboardEndpoints } from "./support/mocks.js";
import { mockVehicles } from "./support/vehicles.js";

/**
 * GAP-266 / M-55, against the real generated service worker in a real browser.
 *
 * The suite's own server has one build and cannot be deployed to, so this
 * serves the same `dist` itself. "Deploy" changes `index.html`, and its
 * revision in `sw.js`, which is what a new build does; the browser then finds,
 * installs and activates the new worker with nothing about it simulated.
 */
const DIST = join(import.meta.dirname, "..", "dist");
const TYPES: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};

interface Site {
  origin: string;
  deploy: () => void;
  /** Playwright's offline switch does not reach the browser's own check for a new worker; this does. */
  setReachable: (reachable: boolean) => void;
}

const test = base.extend<{ site: Site }>({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires the destructured first argument
  site: async ({}, use) => {
    let version = 1;
    let answering = true;
    const server = createServer((request, response) => {
      if (!answering) {
        request.socket.destroy();
        return;
      }
      const { pathname } = new URL(request.url ?? "/", "http://localhost");
      // Any address the app draws is answered with the app, as the real server does.
      const file = extname(pathname) === "" ? "/index.html" : pathname;
      void readFile(join(DIST, file))
        .then((bytes) => {
          let body: Buffer | string = bytes;
          if (file === "/index.html") {
            body = bytes
              .toString()
              .replace("<head>", `<head><meta name="v" content="${version.toString()}">`);
          } else if (file === "/sw.js") {
            body = bytes
              .toString()
              .replace(/(url:"index\.html",revision:")/, `$1v${version.toString()}-`);
          }
          response.writeHead(200, {
            "Content-Type": TYPES[extname(file)] ?? "text/plain",
            "Cache-Control": "no-cache",
          });
          response.end(body);
        })
        .catch(() => response.writeHead(404).end());
    });
    await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
    const { port } = server.address() as AddressInfo;
    await use({
      origin: `http://localhost:${port.toString()}`,
      deploy: () => {
        version += 1;
      },
      setReachable: (reachable) => {
        answering = reachable;
      },
    });
    server.closeAllConnections();
    server.close();
  },
  baseURL: async ({ site }, use) => use(site.origin),
});

const REFUSED = {
  code: "VALIDATION_ERROR",
  error: "Request failed validation",
  requestId: "req-1",
};

const words = (page: Page) => page.getByText("A new version is ready.");
const reload = (page: Page) => page.getByRole("button", { name: "Reload the app" });
const version = (page: Page) => page.locator('meta[name="v"]').getAttribute("content");
const comeBackToTheTab = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

/** Waits for the browser's own answer: whether it could ask, and with nothing new left to install. */
const askForNewVersion = (page: Page) =>
  page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return registration!.update().then(
      (now) => (now.installing ?? now.waiting) === null,
      () => "unreachable",
    );
  });
const settled = (page: Page) =>
  page.waitForFunction(() => navigator.serviceWorker.controller !== null);

/** Home, open and under the control of its own version's worker. */
async function openTab(page: Page) {
  await openHomeWith(page, QUIET_DAY);
  await settled(page);
}

test("a tab open across a deploy says so, stays as it is, and reloads into the new version", async ({
  page,
  site,
}) => {
  await openTab(page);
  expect(await askForNewVersion(page)).toBe(true);
  await expect(words(page)).toBeHidden();

  site.deploy();
  await comeBackToTheTab(page);
  await expect(words(page)).toBeVisible();
  expect(await version(page)).toBe("1");

  // Under the content and above the tab bar, covering neither.
  const row = (await words(page).locator("..").boundingBox())!;
  const nav = (await page.getByRole("navigation").boundingBox())!;
  expect(row.y + row.height).toBeCloseTo(nav.y, 0);
  const button = (await reload(page).boundingBox())!;
  expect(button.height).toBeGreaterThanOrEqual(44);
  expect(button.width).toBeGreaterThanOrEqual(44);
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }

  await reload(page).focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => version(page)).toBe("2");
  await expect(words(page)).toBeHidden();
});

test("a deploy while a sheet is open offers no reload until the sheet is closed", async ({
  page,
  site,
}) => {
  await openTab(page);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  site.deploy();
  await comeBackToTheTab(page);
  await expect(words(page)).toBeAttached();
  await expect(page.getByText("Reload the app")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(reload(page)).toBeVisible();
});

test("a phone that was offline across the deploy finds out when it is back", async ({
  page,
  context,
  site,
}) => {
  await openTab(page);
  await context.setOffline(true);
  site.setReachable(false);
  site.deploy();
  expect(await askForNewVersion(page)).toBe("unreachable");
  await expect(words(page)).toBeHidden();
  site.setReachable(true);
  await context.setOffline(false);
  await expect(reload(page)).toBeVisible();
});

/** `v2` is let by the month. */
async function openStartRental(page: Page) {
  await mockOperateDashboardEndpoints(page);
  await mockVehicles(page);
  await mockJson(page, "**/api/mileage-package", 200, []);
  await mockJson(page, "**/api/customer", 200, [
    { id: "c1", customerType: "person", name: "Nimal Perera", mobile: "0771234567" },
  ]);
  await page.goto("/vehicles/v2/lease/new");
  await settled(page);
  await page.getByRole("button", { name: "Choose customer" }).click();
  await page.getByRole("button", { name: /Nimal Perera/ }).click();
  await expect(page.getByRole("button", { name: "Customer: Nimal Perera" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** The new worker is in control and the page has had time to draw what it would say. */
async function deployAndTakeOver(page: Page, site: Site) {
  await page.evaluate(() => {
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      document.documentElement.dataset["tookOver"] = "yes";
    });
  });
  site.deploy();
  await comeBackToTheTab(page);
  await expect(page.locator("html[data-took-over]")).toBeAttached();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

test("a rental being started is never offered a reload, from its first step to its last", async ({
  page,
  site,
}) => {
  await openStartRental(page);
  const next = page.getByRole("button", { name: "Next" });
  const before = await next.boundingBox();
  await deployAndTakeOver(page, site);
  await expect(words(page)).toHaveCount(0);
  expect(await next.boundingBox()).toEqual(before);

  await next.click();
  await page.getByRole("button", { name: "Enter monthly amount" }).click();
  for (const key of ["5", "0", "0", "0"]) {
    await page.getByRole("dialog").getByRole("button", { name: key, exact: true }).click();
  }
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  for (let step = 2; step <= 6; step += 1) await next.click();
  await expect(page.getByText("Ready to start this rental for Nimal Perera")).toBeVisible();
  await expect(words(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Home" }).click();
  await expect(reload(page)).toBeVisible();
});

test("a deploy on the last step of a rental says nothing, and a refused save there says why", async ({
  page,
  site,
}) => {
  await openStartRental(page);
  const next = page.getByRole("button", { name: "Next" });
  await next.click();
  await page.getByRole("button", { name: "Enter monthly amount" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  for (let step = 2; step <= 6; step += 1) await next.click();
  const start = page.getByRole("button", { name: "Start rental" });
  const before = await start.boundingBox();
  await deployAndTakeOver(page, site);
  await expect(words(page)).toHaveCount(0);

  await mockJson(page, "**/api/lease", 400, REFUSED);
  await start.click();
  await expect(page.getByText(/This may not save until you leave this screen/)).toBeVisible();
  await expect(reload(page)).toHaveCount(0);
  expect(await start.boundingBox()).toEqual(before);
  await page.getByRole("button", { name: "Home" }).click();
  await expect(reload(page)).toBeVisible();
});

test("a tap meant for a bottom button does not reload when the row takes its place", async ({
  page,
  site,
}) => {
  await openTab(page);
  // As the button is drawn, at the very point it is drawn: a finger already on its way down.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const button = [...document.querySelectorAll("button")].find(
        (one) => one.textContent === "Reload the app",
      );
      if (button === undefined) return;
      observer.disconnect();
      document.documentElement.dataset["tapped"] = "yes";
      button.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await deployAndTakeOver(page, site);
  await expect(page.locator("html[data-tapped]")).toBeAttached();
  await page.waitForTimeout(600);
  expect(await version(page)).toBe("1");
  await reload(page).click();
  await expect.poll(() => version(page)).toBe("2");
});

test("a receipt photo that failed to send is named before the reload that would lose it", async ({
  page,
  site,
}) => {
  await openTab(page);
  await mockJson(page, "**/api/vehicle", 200, []);
  await mockJson(page, "**/api/business-member", 200, []);
  await mockJson(page, "**/api/expense", 201, { id: "e1" });
  await mockJson(page, "**/api/attachment?**", 503, {
    code: "INTERNAL_ERROR",
    error: "Unavailable",
    requestId: "req-1",
  });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: /^Expense/ }).click();
  const sheet = page.getByRole("dialog", { name: /expense/i });
  await sheet.getByRole("button", { name: "Enter amount" }).click();
  const pad = page.getByRole("dialog", { name: "Amount" });
  await pad.getByRole("button", { name: "5", exact: true }).click();
  await pad.getByRole("button", { name: "Save" }).click();
  await sheet.getByRole("button", { name: /category/i }).click();
  await page.getByRole("button", { name: "Servicing" }).click();
  await sheet.getByRole("button", { name: /More/ }).click();
  await sheet
    .getByLabel("Add a photo file input")
    .setInputFiles(join(DIST, "icons", "icon-192.png"));
  await expect(sheet.getByRole("button", { name: "Retake photo photo" })).toBeVisible();
  const failed = page.waitForResponse("**/api/attachment?**");
  await sheet.getByRole("button", { name: "Record expense" }).click();
  await failed;
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await deployAndTakeOver(page, site);
  await expect(
    page.getByText(/A receipt photo has not been sent, and reloading loses it\./),
  ).toBeVisible();
  await expect(reload(page)).toBeVisible();
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

/** A daily lease filled in on `v1`, ready for "Start daily lease". */
async function fillDailyLease(page: Page) {
  await mockOperateDashboardEndpoints(page);
  await mockVehicles(page);
  await mockJson(page, "**/api/driver", 200, [
    { id: "d1", name: "Sunil Perera", mobile: "0771234567" },
  ]);
  await page.goto("/vehicles/v1/daily-lease/new");
  await settled(page);
  await page.getByRole("button", { name: "Choose driver" }).click();
  await page.getByRole("button", { name: /Sunil Perera/ }).click();
  await page.getByRole("button", { name: "Enter daily lease amount" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}
const startDailyLease = (page: Page) => page.getByRole("button", { name: "Start daily lease" });

test("a refusal from an earlier visit says nothing on the same form opened afresh", async ({
  page,
  site,
}) => {
  await fillDailyLease(page);
  await mockJson(page, "**/api/daily-lease", 400, REFUSED);
  await startDailyLease(page).click();
  await expect(page.getByText("Request failed validation")).toBeVisible();
  await page.getByRole("button", { name: "Home" }).click();
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("button", { name: "Choose driver" })).toBeVisible();
  // The refusal set off a check of its own; the deploy must come after it, not during.
  await askForNewVersion(page);
  await deployAndTakeOver(page, site);
  await expect(words(page)).toHaveCount(0);
});

test("a refusal that arrives after the person has moved on does not mark the next form", async ({
  page,
  site,
}) => {
  await fillDailyLease(page);
  await mockJson(page, "**/api/customer", 200, []);
  await mockJson(page, "**/api/mileage-package", 200, []);
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("**/api/daily-lease", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await held;
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify(REFUSED),
    });
  });
  await startDailyLease(page).click();
  await page.evaluate(() => {
    history.pushState(null, "", "/vehicles/v2/lease/new");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page.getByRole("button", { name: "Choose customer" })).toBeVisible();
  const refused = page.waitForResponse((response) => response.status() === 400);
  answer();
  await (await refused).finished();
  // The refusal set off a check of its own; the deploy must come after it, not during.
  await askForNewVersion(page);
  await deployAndTakeOver(page, site);
  await expect(words(page)).toHaveCount(0);
});

test("a lease already being closed is held back from the step it resumes at", async ({
  page,
  site,
}) => {
  await mockOperateDashboardEndpoints(page);
  await mockVehicles(page);
  await mockJson(page, "**/api/lease/l1", 200, {
    id: "l1",
    vehicleId: "v2",
    customerId: "c1",
    status: "closing",
    startDate: "2026-01-12",
    endDate: null,
    billingDay: 12,
    rentAmountMinor: "7000000",
    mileageDailyLimitKm: null,
    mileageExcessRateMinor: null,
    reminderDaysBefore: 3,
  });
  await mockJson(page, "**/api/customer/c1", 200, { id: "c1", name: "Nimal Perera" });
  await mockJson(page, "**/api/lease/l1/closure-summary", 200, {
    unpaidObligations: [],
    totalUnpaidMinor: "0",
    openIncidents: [],
  });
  await mockJson(page, "**/api/lease/l1/deposit", 200, null);
  await page.goto("/leases/l1/close");
  await settled(page);
  await expect(page.getByText("Step 2 of 5")).toBeVisible();
  await expect(page.getByText("Total unpaid")).toBeVisible();
  const next = page.getByRole("button", { name: "Next" });
  const before = await next.boundingBox();
  await deployAndTakeOver(page, site);
  await expect(words(page)).toHaveCount(0);
  expect(await next.boundingBox()).toEqual(before);
});
