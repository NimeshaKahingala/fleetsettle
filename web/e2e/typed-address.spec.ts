import { expect, test, type Page } from "@playwright/test";
import { ME_OPERATE, SESSION_OPERATE, mockJson } from "./support/mocks.js";
import { mockNewVehicles, mockReviewEndpoints } from "./support/reviewMocks.js";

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
      await page.reload();
      await expect(page.getByRole("button", { name: /2026-11-01 – 2026-11-30/ })).toBeVisible();
    });

    test("carries the month that was picked, and Back still leaves the vehicle", async ({
      page,
    }) => {
      await page.goto("/review/vehicles");
      await page.getByRole("button", { name: /NB-1234/ }).click();
      await page.getByRole("button", { name: /2026-12-01 – 2026-12-31/ }).click();
      await page.getByRole("button", { name: "2026-11-01 – 2026-11-30" }).click();
      await expect(page).toHaveURL(/\/review\/vehicles\/v1\?periodId=p-nov$/);
      await expect(page.getByText("Rs 165,000")).toBeVisible();

      await page.reload();
      await expect(page.getByRole("button", { name: /2026-11-01 – 2026-11-30/ })).toBeVisible();
      await expect(page.getByText("Rs 165,000")).toBeVisible();
      await page.getByRole("button", { name: "Back" }).click();
      await expect(page).toHaveURL(/\/review\/vehicles$/);
    });
  });
}

/** KL-4521 (`v2`) joined in December, the open month; KP-8890 (`v3`) has no entries. */
for (const size of SIZES) {
  test.describe(`GAP-251: a vehicle that was not there, by its address, at ${size.width.toString()}px`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(size);
      await mockReviewEndpoints(page);
      await mockNewVehicles(page);
    });

    for (const search of ["", "?periodId="]) {
      test(`Review vehicle${search}: the open month, "no entries yet" where there are none`, async ({
        page,
      }) => {
        await page.goto(`/review/vehicles/v3${search}`);
        await expect(page.getByRole("heading", { name: "KP-8890", level: 1 })).toBeVisible();
        await expect(page.getByRole("button", { name: /2026-12-01 – 2026-12-31/ })).toBeVisible();
        await expect(page.getByLabel("Not available: no entries yet")).toBeVisible();
        await expect(page.getByText(/^Rs/)).toHaveCount(0);

        await page.goto(`/review/vehicles/v2${search}`);
        await expect(page.getByText("Rs 70,000").first()).toBeVisible();
      });

      test(`Month report${search}: the open month, "no entries yet" beside one vehicle only`, async ({
        page,
      }) => {
        await page.goto(`/reports/vehicle-month${search}`);
        await expect(page.getByText("KP-8890")).toBeVisible();
        const reasons = size.width === 360 ? 1 : 3;
        await expect(page.getByLabel("Not available: no entries yet")).toHaveCount(reasons);
      });
    }

    for (const [id, registration] of [
      ["v2", "KL-4521"],
      ["v3", "KP-8890"],
    ] as const) {
      test(`Review ${registration}: a month picked before its first entry says so, after a reload too`, async ({
        page,
      }) => {
        await page.goto(`/review/vehicles/${id}`);
        await page.getByRole("button", { name: /2026-12-01 – 2026-12-31/ }).click();
        await page.getByRole("button", { name: "2026-11-01 – 2026-11-30" }).click();
        await expect(page).toHaveURL(new RegExp(`/${id}\\?periodId=p-nov$`));
        for (const reloaded of [false, true]) {
          if (reloaded) await page.reload();
          await expect(page.getByText(/^Not in the fleet yet/)).toBeVisible();
          await expect(page.getByRole("heading", { name: registration, level: 1 })).toBeVisible();
          await expect(page.getByRole("button", { name: /2026-11-01 – 2026-11-30/ })).toBeVisible();
          await expect(page.getByText(/^Rs/)).toHaveCount(0);
        }
      });
    }

    test("Review vehicle: a month that is not there is not one before its first entry", async ({
      page,
    }) => {
      await page.goto("/review/vehicles/v2?periodId=p-gone");
      await expect(page.getByText("That month isn't here any more.")).toBeVisible();
      await expect(page.getByText(/Not in the fleet yet|no entries yet/)).toHaveCount(0);
      await expect(page.getByText(/^Rs/)).toHaveCount(0);
    });

    test("Month report: a month picked before their first entry leaves both out, after a reload too", async ({
      page,
    }) => {
      await page.goto("/reports/vehicle-month");
      await page.getByRole("button", { name: /▾/ }).click();
      await page.getByRole("button", { name: /1 Nov 2026/ }).click();
      await expect(page).toHaveURL(/periodId=p-nov$/);
      for (const reloaded of [false, true]) {
        if (reloaded) await page.reload();
        await expect(page.getByRole("button", { name: /1 Nov 2026.*▾/ })).toBeVisible();
        await expect(page.getByText("NB-1234").first()).toBeVisible();
        await expect(page.getByText(/KL-4521|KP-8890|no entries yet/)).toHaveCount(0);
      }
    });

    test("Month report: a month that is not there shows no figure", async ({ page }) => {
      await page.goto("/reports/vehicle-month?periodId=p-gone");
      await expect(page.getByText(/isn't here any more/)).toBeVisible();
      await expect(page.getByText(/^Rs/)).toHaveCount(0);
      await expect(page.getByText(/no entries yet/)).toHaveCount(0);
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
      "/people/drivers/d2%00",
      "/people/drivers/d2%0a",
      "/people/drivers/d%202",
      "/people/drivers/%EF%BD%842",
      "/reports/vehicle-month?periodId=../p1",
    ],
  },
  {
    shell: "Operate",
    role: "owner_manager",
    addresses: ["/reports/utilisation?vehicleId=v1%26from%3D2020-01-01"],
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

const VEHICLE = {
  id: "v1",
  registration: "CAB-1234",
  vehicleType: "Car",
  lifecycle: "active",
  serviceIntervalKm: null,
  arrangement: "C",
};
const CUSTOMER = {
  id: "c1",
  customerType: "person",
  name: "Nimal Perera",
  nic: null,
  registrationNo: null,
  contactPerson: null,
  mobile: null,
  address: null,
};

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

    test("a crafted id reached inside the app, by Back and by Forward, asks for nothing", async ({
      page,
    }) => {
      const asked = await recordApi(page, "manager");
      const notFound = page.getByText("This record isn't here any more.");
      await page.goto("/more");
      await expect(page.getByRole("heading", { name: "More", level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      asked.length = 0;

      // The router watches pushState, so this is its own navigation, not a page load.
      await page.evaluate(() => window.history.pushState({}, "", "/people/drivers/..%2fd2"));
      await expect(notFound).toBeVisible();
      await page.goBack();
      await expect(page.getByRole("heading", { name: "More", level: 1 })).toBeVisible();
      await page.goForward();
      await expect(notFound).toBeVisible();
      await page.evaluate(() => window.history.pushState({}, "", "/more"));
      await expect(page.getByRole("heading", { name: "More", level: 1 })).toBeVisible();
      await page.goBack();
      await expect(notFound).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(asked.filter((path) => path !== "/api/session")).toEqual([]);
    });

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

/**
 * A date that is not one is dropped, and the page opens as if it had been left
 * out. The clock is one where the device's day (25 December, Los Angeles) is
 * not the business's (26 December, Colombo).
 */
const DATED = [
  { path: "/reports/fuel-efficiency?vehicleId=v1", keys: ["from", "to"] },
  { path: "/reports/lost-days?", keys: ["from", "to"] },
  { path: "/reports/ageing?", keys: ["asOfDate"] },
  { path: "/reports/goodwill?", keys: ["from", "to"] },
  { path: "/reports/utilisation?vehicleId=v1", keys: ["from", "to"] },
  { path: "/reports/vehicle-year?", keys: ["from", "to"] },
  { path: "/reports/export?", keys: ["from", "to"] },
];
const BAD_DATES = [
  "x",
  "2026-13-45",
  "2026",
  "2026-01-01(%26vehicleId%3Dv9%26periodId%3Dp9",
  "2026-01-01%26vehicleId%3Dv9",
];

test.describe("GAP-257: a date that is not one", () => {
  test.use({ timezoneId: "America/Los_Angeles" });
  test.beforeEach(({ page }) => page.clock.setFixedTime("2026-12-25T20:00:00Z"));

  /** What a report's address asks for, the export's own button included. */
  async function askedBy(page: Page, asked: string[], address: string): Promise<string[]> {
    asked.length = 0;
    await page.goto(address);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByText("This page couldn't be opened.")).toBeHidden();
    if (address.startsWith("/reports/export")) {
      await page.getByRole("button", { name: "Export CSV" }).click();
      await expect.poll(() => asked.some((a) => a.startsWith("/api/reports/export"))).toBe(true);
    }
    await page.waitForLoadState("networkidle");
    return [...new Set(asked)].sort();
  }

  for (const { path, keys } of DATED) {
    for (const key of keys) {
      for (const bad of BAD_DATES) {
        test(`${path}&${key}=${bad} opens on the report's own dates`, async ({ page }) => {
          const asked = await recordApi(page, "owner");
          const usual = await askedBy(page, asked, path);
          const report = usual.filter((a) => a.startsWith("/api/reports/"));
          expect(report).toHaveLength(1);
          expect(report[0]).toContain("=2026-12-26");
          expect(await askedBy(page, asked, `${path}&${key}=${bad}`)).toEqual(usual);
        });
      }

      test(`${path}&${key}= a real date is still used`, async ({ page }) => {
        const asked = await recordApi(page, "owner");
        const sent = await askedBy(page, asked, `${path}&${key}=2026-12-02`);
        expect(sent.join(" ")).toContain(`${key}=2026-12-02`);
      });
    }
  }

  for (const bad of BAD_DATES) {
    test(`a trip starts today, not on ${bad}`, async ({ page }) => {
      const asked = await recordApi(page, "manager");
      await mockJson(page, "**/api/vehicle/v1", 200, VEHICLE);
      await page.goto(`/vehicles/v1/trip/new?startDate=${bad}`);
      await expect(page.getByLabel(/^Start date/)).toHaveValue("2026-12-26");
      await expect(page.getByLabel(/^End date/)).toHaveValue("2026-12-26");
      await page.waitForLoadState("networkidle");
      expect(asked.join(" ")).not.toMatch(/v9|p9|13-45/);
    });

    test(`a rental starts today, not on ${bad}`, async ({ page }) => {
      const asked = await recordApi(page, "manager");
      await mockJson(page, "**/api/vehicle/v1", 200, { ...VEHICLE, arrangement: "A" });
      await mockJson(page, "**/api/customer", 200, [CUSTOMER]);
      await page.goto(`/vehicles/v1/lease/new?startDate=${bad}`);
      await page.getByRole("button", { name: "Choose customer" }).click();
      await page.getByText(CUSTOMER.name).click();
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.getByLabel("Due day of month")).toHaveValue("26");
      await page.getByRole("button", { name: "Enter monthly amount" }).click();
      await page.getByRole("button", { name: "5", exact: true }).click();
      await page.getByRole("button", { name: /^Save/ }).click();
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.getByLabel(/^Start date/)).toHaveValue("2026-12-26");
      expect(asked.join(" ")).not.toMatch(/v9|p9|13-45/);
    });
  }
});

test("GAP-257: an empty id in the address is one left out", async ({ page }) => {
  await mockReviewEndpoints(page);
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await page.goto("/reports/vehicle-month?periodId=");
  await expect(page.getByText("NB-1234").first()).toBeVisible();
  for (const report of ["utilisation", "fuel-efficiency"]) {
    await page.goto(`/reports/${report}?vehicleId=`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
  }
  const reports = asked.filter((url) => url.includes("/api/reports/"));
  expect(reports.map((url) => new URL(url).search)).toEqual(["?periodId=p-dec"]);
});

for (const size of SIZES) {
  test(`GAP-256: a page that breaks says so, and Try again brings it back without a reload, at ${size.width.toString()}px`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await mockReviewEndpoints(page);
    let broken = true;
    await page.route("**/api/accounting-period", async (route) => {
      // Not a list, so the screen throws while drawing it.
      if (broken) await route.fulfill({ json: {} });
      else await route.fallback();
    });
    await page.goto("/review/vehicles/v1");
    await expect(page.getByText("This page couldn't be opened.")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Review" })).toBeVisible();
    const again = page.getByRole("button", { name: "Try again" });
    expect((await again.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    await page.evaluate(() => {
      document.documentElement.dataset["sameDocument"] = "yes";
    });

    await again.click();
    await expect(page.getByText("This page couldn't be opened.")).toBeVisible();
    broken = false;
    await again.click();
    await expect(page.getByRole("heading", { name: "NB-1234", level: 1 })).toBeVisible();
    await expect(page.locator("html[data-same-document=yes]")).toHaveCount(1);
  });
}

/** GAP-255: the owners' screens, and what each is headed for a role that may open it. */
const OWNERS_SCREENS = [
  { address: "/review", heading: "This month" },
  { address: "/review/vehicles", heading: "Vehicles" },
  { address: "/review/vehicles/v1?periodId=p-dec", heading: "NB-1234" },
  { address: "/review/money", heading: "My money" },
  { address: "/reports/goodwill?from=2026-01-01", heading: "Goodwill given" },
  { address: "/reports/utilisation?vehicleId=v1", heading: "How hard is each vehicle working" },
  { address: "/reports/vehicle-year", heading: "How was the year" },
  { address: "/reports/export", heading: "Export transactions" },
];

/** Spelt oddly, or with an id no request may carry: still an owner's screen, so still Home. */
const ODD_OWNERS_ADDRESSES = [
  "/Review/",
  "/REPORTS/Export",
  "/%72eview/money",
  "/reports/%65xport",
  "/review/vehicles/..%2fv1",
  "/review/no-such-screen",
  "/reports/goodwill/x",
  "/reports/export/more/bits",
];

/**
 * One address beneath each entry of `isBlockedOperatePathname`. The router
 * matches these to the entry's own route, so a gate that refused the route but
 * did not redirect the address would leave the page blank.
 */
const BENEATH_BLOCKED = {
  always: ["/me/x", "/admin/x", "/admin/users/x"],
  ownersOnly: [
    "/review/x",
    "/review/vehicles/v1/x",
    "/review/money/x",
    "/reports/goodwill/x",
    "/reports/utilisation/v1?vehicleId=v1",
    "/reports/vehicle-year/x",
    "/reports/export/more/bits",
  ],
};

for (const size of SIZES) {
  test.describe(`GAP-255: the owners' screens at ${size.width.toString()}px`, () => {
    test.beforeEach(({ page }) => page.setViewportSize(size));

    const heading = (page: Page, name: string) =>
      page.getByRole("heading", { name, level: 1, exact: true });

    for (const address of [...OWNERS_SCREENS.map((s) => s.address), ...ODD_OWNERS_ADDRESSES]) {
      test(`a manager who types ${address} gets Home, and nothing is asked for`, async ({
        page,
      }) => {
        const asked = await recordApi(page, "manager");
        await page.goto("/");
        await expect(heading(page, "Home")).toBeVisible();
        await page.waitForLoadState("networkidle");
        const homeAsks = [...asked].sort();
        await page.goto("/more");
        await expect(heading(page, "More")).toBeVisible();
        await page.waitForLoadState("networkidle");

        asked.length = 0;
        await page.goto(address);
        await expect(heading(page, "Home")).toBeVisible();
        expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/");
        await page.waitForLoadState("networkidle");
        expect([...asked].sort()).toEqual(homeAsks);

        await page.goBack();
        await expect(page).toHaveURL(/\/more$/);
        await expect(heading(page, "More")).toBeVisible();
      });
    }

    test("a manager moved to one inside the app gets Home, and Back skips it", async ({ page }) => {
      const asked = await recordApi(page, "manager");
      await page.goto("/more");
      await expect(heading(page, "More")).toBeVisible();
      await page.waitForLoadState("networkidle");
      for (const { address } of OWNERS_SCREENS) {
        await page.evaluate((to) => window.history.pushState({}, "", to), address);
        await expect(heading(page, "Home")).toBeVisible();
        await expect(page).toHaveURL(/:\d+\/$/);
        await page.waitForLoadState("networkidle");
        await page.goBack();
        await expect(heading(page, "More")).toBeVisible();
      }
      expect(
        asked.filter((path) =>
          /^\/api\/(partner|accounting-period|reports\/(?!receivables))/.test(path),
        ),
      ).toEqual([]);
    });

    for (const role of ["owner", "owner_manager"]) {
      for (const screen of OWNERS_SCREENS) {
        test(`${role} still opens ${screen.address}`, async ({ page }) => {
          await mockReviewEndpoints(page);
          await mockJson(page, "**/api/session", 200, {
            ...SESSION_OPERATE,
            businesses: SESSION_OPERATE.businesses.map((business) => ({ ...business, role })),
          });
          await page.goto(screen.address);
          await expect(heading(page, screen.heading)).toBeVisible();
          expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(screen.address);
        });
      }
    }

    for (const { role, home, notFound } of [
      {
        role: "manager",
        home: [...BENEATH_BLOCKED.always, ...BENEATH_BLOCKED.ownersOnly],
        notFound: ["/reports/nope", "/reports/lost-days/x"],
      },
      { role: "owner_manager", home: BENEATH_BLOCKED.always, notFound: BENEATH_BLOCKED.ownersOnly },
    ]) {
      test(`${role}: no address beneath a blocked one is a blank page`, async ({ page }) => {
        await recordApi(page, role);
        for (const address of home) {
          await page.goto(address);
          await expect(heading(page, "Home"), address).toBeVisible();
          await expect(page, address).toHaveURL(/:\d+\/$/);
        }
        for (const address of notFound) {
          await page.goto(address);
          await expect(heading(page, "Not found"), address).toBeVisible();
        }
      });
    }

    test("a driver who types one still gets Mine", async ({ page }) => {
      const asked = await recordApi(page, "driver");
      for (const { address } of OWNERS_SCREENS) {
        await page.goto(address);
        await expect(page).toHaveURL(/\/me$/);
        await expect(heading(page, "Mine")).toBeVisible();
        await page.waitForLoadState("networkidle");
      }
      const reads = new Set(asked.map((path) => path.split("?")[0]));
      expect(reads).toEqual(new Set(["/api/session", "/api/driver-view"]));
    });
  });
}
