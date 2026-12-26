import { expect, test, type Page } from "@playwright/test";
import { ME_OPERATE, SESSION_OPERATE, mockJson } from "./support/mocks.js";

/**
 * GAP-244: a shell that redirects away from another shell's screen must not
 * mount that screen first — mounting is what sends its requests (W-49). The
 * server refuses them; the client must not ask. The redirects are only
 * provable in a real browser: under jsdom they settle before the old screen
 * can mount.
 */

const SIZES = [
  { width: 360, height: 640 },
  { width: 1280, height: 800 },
];

/** Paths another shell owns, one per kind of screen that reads something. */
const STAFF_PATHS = [
  "/",
  "/people",
  "/people/drivers/d2",
  "/people/drivers/d2/statement",
  "/people/customers/c1",
  "/vehicles",
  "/vehicles/v1",
  "/cash",
];

/** `/review` and `/reports` are not here: Operate shows both to an owner-manager (UI §3.1); a manager's are in `typed-address.spec.ts`. */
const NOT_OPERATE_PATHS = ["/me", "/admin", "/admin/users", "/admin/audit-log"];

const SHELLS = [
  { role: "driver", home: "/me", refused: STAFF_PATHS },
  { role: "owner", home: "/review", refused: STAFF_PATHS },
  { role: "manager", home: "/", refused: NOT_OPERATE_PATHS },
  { role: "owner_manager", home: "/", refused: NOT_OPERATE_PATHS },
];

function sessionFor(role: string) {
  return {
    ...SESSION_OPERATE,
    businesses: SESSION_OPERATE.businesses.map((business) => ({ ...business, role })),
  };
}

/** How often each API path is asked for from here on. Nothing but the session is answered with data. */
async function recordApi(page: Page, session: object): Promise<Map<string, number>> {
  const asked = new Map<string, number>();
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/")) asked.set(pathname, (asked.get(pathname) ?? 0) + 1);
  });
  await mockJson(page, "**/api/**", 404, { error: { code: "NOT_FOUND", message: "Not found" } });
  await mockJson(page, "**/api/session", 200, session);
  return asked;
}

async function settle(page: Page, path: string) {
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await page.waitForLoadState("networkidle");
}

/** Counted, not just listed: a refused screen may ask for something its landing page also does. */
async function expectOnlyWhatHomeAsks(page: Page, asked: Map<string, number>, home: string) {
  const before = [...asked];
  asked.clear();
  await page.goto(home);
  await settle(page, home);
  expect(before.filter(([path, times]) => times > (asked.get(path) ?? 0))).toEqual([]);
}

for (const size of SIZES) {
  for (const { role, home, refused } of SHELLS) {
    test.describe(`${role} at ${size.width.toString()}px`, () => {
      for (const path of refused) {
        test(`${path} asks for nothing that ${home} itself does not`, async ({ page }) => {
          await page.setViewportSize(size);
          const asked = await recordApi(page, sessionFor(role));
          await mockJson(page, "**/api/me", 200, { ...ME_OPERATE, role });
          await page.goto(path);
          await settle(page, home);
          await expectOnlyWhatHomeAsks(page, asked, home);
        });
      }
    });
  }
}

/** The router ignores case and a trailing slash, so the shells must too. */
const ODD_SPELLINGS = [
  ...["manager", "owner_manager"].flatMap((role) =>
    ["/Me", "/ME", "/me/", "/Admin/users"].map((path) => ({
      role,
      path,
      home: "/",
      heading: "Home",
    })),
  ),
  ...["/me/", "/ME"].map((path) => ({ role: "driver", path, home: "/me", heading: "Mine" })),
  { role: "owner", path: "/Vehicles/", home: "/review", heading: "This month" },
];

for (const size of SIZES) {
  for (const { role, path, home, heading } of ODD_SPELLINGS) {
    test(`${role} at ${size.width.toString()}px on ${path} gets ${home}, not a blank page`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      const asked = await recordApi(page, sessionFor(role));
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expectOnlyWhatHomeAsks(page, asked, home);
    });
  }
}

for (const { role, path } of [
  { role: "owner", path: "/reports/no-such-report" },
  { role: "manager", path: "/no-such-screen" },
]) {
  test(`${role} still sees Not found, not a blank page, at ${path}`, async ({ page }) => {
    await recordApi(page, sessionFor(role));
    await page.goto(path);
    await expect(page.getByRole("heading", { name: "Not found" })).toBeVisible();
  });
}

test("leaving the admin panel does not mount its screen once more inside Operate", async ({
  page,
}) => {
  const asked = await recordApi(page, { ...sessionFor("owner_manager"), isPlatformAdmin: true });
  await page.goto("/admin/users");
  await settle(page, "/admin/users");
  expect([...asked.keys()]).toContain("/api/admin/users");

  asked.clear();
  await page.getByRole("button", { name: "Leave admin panel" }).click();
  await settle(page, "/");
  await expect(page.getByRole("navigation", { name: "Operate" })).toBeVisible();
  expect([...asked.keys()].filter((request) => request.startsWith("/api/admin"))).toEqual([]);
});

for (const path of ["/people", "/people/drivers/d2", "/vehicles"]) {
  test(`a platform admin with no business opens the admin panel from ${path} without mounting it`, async ({
    page,
  }) => {
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") problems.push(message.text());
    });
    page.on("pageerror", (error) => problems.push(error.message));
    const asked = await recordApi(page, {
      ...SESSION_OPERATE,
      isPlatformAdmin: true,
      businesses: [],
      hadMembership: false,
    });
    await page.goto(path);
    await page.getByRole("button", { name: "Open the admin panel" }).click();
    await settle(page, "/admin");
    await expect(page.getByRole("heading", { name: "Admin panel" })).toBeVisible();
    expect([...asked.keys()]).toEqual(["/api/session"]);
    expect(problems).toEqual([]);
  });
}
