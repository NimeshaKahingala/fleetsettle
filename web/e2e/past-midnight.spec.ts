import { addDays, businessToday } from "@fleetsettle/shared";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { depositAfterMovement, heldDeposit, mockDriverDetail } from "./support/driverDeposit.js";
import { earlierDay, lease, openHomeWith, openRecordableHome } from "./support/homeWorkload.js";
import {
  SESSION_OPERATE,
  expectNoHorizontalScrollAt360And320,
  mockJson,
  mockOperateDashboardEndpoints,
} from "./support/mocks.js";
import { mockPeople } from "./support/people.js";
import { mockVehicles } from "./support/vehicles.js";

/**
 * GAP-271: a tab opened before midnight in Colombo, and a save whose answer
 * never comes. 18:30 UTC is midnight there.
 */
const WORDS =
  "The server didn't answer, so this may have been saved. Check what is recorded before saving it again.";
const BEFORE = new Date("2026-12-31T18:28:00Z");
const AFTER = new Date("2026-12-31T18:31:00Z");

async function openFuel(page: Page) {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: /^Fuel/ }).click();
  const sheet = page.getByRole("dialog", { name: "Log a fuel fill" });
  await sheet.getByRole("button", { name: "Enter amount" }).click();
  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  return sheet;
}

for (const size of [
  { width: 360, height: 640 },
  { width: 1280, height: 800 },
]) {
  test(`at ${size.width.toString()}px: the fuel sheet shows the new day, and a lost answer is not called a failure`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await page.clock.install({ time: BEFORE });
    await mockVehicles(page);
    await mockOperateDashboardEndpoints(page);
    await mockJson(page, "**/api/day-record", 200, []);
    const sent: Record<string, unknown>[] = [];
    let connected = true;
    await page.route("**/api/**", async (route) => {
      if (connected) return route.fallback();
      if (route.request().method() === "POST") {
        sent.push(route.request().postDataJSON() as Record<string, unknown>);
      }
      return route.abort();
    });
    await page.goto("/vehicles/v2");
    await expect(page.getByRole("heading", { name: "WP CAB-1002" })).toBeVisible();

    await page.clock.setSystemTime(AFTER);
    const sheet = await openFuel(page);
    await expect(sheet.getByLabel(/^Date: Fri,? 1 Jan/)).toHaveValue("2027-01-01");
    await page.screenshot({ path: test.info().outputPath("fuel.png") });

    connected = false;
    await sheet.getByRole("button", { name: "Log fuel fill" }).click();
    await expect(sheet.getByText(WORDS)).toBeVisible();
    // Longer than every retry a read makes: the sheet, and what was typed, must outlast them.
    await page.clock.fastForward(30_000);
    await page.waitForTimeout(300);
    await expect(sheet.getByText(WORDS)).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Rs 0.05" })).toBeVisible();
    await sheet.getByText(WORDS).scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("lost.png") });

    // Tried again from the same sheet, it is the same entry.
    await sheet.getByRole("button", { name: "Log fuel fill" }).click();
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[0]).toMatchObject({ spentOn: "2027-01-01" });

    if (size.width === 360) await expectNoHorizontalScrollAt360And320(page);

    // Back online, closing the sheet reads again what is behind it.
    connected = true;
    await expect(sheet.getByRole("button", { name: "Log fuel fill" })).toBeEnabled();
    const costs = page.waitForRequest("**/api/vehicle/v2/expense");
    await page.keyboard.press("Escape");
    await costs;
  });
}

test("M-58: the first tap after midnight on Home records the day its card showed", async ({
  page,
}) => {
  const midnight = Date.parse(`${addDays(businessToday(), -1)}T18:30:00Z`);
  await page.clock.install({ time: new Date(midnight - 120_000) });
  const home = await openRecordableHome(page, { today: [lease(1, "Nimal Silva")] });
  const paid = page.getByRole("button", { name: "Paid in full" });
  await expect(paid).toBeVisible();
  await page.clock.setFixedTime(new Date(midnight + 120_000));
  await paid.click();
  await expect.poll(() => home.writes.length).toBe(1);
  expect(home.writes[0]).toContain(addDays(businessToday(), -1));
});

/** Every write sent, and its body. */
function writesOf(page: Page) {
  const sent: { path: string; body: unknown }[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET") return;
    sent.push({ path: new URL(request.url()).pathname, body: request.postDataJSON() });
  });
  return sent;
}

async function enterFive(page: Page, on: Page | Locator) {
  await on.getByRole("button", { name: /^Enter .*amount$/ }).click();
  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
}

const ARREARS = {
  id: "44444444-4444-4444-8444-444444444444",
  kind: "damage" as const,
  dueOn: "2026-12-12",
  effectiveDueOn: "2026-12-12",
  amountMinor: "50000",
  settledMinor: "0",
  waivedMinor: "0",
  writtenOffMinor: "0",
  status: "pending" as const,
};
const TOP_UP = {
  id: "m1",
  movementType: "topped_up" as const,
  amountMinor: "1000",
  occurredOn: "2026-12-20",
  reason: null,
  voidedAt: null,
  voidedReason: null,
  belongsToPeriodStart: null,
};

/** The driver's screen, opened before midnight, with a deposit held and one amount owed. */
async function openDriver(page: Page) {
  await page.clock.install({ time: BEFORE });
  await mockDriverDetail(page, {
    owedToUsMinor: "50000",
    owedToUsObligations: [ARREARS],
    deposit: heldDeposit([TOP_UP]),
  });
  await mockJson(page, "**/api/deposit/**", 201, depositAfterMovement("250005"));
  const writes = writesOf(page);
  await page.goto("/people/drivers/d1");
  await expect(page.getByRole("button", { name: "Driver money" })).toBeVisible();
  return writes;
}

async function openMovement(page: Page) {
  await page.getByRole("button", { name: "Driver money" }).click();
  await page.getByRole("button", { name: "Record deposit movement" }).click();
  return page.getByRole("dialog", { name: "Record deposit movement" });
}

test("M-58: the first tap after midnight records the deposit movement on screen, once", async ({
  page,
}) => {
  const writes = await openDriver(page);
  const sheet = await openMovement(page);
  await sheet.getByLabel("Movement").selectOption("topped_up");
  await enterFive(page, sheet);
  await page.clock.setSystemTime(AFTER);
  const read = page.waitForRequest(/view\?.*to=2027-01-01/);
  await sheet.getByRole("button", { name: "Record movement" }).click();
  await expect(sheet).toBeHidden();
  // And the screen behind it is then on the new day.
  await read;
  expect(writes).toHaveLength(1);
  expect(writes[0]?.body).toMatchObject({ amountMinor: "5", occurredOn: "2026-12-31" });
});

test("M-58: the first tap after midnight voids the deposit movement", async ({ page }) => {
  const writes = await openDriver(page);
  await page.getByRole("button", { name: /Void/ }).first().click();
  const sheet = page.getByRole("dialog", { name: /Void/ });
  await sheet.getByRole("textbox").fill("Entered twice");
  await page.clock.setSystemTime(AFTER);
  await sheet.getByRole("button", { name: /^Void/ }).click();
  await expect(sheet).toBeHidden();
  expect(writes).toHaveLength(1);
});

test("M-58: the first tap after midnight on an advance opens it", async ({ page }) => {
  await page.clock.install({ time: BEFORE });
  await mockPeople(page);
  await page.goto("/people/drivers/d1");
  const settle = page.getByRole("button", { name: /^Settle advance from/ }).first();
  await expect(settle).toBeVisible();
  await page.clock.setSystemTime(AFTER);
  await settle.click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("M-58: the first tap after midnight on a driver's own screen signs them out", async ({
  page,
}) => {
  await page.clock.install({ time: BEFORE });
  await mockDriverDetail(page, {});
  await mockJson(page, "**/api/session", 200, {
    ...SESSION_OPERATE,
    businesses: [{ businessId: "b1", name: "Test Fleet", role: "driver" }],
  });
  await mockJson(page, /\/api\/driver-view\?/, 200, {
    owedToUsMinor: "0",
    owedByUsMinor: "0",
    days: [],
    trips: [],
    advances: [],
    offsets: [],
    deposit: null,
    owedToUsObligations: [],
  });
  await page.goto("/me");
  const signOut = page.getByRole("button", { name: "Sign out" });
  await expect(signOut).toBeVisible();
  await page.clock.setSystemTime(AFTER);
  await signOut.click();
  await expect(page.getByRole("dialog", { name: "Sign out?" })).toBeVisible();
});

test("M-58: the arrears chosen before midnight stay shown, and are what is sent", async ({
  page,
}) => {
  const writes = await openDriver(page);
  const sheet = await openMovement(page);
  await enterFive(page, sheet);
  await sheet.getByLabel("Movement").selectOption("applied");
  const arrears = sheet.getByLabel("Arrears");
  await arrears.selectOption(ARREARS.id);
  const chosen = () =>
    arrears.evaluate((select: HTMLSelectElement) => select.selectedOptions[0]?.text);
  const before = await chosen();
  // From here a new read of the driver would take longer than the person does.
  await page.route(/\/api\/driver\/d1\/view\?/, () => new Promise<void>(() => undefined));
  await page.clock.setSystemTime(AFTER);
  await sheet.getByLabel(/Reason/).fill("Damage in December");
  await sheet.getByLabel(/Reason/).click();
  await page.waitForTimeout(300);
  expect(await chosen()).toBe(before);
  await expect(arrears).toHaveValue(ARREARS.id);
  await sheet.getByRole("button", { name: "Record movement" }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]?.body).toMatchObject({ obligationId: ARREARS.id });
});

/** The connection, and every read that got through or was tried. */
async function connection(page: Page) {
  const state = { up: true, sessionUp: false, reads: [] as string[] };
  await page.route("**/api/**", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (route.request().method() === "GET") state.reads.push(pathname);
    const through = state.up || (state.sessionUp && pathname === "/api/session");
    return through ? route.fallback() : route.abort();
  });
  return state;
}

/** A minute, in steps, so that each retry has its turn. */
async function aMinutePasses(page: Page) {
  for (let i = 0; i < 12; i += 1) {
    await page.clock.fastForward(5_000);
    await page.waitForTimeout(60);
  }
}

test("GAP-271: a lost answer leaves the form on screen while the connection is down, and is read again once it is back", async ({
  page,
}) => {
  await page.clock.install({ time: BEFORE });
  await mockVehicles(page);
  await mockOperateDashboardEndpoints(page);
  await mockJson(page, "**/api/driver", 200, [{ id: "d1", name: "Sunil", mobile: null }]);
  const line = await connection(page);
  await page.goto("/vehicles/v1/daily-lease/new");
  await page.getByRole("button", { name: "Choose driver" }).click();
  await page.getByRole("button", { name: /Sunil/ }).click();
  await enterFive(page, page);

  line.up = false;
  line.reads = [];
  await page.getByRole("button", { name: "Start daily lease" }).click();
  await expect(page.getByText(WORDS)).toBeVisible();
  await aMinutePasses(page);
  await expect(page.getByText(WORDS)).toBeVisible();
  await expect(page.getByRole("button", { name: "Rs 0.05" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Sunil/ })).toBeVisible();
  // Only the one small question, less and less often.
  expect(new Set(line.reads)).toEqual(new Set(["/api/session"]));
  expect(line.reads.length).toBeLessThan(8);

  // A connection that comes back only long enough to answer that takes nothing away either.
  line.sessionUp = true;
  await aMinutePasses(page);
  expect(new Set(line.reads).size).toBeGreaterThan(1);
  await expect(page.getByText(WORDS)).toBeVisible();
  await expect(page.getByRole("button", { name: "Rs 0.05" })).toBeVisible();

  line.up = true;
  line.reads = [];
  await aMinutePasses(page);
  expect(line.reads.filter((path) => path !== "/api/session")).not.toEqual([]);
  const once = line.reads.length;
  await aMinutePasses(page);
  expect(line.reads).toHaveLength(once);
  await expect(page.getByRole("button", { name: "Rs 0.05" })).toBeVisible();
});

test("GAP-271: a lost answer leaves Home's cards on screen while the connection is down, and is read again once it is back", async ({
  page,
}) => {
  await page.clock.install();
  await openHomeWith(page, {
    today: [lease(1, "Nimal Silva"), lease(2, "Kamal Fernando")],
    earlier: [earlierDay(1, 1, "Nimal Silva")],
  });
  const paid = page.getByRole("button", { name: "Paid in full" });
  await expect(paid).toHaveCount(3);
  const line = await connection(page);
  line.up = false;
  await paid.first().click();
  await expect(page.getByText(WORDS)).toBeVisible();
  await aMinutePasses(page);
  await expect(page.getByText(WORDS)).toBeVisible();
  await expect(paid).toHaveCount(3);
  // No card has given way to an error; one row says that they are old (GAP-321).
  await expect(page.getByRole("alert", { name: /^Couldn't load/ })).toHaveCount(0);
  await expect(page.getByText(/^Couldn't refresh\. What is shown was read on/)).toBeVisible();
  await expect(page.getByRole("button", { name: /try again/i })).toHaveCount(1);

  line.up = true;
  line.reads = [];
  await aMinutePasses(page);
  await expect.poll(() => line.reads).toContain("/api/day-record");
  await expect(paid).toHaveCount(3);
});

test("GAP-271: closing the month says so when no answer came, and does not offer the next month unexplained", async ({
  page,
}) => {
  await page.clock.install({ time: AFTER });
  await mockVehicles(page);
  await mockOperateDashboardEndpoints(page);
  const checklist = {
    unconfirmedDays: 0,
    openTrips: 0,
    unreconciledAdvances: 0,
    pendingObligations: 0,
    openIncidents: 0,
    dayCardsGeneratedThrough: "2026-12-31",
  };
  let period = { id: "p1", periodStart: "2026-12-01", periodEnd: "2026-12-31" };
  await page.route("**/api/accounting-period/checklist", (route) =>
    route.fulfill({ json: { period, checklist } }),
  );
  await mockJson(page, "**/api/payment", 200, []);
  // Nothing from the server at all, though the month was closed there.
  const line = await connection(page);
  await page.goto("/period/close");
  await page.getByRole("button", { name: "Close this month" }).click();
  line.up = false;
  period = { id: "p2", periodStart: "2027-01-01", periodEnd: "2027-01-31" };
  await page.getByRole("button", { name: "Close December permanently" }).click();
  await expect(page.getByText(WORDS)).toBeVisible();
  // Clear of the tab bar, without scrolling.
  const said = await page.getByText(WORDS).boundingBox();
  const tabs = await page.getByRole("navigation").boundingBox();
  expect((said?.y ?? 0) + (said?.height ?? 0)).toBeLessThanOrEqual(tabs?.y ?? 0);
  await page.screenshot({ path: test.info().outputPath("close-lost.png") });
  line.up = true;
  await aMinutePasses(page);
  await expect(page.getByText(/December.*is closed\./)).toBeVisible();
  await expect(page.getByText(/1 January 2027.*is now open/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Close this month" })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("close-known.png") });
});

test("M-58: Export CSV tapped after midnight downloads the dates on screen", async ({ page }) => {
  await page.clock.install({ time: BEFORE });
  await mockVehicles(page);
  await mockOperateDashboardEndpoints(page);
  const asked: string[] = [];
  await page.route("**/api/reports/export?*", async (route) => {
    asked.push(new URL(route.request().url()).search);
    await route.fulfill({ status: 200, contentType: "text/csv", body: "Date\r\n" });
  });
  await page.goto("/reports/export");
  const dates = page.getByLabel(/opens a date picker$/);
  await expect(dates).toHaveCount(2);
  const shown = await dates.evaluateAll((all) => all.map((d) => (d as HTMLInputElement).value));
  await page.clock.setSystemTime(AFTER);
  await page.getByRole("button", { name: "Export CSV" }).click();
  await expect.poll(() => asked).toEqual([`?from=${shown[0] ?? ""}&to=${shown[1] ?? ""}`]);
  expect(shown[1]).toBe("2026-12-31");
});

test("M-58: collecting from a customer by the first tap after midnight starts on the new day", async ({
  page,
}) => {
  await page.clock.install({ time: BEFORE });
  await mockPeople(page);
  await mockJson(page, "**/api/customer/c1/obligation", 200, [
    { ...ARREARS, kind: "rent", leaseId: "l1", vehicleId: "v1" },
  ]);
  await page.goto("/people/customers/c1");
  const collect = page.getByRole("button", { name: /Collect/ }).first();
  await expect(collect).toBeVisible();
  await page.clock.setSystemTime(AFTER);
  await collect.click();
  await expect(page.getByRole("dialog").getByLabel(/opens a date picker$/)).toHaveValue(
    "2027-01-01",
  );
});

test("M-58: the new day's read failing behind the deposit sheet leaves the arrears chosen, and sends them", async ({
  page,
}) => {
  const writes = await openDriver(page);
  const failing = { views: 0 };
  await page.route(/\/api\/driver\/d1\/view\?/, async (route) => {
    failing.views += 1;
    await route.abort();
  });
  await page.clock.setSystemTime(AFTER);
  // A tap on nothing: the new day's read starts.
  await page.getByRole("heading", { name: "Sunil Perera" }).click();
  await expect.poll(() => failing.views).toBeGreaterThan(0);
  const sheet = await openMovement(page);
  await sheet.getByLabel("Movement").selectOption("applied");
  const arrears = sheet.getByLabel("Arrears");
  await arrears.selectOption(ARREARS.id);
  await enterFive(page, sheet);
  await aMinutePasses(page);
  expect(failing.views).toBeGreaterThan(3);
  await expect(page.getByText("Try again")).toBeAttached();
  await expect(arrears).toHaveValue(ARREARS.id);
  await sheet.getByRole("button", { name: "Record movement" }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]?.body).toMatchObject({ movementType: "applied", obligationId: ARREARS.id });
});

test("GAP-271: signed out after a lost answer, the form and the sentence stay", async ({
  page,
}) => {
  await page.clock.install({ time: BEFORE });
  await mockVehicles(page);
  await mockOperateDashboardEndpoints(page);
  await mockJson(page, "**/api/driver", 200, [{ id: "d1", name: "Sunil", mobile: null }]);
  let signedOut = false;
  await page.route("**/api/**", async (route) => {
    if (!signedOut) return route.fallback();
    if (route.request().method() === "POST") return route.abort();
    return route.fulfill({
      status: 401,
      json: { code: "INVALID_TOKEN", error: "Invalid token", requestId: "r1" },
    });
  });
  await page.goto("/vehicles/v1/daily-lease/new");
  await page.getByRole("button", { name: "Choose driver" }).click();
  await page.getByRole("button", { name: /Sunil/ }).click();
  await enterFive(page, page);
  signedOut = true;
  await page.getByRole("button", { name: "Start daily lease" }).click();
  await expect(page.getByText(WORDS)).toBeVisible();
  await aMinutePasses(page);
  await expect(page.getByText(WORDS)).toBeVisible();
  await expect(page.getByRole("button", { name: "Rs 0.05" })).toBeVisible();
});
