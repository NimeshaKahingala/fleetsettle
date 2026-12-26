import { expect, test, type Page } from "@playwright/test";
import { ME_OPERATE, SESSION_OPERATE, mockJson } from "./support/mocks.js";
import { mockReviewEndpoints } from "./support/reviewMocks.js";

/** Addresses nobody reached by a tap: shared, cut short, or made up. */

const SIZES = [
  { width: 360, height: 640 },
  { width: 1280, height: 800 },
];

for (const size of SIZES) {
  test.describe(`GAP-256: a vehicle's Review address at ${size.width.toString()}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(size);
      await mockReviewEndpoints(page);
    });

    test("without a period shows the open month, and Back goes to the vehicles", async ({
      page,
    }) => {
      await page.goto("/review/vehicles/v1");
      await expect(page.getByRole("heading", { name: "NB-1234", level: 1 })).toBeVisible();
      await expect(page.getByRole("button", { name: /2026-12-01 – 2026-12-31/ })).toBeVisible();
      await page.getByRole("button", { name: "Back" }).click();
      await expect(page).toHaveURL(/\/review\/vehicles$/);
    });

    test("with a month that is not there says so and offers the others", async ({ page }) => {
      await page.route("**/api/reports/vehicle-month?periodId=p-gone&**", (route) =>
        route.fulfill({ status: 404, json: { error: "Not found", code: "NOT_FOUND" } }),
      );
      await page.goto("/review/vehicles/v1?periodId=p-gone");
      await expect(page.getByText("That month isn't here any more.")).toBeVisible();
      await page.getByRole("button", { name: /Choose a month/ }).click();
      await page.getByRole("button", { name: /2026-11-01/ }).click();
      await expect(page.getByRole("heading", { name: "NB-1234", level: 1 })).toBeVisible();
    });
  });
}

/** Each of these reached another endpoint, or another parameter, before GAP-257. */
const CRAFTED = [
  {
    shell: "Operate",
    role: "manager",
    addresses: [
      "/people/drivers/..%2fd2",
      "/people/drivers/..%2fd2/statement",
      "/people/customers/c1%2Fpayment",
      "/vehicles/..%2f..%2fapi%2fdriver",
      "/vehicles/v1%3Fx=1/trip/new",
      "/trips/..%5Ct1",
      "/leases/l1%23/close",
      "/incidents/%252e%252e%252fi1",
      "/partners/u1%26x",
      "/reports/utilisation?vehicleId=v1%26from%3D2020-01-01",
      "/reports/vehicle-month?periodId=../p1",
    ],
  },
  {
    shell: "Review",
    role: "owner",
    addresses: [
      "/review/vehicles/v1%26periodId%3Dp2?periodId=p1",
      "/review/vehicles/v1?periodId=p1%26vehicleId%3Dv2",
      "/reports/fuel-efficiency?vehicleId=..%2fv1",
    ],
  },
];

/** Every API path asked for, query included. Only the session is answered. */
async function recordApi(page: Page, role: string, isPlatformAdmin = false): Promise<string[]> {
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname, search } = new URL(request.url());
    if (pathname.startsWith("/api")) asked.push(pathname + search);
  });
  await mockJson(page, "**/api/**", 404, { error: "Not found", code: "NOT_FOUND" });
  await mockJson(page, "**/api/me", 200, { ...ME_OPERATE, role });
  await mockJson(page, "**/api/session", 200, {
    ...SESSION_OPERATE,
    isPlatformAdmin,
    businesses: SESSION_OPERATE.businesses.map((business) => ({ ...business, role })),
  });
  return asked;
}

for (const size of SIZES) {
  test.describe(`GAP-257: a crafted id at ${size.width.toString()}px`, () => {
    test.beforeEach(({ page }) => page.setViewportSize(size));

    for (const { shell, role, addresses } of CRAFTED) {
      for (const address of addresses) {
        test(`${shell}: ${address} asks for nothing and says Not found`, async ({ page }) => {
          const asked = await recordApi(page, role);
          await page.goto(address);
          await expect(page.getByText("This record isn't here any more.")).toBeVisible();
          await expect(page.getByRole("heading", { name: "Not found", level: 1 })).toBeVisible();
          await page.waitForLoadState("networkidle");
          expect(new Set(asked)).toEqual(new Set(["/api/session"]));

          await page.getByRole("button", { name: "Back" }).click();
          await expect(page.getByText("This record isn't here any more.")).toBeHidden();
        });
      }
    }

    /** Neither shell has a screen that takes an id, so neither ever built a request from one. */
    test("Mine: a crafted id lands on Mine and asks only what Mine does", async ({ page }) => {
      const asked = await recordApi(page, "driver");
      await page.goto("/people/drivers/..%2fd2");
      await expect(page).toHaveURL(/\/me$/);
      await expect(page.getByRole("heading", { name: "Mine", level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      const crafted = new Set(asked);
      asked.length = 0;
      await page.goto("/me");
      await expect(page.getByRole("heading", { name: "Mine", level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(crafted).toEqual(new Set(asked));
    });

    test("Admin: a crafted id says Not found and asks for nothing", async ({ page }) => {
      const asked = await recordApi(page, "manager", true);
      await page.goto("/admin/users/..%2fu2");
      await expect(page.getByRole("heading", { name: "Not found", level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(new Set(asked)).toEqual(new Set(["/api/session"]));
    });

    test("a plain id is still the server's to answer", async ({ page }) => {
      const asked = await recordApi(page, "manager");
      await page.goto("/people/drivers/0198c0de-7a11-7000-8000-00000000d002");
      await expect(page.getByText(/isn't here any more\./).first()).toBeVisible();
      expect(asked).toContain("/api/driver/0198c0de-7a11-7000-8000-00000000d002");
    });
  });
}
