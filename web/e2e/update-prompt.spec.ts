import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { expect, test as base, type Page } from "@playwright/test";
import { openHomeWith, QUIET_DAY } from "./support/homeWorkload.js";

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

const words = (page: Page) => page.getByText("A new version is ready.");
const reload = (page: Page) => page.getByRole("button", { name: "Reload the app" });
const version = (page: Page) => page.locator('meta[name="v"]').getAttribute("content");
const comeBackToTheTab = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

/** Home, open and under the control of its own version's worker. */
async function openTab(page: Page) {
  await openHomeWith(page, QUIET_DAY);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

test("a tab open across a deploy says so, stays as it is, and reloads into the new version", async ({
  page,
  site,
}) => {
  await openTab(page);
  await comeBackToTheTab(page);
  await expect(words(page)).toBeHidden();
  expect(await version(page)).toBe("1");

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
  await comeBackToTheTab(page);
  await expect(words(page)).toBeHidden();
  site.setReachable(true);
  await context.setOffline(false);
  await expect(reload(page)).toBeVisible();
});
