import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  ME_OPERATE,
  SESSION_OPERATE,
  expectNoHorizontalScrollAt360And320,
  mockJson,
} from "./support/mocks.js";
import { LOAN, mockVehicles, vehicle } from "./support/vehicles.js";

/**
 * GAP-248: M-46's two panes on Vehicles. `list-detail.spec.ts` covers what
 * `ListDetail` does for any list; this covers what is particular to the
 * busiest detail in the client and its many sheets.
 */

const FULL_WIDTH_ROUTES = ["calendar", "lease/new", "daily-lease/new", "trip/new"];

const PHONE = { width: 360, height: 640 };
const JUST_BELOW = { width: 1023, height: 768 };
const LAPTOP = { width: 1024, height: 768 };
const DESKTOP = { width: 1280, height: 800 };

async function open(page: Page, path: string, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await mockVehicles(page);
  await page.goto(path);
  return {
    list: page.getByRole("region", { name: "Vehicles", exact: true }),
    detail: page.getByRole("region", { name: "Vehicle details" }),
  };
}

function recordVehicleReads(page: Page): string[] {
  const reads: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (/^\/api\/(vehicle|daily-lease|lease|trip)/.test(pathname)) reads.push(pathname);
  });
  return reads;
}

/** The computed width of a row's `::after` bar, `null` when it draws none. */
function edgeMarkerWidth(row: Locator): Promise<string | null> {
  return row.locator("> div").evaluate((card) => {
    const bar = getComputedStyle(card, "::after");
    return bar.content === "none" ? null : bar.width;
  });
}

async function chooseAction(page: Page, name: string) {
  await page.getByRole("button", { name: "Vehicle actions" }).click();
  await page.getByRole("dialog").getByRole("button", { name, exact: true }).click();
}

for (const size of [LAPTOP, DESKTOP]) {
  test(`at ${size.width.toString()}px every registration reads in full beside the detail`, async ({
    page,
  }) => {
    const { list, detail } = await open(page, "/vehicles", size);
    await expect(detail).toHaveText("Choose a vehicle to see its details here.");
    const plates = list.getByText(/^WP CAB-/);
    await expect(plates).toHaveCount(12);
    expect(
      await plates.evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth).length),
    ).toBe(0);

    const rows = await list
      .locator("li button")
      .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
    rows.forEach((row, index) => {
      expect(row.height).toBeGreaterThanOrEqual(44);
      const above = rows[index - 1];
      if (above !== undefined) expect(row.top - above.bottom).toBeGreaterThanOrEqual(8);
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
  });
}

test("choosing a vehicle opens it beside the list, marks the row and leaves focus on it", async ({
  page,
}) => {
  const { list, detail } = await open(page, "/vehicles", DESKTOP);
  const row = list.getByRole("button", { name: /CAB-1002/ });
  await row.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/vehicles\/v2$/);
  await expect(detail.getByRole("heading", { name: "WP CAB-1002" })).toBeVisible();
  await expect(detail.getByRole("button", { name: "Back" })).toHaveCount(0);
  await expect(row).toHaveAttribute("aria-current", "true");
  await expect(list.locator("[aria-current]")).toHaveCount(1);
  await expect(row).toBeFocused();
  // The bar is what marks the row without colour; an unchosen row has none.
  expect(await edgeMarkerWidth(row)).toBe("4px");
  expect(await edgeMarkerWidth(list.getByRole("button", { name: /CAB-1003/ }))).toBeNull();

  // From the last row, Tab carries on into the detail beside it.
  await list.getByRole("button", { name: /CAB-1012/ }).focus();
  await page.keyboard.press("Tab");
  await expect(detail.getByRole("button", { name: "Vehicle actions" })).toBeFocused();
});

test("a vehicle opened from a link is scrolled to in the list", async ({ page }) => {
  const { list } = await open(page, "/vehicles/v12", LAPTOP);
  await expect(list.locator("[aria-current]")).toBeInViewport({ ratio: 1 });
});

test("a vehicle chosen while the window is narrow is scrolled to when the list comes back", async ({
  page,
}) => {
  const { list } = await open(page, "/vehicles", { width: 1024, height: 500 });
  await expect(list.getByRole("button", { name: /CAB-1001/ })).toBeVisible();
  await page.setViewportSize(PHONE);
  await page.getByRole("button", { name: /CAB-1012/ }).click();
  await expect(page.getByRole("heading", { name: "WP CAB-1012" })).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 500 });
  await expect(list.locator("[aria-current]")).toBeInViewport({ ratio: 1 });
});

for (const size of [PHONE, JUST_BELOW]) {
  test(`at ${size.width.toString()}px a vehicle is alone on screen and never asks for the list`, async ({
    page,
  }) => {
    const reads = recordVehicleReads(page);
    await open(page, "/vehicles/v1", size);
    await expect(page.getByRole("button", { name: "Record a payment" })).toBeVisible();
    await expect(page.getByRole("region")).toHaveCount(0);
    expect(reads).not.toContain("/api/vehicle");

    await page.getByRole("button", { name: "Back" }).click();
    await expect(page).toHaveURL(/\/vehicles$/);
    await expect(page.getByRole("heading", { name: "Vehicles" })).toBeVisible();
    await expect(page.getByText(/^Choose a vehicle/)).toHaveCount(0);
  });
}

for (const path of ["/vehicles", "/vehicles/v1"]) {
  test(`${path} has no horizontal scroll at 360px or 320px`, async ({ page }) => {
    await open(page, path, PHONE);
    await expect(page.getByText(/^WP CAB-1001/).first()).toBeVisible();
    await expectNoHorizontalScrollAt360And320(page);
  });
}

test("each loan sheet opens from the pane and gives focus back to its own button", async ({
  page,
}) => {
  const { detail } = await open(page, "/vehicles/v1", LAPTOP);
  for (const { button, title } of [
    { button: "Record a payment", title: "Record a loan payment" },
    { button: "Settle and close", title: "Settle and close" },
    { button: "Void", title: "Void loan payment" },
  ]) {
    const opener = detail.getByRole("button", { name: button, exact: true });
    await opener.click();
    await expect(page.getByRole("dialog").getByRole("heading", { name: title })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(opener).toBeFocused();
  }
});

test("a loan payment saves from the pane, and the loan beside the list shows it", async ({
  page,
}) => {
  const { list, detail } = await open(page, "/vehicles/v1", DESKTOP);
  await expect(detail.getByText("Payments · 1")).toBeVisible();
  await detail.getByRole("button", { name: "Record a payment" }).click();
  await page.getByRole("button", { name: "Enter amount paid" }).click();
  for (const digit of "7500000")
    await page.getByRole("button", { name: digit, exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const sent = page.waitForRequest(
    (request) =>
      request.method() === "POST" && request.url().endsWith(`/vehicle-loan/${LOAN.id}/payment`),
  );
  await page.getByRole("button", { name: "Record the payment" }).click();
  expect((await sent).postDataJSON()).toMatchObject({ amountMinor: "7500000" });
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(detail.getByText("Payments · 2")).toBeVisible();
  await expect(detail.getByText("Rs 75,000")).toBeVisible();
  await expect(list.locator("[aria-current]")).toHaveCount(1);
});

test("every sheet in the Vehicle actions menu opens over the panes and closes back to them", async ({
  page,
}) => {
  test.slow(); // Fourteen sheets, two animations each.
  const { list, detail } = await open(page, "/vehicles/v1", DESKTOP);
  await expect(detail.getByText("Loan · 1")).toBeVisible();
  for (const name of [
    "Edit details",
    "Change history",
    "Renew paperwork",
    "Change daily lease driver",
    "Change the daily lease amount",
    "Skip daily lease day",
    "End daily lease",
    "Change arrangement",
    "Record expense",
    "Record a vehicle loan",
    "Service interval",
    "Report incident",
    "Mark unavailable",
    "Archive vehicle",
  ]) {
    await chooseAction(page, name);
    const sheet = page.getByRole("dialog");
    await expect(sheet).toHaveCount(1);
    await expect(sheet.getByRole("heading", { name: "Vehicle actions" })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(list).toBeVisible();
    await expect(page).toHaveURL(/\/vehicles\/v1$/);
  }
});

// The same outcome at both sizes is the point: a wide window must not lose, or keep, more.
for (const size of [PHONE, DESKTOP]) {
  test(`at ${size.width.toString()}px, going back with a half-filled sheet drops it and carries nothing to the next vehicle`, async ({
    page,
  }) => {
    await open(page, "/vehicles", size);
    await page.getByRole("button", { name: /CAB-1002/ }).click();
    await expect(page.getByRole("heading", { name: "WP CAB-1002" })).toBeVisible();
    await chooseAction(page, "Mark unavailable");
    await page.getByRole("dialog").getByRole("textbox").last().fill("At the garage");
    await page.goBack();
    await expect(page).toHaveURL(/\/vehicles$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("button", { name: /CAB-1003/ }).click();
    await expect(page.getByRole("heading", { name: "WP CAB-1003" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await chooseAction(page, "Mark unavailable");
    await expect(page.getByRole("dialog").getByRole("textbox").last()).toHaveValue("");
  });
}

for (const { name, from, to } of [
  { name: "narrowing", from: DESKTOP, to: JUST_BELOW },
  { name: "widening", from: JUST_BELOW, to: DESKTOP },
]) {
  test(`${name} keeps a loan sheet's typed reason, and closing it gives focus back`, async ({
    page,
  }) => {
    await open(page, "/vehicles/v1", from);
    const opener = page.getByRole("button", { name: "Void", exact: true });
    await opener.click();
    const reason = page.getByLabel("Reason");
    await reason.fill("Entered");
    await page.setViewportSize(to);
    await expect(page.locator("nav")).toHaveCSS("width", to === DESKTOP ? "88px" : "1023px");
    await expect(reason).toBeFocused();
    await page.keyboard.type(" twice");
    await expect(reason).toHaveValue("Entered twice");
    await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(opener).toBeFocused();
  });
}

test("a vehicle can be added while another is open, and the open one stays", async ({ page }) => {
  const { list, detail } = await open(page, "/vehicles/v2", DESKTOP);
  await list.getByRole("button", { name: "Add a vehicle" }).click();
  const registration = page.getByLabel("Registration");
  await registration.fill("WP CAR");
  await page.setViewportSize(PHONE);
  await expect(page.locator("nav")).toHaveCSS("width", "360px");
  await expect(registration).toHaveValue("WP CAR");
  await page.setViewportSize(DESKTOP);
  await registration.fill("WP CAR-9999");

  const added = {
    id: "v99",
    registration: "WP CAR-9999",
    vehicleType: "Bus",
    lifecycle: "active",
    serviceIntervalKm: null,
    arrangement: "B",
  };
  await page.route("**/api/vehicle", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 201, json: added })
      : route.fulfill({ status: 200, json: [added] }),
  );
  await page.getByRole("button", { name: "Add vehicle", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(list.getByRole("button", { name: /CAR-9999/ })).toBeVisible();
  await expect(detail.getByRole("heading", { name: "WP CAB-1002" })).toBeVisible();
  await expect(page).toHaveURL(/\/vehicles\/v2$/);
});

test("archiving the open vehicle keeps it chosen in the list, and its details say Archived", async ({
  page,
}) => {
  const { list, detail } = await open(page, "/vehicles/v2", DESKTOP);
  const row = list.getByRole("button", { name: /CAB-1002/ });
  await expect(row).toBeVisible();
  await expect(row).not.toContainText("Archived");
  // `GET /api/vehicle` has no lifecycle filter: an archived vehicle is still in it.
  const archived = { ...vehicle(2), lifecycle: "archived" };
  await mockJson(page, "**/api/vehicle/v2/archive", 200, archived);
  await mockJson(page, "**/api/vehicle/v2", 200, archived);
  await mockJson(page, "**/api/vehicle", 200, [vehicle(1), archived]);
  await chooseAction(page, "Archive vehicle");
  await page.getByRole("dialog").getByRole("button", { name: "Archive vehicle" }).click();
  await expect(detail.getByText("Archived", { exact: true })).toBeVisible();
  // Two rows, not twelve: the list has been read again since.
  await expect(list.locator("li")).toHaveCount(2);
  await expect(row).toHaveAttribute("aria-current", "true");
  await expect(row.getByText("Archived", { exact: true })).toBeVisible();
});

for (const size of [{ width: 320, height: 640 }, PHONE, LAPTOP, DESKTOP]) {
  test(`at ${size.width.toString()}px an archived or disposed vehicle says so, with its registration in full`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await mockVehicles(page);
    // Each state with each arrangement: "Trips / charter" is the widest badge.
    const fleet = Array.from({ length: 6 }, (_, i) => ({
      ...vehicle(i + 1),
      lifecycle: i < 3 ? "archived" : "disposed",
    }));
    await mockJson(page, "**/api/vehicle", 200, [...fleet, vehicle(7)]);
    await page.goto("/vehicles");

    const rows = page.locator("li button");
    await expect(rows).toHaveCount(7);
    await expect(rows.nth(6)).not.toContainText(/Active|Archived|Disposed/);
    await expect(
      page.getByRole("button", { name: "WP CAB-1003 Van Trips / charter Archived", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "WP CAB-1006 Van Trips / charter Disposed", exact: true }),
    ).toBeVisible();

    for (let i = 0; i < 6; i++) {
      const row = rows.nth(i);
      const plate = row.getByText(/^WP CAB-/);
      expect(await plate.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      const card = await row.boundingBox();
      const badge = await row.getByText(i < 3 ? "Archived" : "Disposed").boundingBox();
      if (card === null || badge === null) throw new Error("not drawn");
      expect(badge.x + badge.width).toBeLessThanOrEqual(card.x + card.width);
      expect(badge.y + badge.height).toBeLessThanOrEqual(card.y + card.height);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
  });
}

for (const path of FULL_WIDTH_ROUTES) {
  test(`/${path} keeps the whole width, and its Back returns to the vehicle beside the list`, async ({
    page,
  }) => {
    const { list, detail } = await open(page, `/vehicles/v1/${path}`, DESKTOP);
    await expect(page.locator("header h1")).toHaveText("WP CAB-1001");
    await expect(list).toHaveCount(0);
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page).toHaveURL(/\/vehicles\/v1$/);
    await expect(detail.getByRole("heading", { name: "WP CAB-1001" })).toBeVisible();
    await expect(list.locator("[aria-current]")).toBeVisible();
  });
}

async function openAs(page: Page, role: string, path: string, size: typeof PHONE) {
  await mockVehicles(page);
  await mockJson(page, "**/api/me", 200, { ...ME_OPERATE, role });
  await mockJson(page, "**/api/session", 200, {
    ...SESSION_OPERATE,
    businesses: SESSION_OPERATE.businesses.map((business) => ({ ...business, role })),
  });
  await page.setViewportSize(size);
  await page.goto(path);
}

for (const { role, landsOn } of [
  { role: "driver", landsOn: /\/me$/ },
  { role: "owner", landsOn: /\/review$/ },
]) {
  for (const path of [
    "/vehicles",
    "/vehicles/v1",
    ...FULL_WIDTH_ROUTES.map((route) => `/vehicles/v1/${route}`),
  ]) {
    for (const size of [PHONE, DESKTOP]) {
      test(`the ${role} role sends no vehicle request from a crafted ${path} link at ${size.width.toString()}px`, async ({
        page,
      }) => {
        const reads = recordVehicleReads(page);
        await openAs(page, role, path, size);
        await expect(page).toHaveURL(landsOn);
        await page.waitForLoadState("networkidle");
        await expect(page.getByRole("region", { name: "Vehicles", exact: true })).toHaveCount(0);
        expect(reads).toEqual([]);
      });
    }
  }
}

test("a manager gets the same two panes as an owner-manager", async ({ page }) => {
  await openAs(page, "manager", "/vehicles/v2", DESKTOP);
  await expect(page.getByRole("region", { name: "Vehicles", exact: true })).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Vehicle details" })
      .getByRole("heading", { name: "WP CAB-1002" }),
  ).toBeVisible();
});
