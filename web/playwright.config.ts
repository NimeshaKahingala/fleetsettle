import { defineConfig } from "@playwright/test";

// 4173 unless told otherwise. `E2E_PORT` exists so two checkouts can run the
// suite at once: with one fixed port and `reuseExistingServer` on, the second
// run silently tests the first checkout's build.
const port = process.env["E2E_PORT"] ?? "4173";
const origin = `http://localhost:${port}`;
const ci = Boolean(process.env["CI"]);

// M-1 / UI §4.1: every phase-1 flow completes on 360×640, one thumb, no
// horizontal scroll, and still reflows at 320px. This is the project that
// checks it — the golden viewport, not a device preset that happens to be
// close.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: ci,
  // No retries, in CI either. A test that passes on the second attempt is a
  // race in the test or in the app, and a retry reports it as green.
  retries: 0,
  // Two is what a private repository's runner has cores for. Stated rather
  // than left to Playwright's default (half the cores, so one here).
  ...(ci ? { workers: 2 } : {}),
  reporter: ci ? [["list"], ["github"], ["html", { open: "never" }]] : "html",
  use: {
    baseURL: origin,
    // `on-first-retry` would never record anything with no retries.
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "mobile-360x640",
      testIgnore: "**/*.touch.spec.ts",
      use: { viewport: { width: 360, height: 640 } },
    },
    // GAP-104/GAP-134: `useCloseWatcherDismiss`'s coarse-pointer gate
    // (`matchMedia("(pointer: coarse)")`) is false under the default
    // project above — the viewport is phone-sized, but nothing tells
    // Chromium the input is touch, so the mobile close-watcher path can
    // never engage there. `hasTouch`/`isMobile` is what actually flips it,
    // which is why this is a separate project (kept off every other spec
    // via `testMatch`) rather than added to the default one.
    {
      name: "mobile-360x640-touch",
      testMatch: "**/*.touch.spec.ts",
      use: { viewport: { width: 360, height: 640 }, hasTouch: true, isMobile: true },
    },
  ],
  webServer: {
    // `VITE_AUTH_MODE=stub` is set on the *build*, not the preview server:
    // Vite inlines `import.meta.env` at build time, so setting it only on
    // `preview` would have no effect on the bundle being served. Without
    // it the token getter throws before any request is issued, and
    // `page.route()` has nothing to intercept (see e2e/smoke.spec.ts).
    command: `VITE_AUTH_MODE=stub npm run build && npm run preview -- --port ${port} --strictPort`,
    url: origin,
    reuseExistingServer: !ci,
    // Covers the production build as well as the server start.
    timeout: 180_000,
  },
});
