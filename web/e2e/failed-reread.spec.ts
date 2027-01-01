import { expect, test, type Page } from "@playwright/test";
import { goOffline, goOnline } from "./support/connection.js";
import { earlierDay, lease, openHomeWith } from "./support/homeWorkload.js";
import {
  expectNoHorizontalScrollAt360And320,
  mockJson,
  mockOperateDashboardEndpoints,
  SESSION_OPERATE,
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
const BROKEN = { status: 500, json: { code: "INTERNAL_ERROR", error: "No", requestId: "r1" } };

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

/**
 * After a failure, until no read is still being tried. A return to the tab asks
 * for none that is under way, so one whose last try is out would keep its old
 * answer and the return would read nothing.
 */
async function readsHaveFailed(page: Page) {
  await expect(page.locator("button", { hasText: /^Try again$/ }).first()).toBeAttached();
  await expect(page.locator("button", { hasText: /^(Trying|Still trying)…$/ })).toHaveCount(0);
}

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
  // It fills in the first vehicle itself, once the list is there.
  await expect(sheet.getByRole("button", { name: "Vehicle: WP CAB-1001" })).toBeVisible();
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
    if (fault === "broken") await readsHaveFailed(page);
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

/** One record on screen, which another device then changes while this one cannot read it. */
async function changedElsewhere(page: Page, address: string, records: Record<string, unknown>) {
  await page.clock.install({ time: START });
  const state = { records, failing: null as RegExp | null, hanging: null as RegExp | null };
  const writes: { path: string; body: unknown }[] = [];
  const reads: string[] = [];
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET") {
      writes.push({ path, body: request.postDataJSON() });
      return route.fulfill({ status: 200, json: { id: "saved" } });
    }
    reads.push(path);
    if (state.hanging?.test(path) === true) return;
    if (state.failing?.test(path) === true) return route.fulfill(BROKEN);
    const record = state.records[path];
    if (record !== undefined) return route.fulfill({ status: 200, json: record });
    if (path === "/api/session") return route.fulfill({ status: 200, json: SESSION_OPERATE });
    return route.fulfill({ status: 200, json: [] });
  });
  await page.goto(address);
  return { state, writes, reads };
}
const ALL_BUT_SESSION = /^\/api\/(?!session)/;
const WAITS = `Couldn't refresh. ${READ} Try again before saving.`;

const incident = (received: string) => ({
  id: "i1",
  vehicleId: "v1",
  leaseId: "l1",
  tripId: null,
  occurredOn: "2026-12-01",
  description: "Bumper",
  status: "recovery_pending",
  offRoadFrom: null,
  offRoadTo: null,
  rentTreatment: null,
  closedAt: null,
  bottomLine: {
    totalRepairCostMinor: "10000000",
    totalRecoveredMinor: received,
    pendingRecoveryMinor: "0",
    netCostMinor: "0",
  },
  recoveries: [
    {
      id: "r1",
      incidentId: "i1",
      source: "customer",
      agreedAmountMinor: "5000000",
      receivedAmountMinor: received,
      replacesId: null,
      belongsToPeriodStart: null,
      voidedAt: null,
      voidedReason: null,
    },
  ],
  insuranceClaim: {
    id: "c1",
    incidentId: "i1",
    claimedAmountMinor: "6000000",
    excessBorneMinor: "1000000",
    status: "submitted",
    receivedAmountMinor: received,
    receivedOn: null,
  },
});

for (const [sheetName, open, path] of [
  ["Mark received", /^Mark received$/, "/api/incident/i1/recovery/r1/receive"],
  ["Settle insurance claim", /Insurance claim/, "/api/incident/i1/insurance-claim/c1/settle"],
] as const) {
  test(`GAP-321: ${sheetName} does not save an old amount over a newer one`, async ({ page }) => {
    const { state, writes } = await changedElsewhere(page, "/incidents/i1", {
      "/api/incident/i1": incident("2000000"),
    });
    await expect(page.getByText("Bumper")).toBeVisible();
    state.records["/api/incident/i1"] = incident("3500000");
    state.failing = ALL_BUT_SESSION;
    await comeBack(page);
    await secondsPass(page, 20);
    await page.getByRole("button", { name: open }).click();
    const sheet = page.getByRole("dialog", { name: sheetName });
    await expect(sheet.getByText(WAITS)).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Rs 20,000" })).toBeVisible();
    const save = sheet.getByRole("button", { name: "Save", exact: true });
    await expect(save).toBeDisabled();
    await expectNoHorizontalScrollAt360And320(page);

    state.failing = null;
    await sheet.getByRole("button", { name: "Try again" }).click();
    await expect(sheet.getByRole("button", { name: "Rs 35,000" })).toBeVisible();
    await save.click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]).toMatchObject({ path, body: { receivedAmountMinor: "3500000" } });
  });
}

const rental = (rent: string) => ({
  id: "l1",
  vehicleId: "v1",
  customerId: "c1",
  status: "active",
  startDate: "2026-01-12",
  endDate: null,
  billingDay: 12,
  rentAmountMinor: rent,
  mileageDailyLimitKm: 100,
  mileageExcessRateMinor: "5000",
  reminderDaysBefore: 3,
});

test("GAP-321: Renew does not put an old rent back", async ({ page }) => {
  const { state, writes } = await changedElsewhere(page, "/leases/l1", {
    "/api/lease/l1": rental("5000000"),
    "/api/customer/c1": { id: "c1", name: "Kamal", customerType: "person" },
  });
  await expect(page.getByText("Monthly amount")).toBeVisible();
  state.records["/api/lease/l1"] = rental("6000000");
  state.failing = ALL_BUT_SESSION;
  await comeBack(page);
  await secondsPass(page, 20);
  await page.getByRole("button", { name: "Lease actions" }).click();
  await page.getByRole("button", { name: "Renew" }).click();
  const sheet = page.getByRole("dialog", { name: "Renew" });
  await expect(sheet.getByText(WAITS)).toBeVisible();
  const save = sheet.getByRole("button", { name: "Save new terms" });
  await expect(save).toBeDisabled();
  await sheet.getByRole("button", { name: "More" }).click();
  await sheet.getByLabel("Daily km limit").fill("150");

  state.failing = null;
  await sheet.getByRole("button", { name: "Try again" }).click();
  await expect(sheet.getByRole("button", { name: "Rs 60,000" })).toBeVisible();
  // What was typed is still there.
  await expect(sheet.getByLabel("Daily km limit")).toHaveValue("150");
  await save.click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]?.body).toEqual({ rentAmountMinor: "6000000", mileageDailyLimitKm: 150 });
});

/** The two whose old figure the server would write over the new one, each open with the old figure in it. */
const OVERWRITERS = [
  {
    name: "Renew",
    address: "/leases/l1",
    record: "/api/lease/l1",
    was: rental("7000000"),
    now: rental("8000000"),
    open: async (page: Page) => {
      await page.getByRole("button", { name: "Lease actions" }).click();
      await page.getByRole("button", { name: "Renew" }).click();
    },
    old: "Rs 70,000",
    fresh: "Rs 80,000",
    save: "Save new terms",
    sends: { rentAmountMinor: "8000000" },
  },
  {
    name: "Mark received",
    address: "/incidents/i1",
    record: "/api/incident/i1",
    was: incident("2000000"),
    now: incident("3500000"),
    open: (page: Page) => page.getByRole("button", { name: "Mark received", exact: true }).click(),
    old: "Rs 20,000",
    fresh: "Rs 35,000",
    save: "Save",
    sends: { receivedAmountMinor: "3500000" },
  },
] as const;

for (const form of OVERWRITERS) {
  const start = async (page: Page) => {
    const it = await changedElsewhere(page, form.address, {
      [form.record]: form.was,
      "/api/customer/c1": { id: "c1", name: "Kamal", customerType: "person" },
    });
    await expect(page.getByText(form.old).first()).toBeVisible();
    const sheet = page.getByRole("dialog", { name: form.name });
    const save = sheet.getByRole("button", { name: form.save, exact: true });
    const expectHeld = async () => {
      await expect(sheet.getByRole("button", { name: form.old })).toBeVisible();
      await expect(sheet.getByText(/may have changed/)).toBeVisible();
      await expect(save).toBeDisabled();
      expect(it.writes).toEqual([]);
    };
    const expectFree = async () => {
      await expect(sheet.getByRole("button", { name: form.fresh })).toBeVisible();
      await expect(
        sheet.getByText(`Changed since you opened this: was ${form.old}.`),
      ).toBeVisible();
      await expectNoHorizontalScrollAt360And320(page);
      await save.click();
      await expect.poll(() => it.writes.length).toBe(1);
      expect(it.writes[0]?.body).toMatchObject(form.sends);
    };
    return { ...it, sheet, save, expectHeld, expectFree };
  };

  test(`GAP-321: ${form.name} stays held when its read hangs, and hangs again after Try again`, async ({
    page,
  }, testInfo) => {
    const { state, sheet, save, expectHeld, expectFree } = await start(page);
    await form.open(page);
    await expect(save).toBeEnabled();
    state.records[form.record] = form.now;
    state.hanging = ALL_BUT_SESSION;
    await comeBack(page);
    await secondsPass(page, 15);
    await expect(sheet.getByText(/^Checking the latest figure…/)).toBeVisible();
    await expectHeld();
    await expectNoHorizontalScrollAt360And320(page);
    await testInfo.attach("checking", { body: await page.screenshot(), contentType: "image/png" });
    await sheet.getByRole("button", { name: "Try again" }).click();
    await expect(sheet.getByRole("button", { name: "Still trying…" })).toBeVisible();
    await page.clock.runFor(2_000);
    await expectHeld();
    // Given up after its thirty seconds, asked for anew, and hanging still.
    await secondsPass(page, 20);
    await sheet.getByRole("button", { name: "Try again" }).click();
    await page.clock.runFor(2_000);
    await expectHeld();
    state.hanging = null;
    await secondsPass(page, 35);
    await sheet.getByRole("button", { name: "Try again" }).click();
    await expectFree();
  });

  test(`GAP-321: ${form.name} stays held when the connection is back, until it has been read again`, async ({
    page,
  }) => {
    const { state, sheet, expectHeld, expectFree } = await start(page);
    // Seen once, so that nothing of the app itself is still to be fetched.
    await form.open(page);
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await goOffline(page);
    await comeBack(page);
    await form.open(page);
    await expect(sheet.getByText(/^No connection\./)).toBeVisible();
    await expectHeld();
    state.records[form.record] = form.now;
    state.hanging = ALL_BUT_SESSION;
    await goOnline(page);
    await page.clock.runFor(2_000);
    await expectHeld();
    state.hanging = null;
    await secondsPass(page, 35);
    await sheet.getByRole("button", { name: "Try again" }).click();
    await expectFree();
  });

  test(`GAP-321: ${form.name} is not held by another read on the screen that fails`, async ({
    page,
  }) => {
    const { state, writes, sheet, save } = await start(page);
    state.failing = new RegExp(`^/api/(?!session|${form.record.slice("/api/".length)}$)`);
    await comeBack(page);
    await secondsPass(page, 20);
    await expect(page.getByText(/may have changed/).first()).toBeVisible();
    await form.open(page);
    await expect(sheet.getByText(/may have changed/)).toHaveCount(0);
    await save.click();
    await expect.poll(() => writes.length).toBe(1);
  });
}

test("GAP-321: signed out with a list to look at open, its figures go with the screen's", async ({
  page,
}) => {
  await changedElsewhere(page, "/people/drivers/d1", {
    "/api/driver/d1": {
      id: "d1",
      name: "Sunil",
      mobile: null,
      driverDayFeeMinor: null,
      driverTripFeeMinor: null,
      licenceExpiry: null,
      archivedAt: null,
    },
    "/api/driver/d1/balances": { driverId: "d1", owedToUsMinor: "750000", owedByUsMinor: "0" },
    "/api/driver/d1/view": {
      owedToUsMinor: "750000",
      owedByUsMinor: "0",
      days: [],
      trips: [],
      advances: [
        { id: "a1", issuedOn: "2026-12-01", amountMinor: "250000", status: "part_settled" },
      ],
      offsets: [],
      deposit: null,
      owedToUsObligations: [],
    },
    "/api/advance/a1/settlement": [
      {
        id: "s1",
        advanceId: "a1",
        kind: "spent",
        amountMinor: "123400",
        occurredOn: "2026-12-02",
        voidedAt: null,
        voidedReason: null,
        replacesId: null,
      },
    ],
  });
  await page
    .getByRole("button", { name: /View settlements/ })
    .first()
    .click();
  await expect(page.getByText("Rs 1,234")).toBeVisible();
  await page.route("**/api/**", (route) =>
    route.fulfill({
      status: 401,
      json: { code: "INVALID_TOKEN", error: "Invalid token", requestId: "r1" },
    }),
  );
  await comeBack(page);
  await secondsPass(page, 20);
  await expect(page.getByRole("alert")).toContainText("You've been signed out.");
  await expect(page.getByText("Rs 1,234")).toBeHidden();
  await expect(page.getByText("Rs 7,500").first()).toBeHidden();
});

test("GAP-321: the driver statement is not printed from old figures, and the browser's own print says that they are old", async ({
  page,
}) => {
  const { state } = await changedElsewhere(page, "/people/drivers/d1/statement", {
    "/api/driver/d1": { id: "d1", name: "Sunil", mobile: null },
    "/api/driver/d1/balances": { driverId: "d1", owedToUsMinor: "0", owedByUsMinor: "1200000" },
    "/api/driver/d1/view": {
      owedToUsMinor: "0",
      owedByUsMinor: "1200000",
      days: [],
      trips: [],
      advances: [],
      offsets: [],
      deposit: null,
      owedToUsObligations: [],
    },
  });
  const print = page.getByRole("button", { name: "Print" });
  await expect(print).toBeVisible();
  state.failing = ALL_BUT_SESSION;
  await comeBack(page);
  await secondsPass(page, 20);
  await expect(page.getByText(`Couldn't refresh. ${READ}`).first()).toBeAttached();
  await expect(print).toHaveCount(0);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-area").getByText(`Couldn't refresh. ${READ}`)).toBeVisible();
  await expect(page.locator(".print-area").getByText("Rs 12,000").first()).toBeVisible();
  await page.emulateMedia({ media: null });

  // Signed out, the figures go: from the screen, and from paper.
  await readsHaveFailed(page);
  await page.unroute("**/api/**");
  await page.route("**/api/**", (route) =>
    route.fulfill({
      status: 401,
      json: { code: "INVALID_TOKEN", error: "Invalid token", requestId: "r1" },
    }),
  );
  await comeBack(page);
  await secondsPass(page, 20);
  await expect(page.getByRole("alert")).toContainText("You've been signed out.");
  await expect(page.getByText("Rs 12,000").first()).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByText("Rs 12,000").first()).toBeHidden();
});

test("GAP-343: after a save with no answer, one read that never comes is called old and does not stop the others", async ({
  page,
}) => {
  const api = await fillInDailyLease(page);
  let hangs = true;
  await page.route("**/api/driver", (route) => (hangs ? undefined : route.fallback()));
  api.fault = "dead";
  await start(page).click();
  await expect(page.getByText(MAY_HAVE_BEEN_SAVED)).toBeVisible();
  api.fault = "none";
  await secondsPass(page, 60);
  await expect(page.getByText(`Couldn't refresh. ${READ}`)).toBeVisible();
  await expect(page.getByText(MAY_HAVE_BEEN_SAVED)).toBeVisible();
  await expectForm(page);
  await readsHaveFailed(page);
  api.reads = [];
  await comeBack(page);
  await expect.poll(() => api.reads).toContain("/api/vehicle/v1");
  hangs = false;
  await secondsPass(page, 15);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText(READ)).toHaveCount(0);
  await expectForm(page);
});

const rentDue = (over: Record<string, unknown>) => ({
  id: "44444444-4444-4444-8444-444444444444",
  kind: "rent",
  dueOn: "2026-12-12",
  effectiveDueOn: "2026-12-12",
  amountMinor: "7000000",
  settledMinor: "0",
  waivedMinor: "0",
  writtenOffMinor: "0",
  status: "pending",
  ...over,
});
const withDue = (page: Page) =>
  changedElsewhere(page, "/leases/l1", {
    "/api/lease/l1": rental("7000000"),
    "/api/lease/l1/obligation": [rentDue({})],
    "/api/customer/c1/obligation": [rentDue({})],
    "/api/customer/c1": { id: "c1", name: "Kamal", customerType: "person" },
  });
const DUES = "/api/lease/l1/obligation";

for (const [how, now, fresh] of [
  ["fell", rentDue({ status: "part_paid", settledMinor: "3000000" }), "Rs 40,000"],
  ["rose", rentDue({ amountMinor: "9000000" }), "Rs 90,000"],
  ["is gone", rentDue({ status: "paid", settledMinor: "7000000" }), null],
] as const) {
  test(`GAP-321: Write off a due that ${how} meanwhile never sends the old amount`, async ({
    page,
  }, testInfo) => {
    const { state, writes } = await withDue(page);
    await expect(page.getByText("Rs 70,000").first()).toBeVisible();
    state.failing = /obligation$/;
    await comeBack(page);
    await secondsPass(page, 20);
    await page.getByRole("button", { name: /Rent.*Rs 70,000/ }).click();
    await page.getByRole("button", { name: "Write off" }).click();
    const sheet = page.getByRole("dialog", { name: "Write off" });
    const save = sheet.getByRole("button", { name: "Write off", exact: true });
    await sheet.getByLabel("Reason").fill("Left the country");
    await expect(sheet.getByText(WAITS)).toBeVisible();
    await expect(save).toBeDisabled();
    state.records[DUES] = [now];
    state.failing = null;
    // Words put in while the sheet still hides the page are not read out.
    const told = await page.evaluateHandle(() => {
      const heard: string[] = [];
      const setText = (record: MutationRecord) => {
        const region = (record.target as Element).closest?.("[role=status]");
        if (region?.textContent.includes("no longer owed") !== true) return;
        heard.push(region.closest("[aria-hidden=true]") === null ? "read out" : "hidden");
      };
      new MutationObserver((records) => records.forEach(setText)).observe(document.body, {
        childList: true,
        subtree: true,
      });
      return heard;
    });
    await sheet.getByRole("button", { name: "Try again" }).click();
    if (fresh === null) {
      await expect(sheet).toHaveCount(0);
      const line = page.getByText(/^That due is no longer owed/);
      await expect(line).toBeVisible();
      expect(await told.jsonValue()).toEqual(["read out"]);
      await expectNoHorizontalScrollAt360And320(page);
      await testInfo.attach("gone", { body: await page.screenshot(), contentType: "image/png" });
      expect(writes).toEqual([]);
      await page.getByRole("heading", { level: 1 }).click();
      await expect(line).toHaveCount(0);
      return;
    }
    await expect(sheet.getByRole("button", { name: fresh })).toBeVisible();
    await expect(sheet.getByText("Changed since you opened this: was Rs 70,000.")).toBeVisible();
    await expect(sheet.getByLabel("Reason")).toHaveValue("Left the country");
    await save.click();
    await expect.poll(() => writes.length).toBe(1);
    expect(writes[0]?.body).toMatchObject({
      amountMinor: `${fresh.replace(/\D/g, "")}00`,
    });
  });
}

test("GAP-321: signed out on Collect payment's last step keeps the amount and its split", async ({
  page,
}) => {
  await withDue(page);
  await page.getByRole("button", { name: "Collect payment" }).click();
  const sheet = page.getByRole("dialog", { name: "Collect payment" });
  for (const key of ["7", "0", "0", "0", "0"]) {
    await sheet.getByRole("button", { name: key, exact: true }).click();
  }
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(sheet.getByRole("button", { name: /^Confirm/ })).toBeVisible();
  await page.route("**/api/**", (route) =>
    route.fulfill({
      status: 401,
      json: { code: "INVALID_TOKEN", error: "Invalid token", requestId: "r1" },
    }),
  );
  await comeBack(page);
  await secondsPass(page, 20);
  await expect(sheet.getByText("Rs 700").first()).toBeVisible();
});

test("GAP-321: the confirm to close the month, already open, says why it waits", async ({
  page,
}, testInfo) => {
  const { state } = await changedElsewhere(page, "/period/close", {
    "/api/accounting-period/checklist": {
      period: { id: "p1", periodStart: "2026-12-01", periodEnd: "2026-12-31" },
      checklist: {},
    },
  });
  await page.getByRole("button", { name: "Close this month" }).click();
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByRole("button", { name: "Close December permanently" });
  await expect(confirm).toBeEnabled();
  state.failing = ALL_BUT_SESSION;
  await comeBack(page);
  await secondsPass(page, 20);
  await expect(confirm).toBeDisabled();
  await expect(dialog.getByText(WAITS)).toBeVisible();
  await expectNoHorizontalScrollAt360And320(page);
  await testInfo.attach("dialog", { body: await page.screenshot(), contentType: "image/png" });
  state.failing = null;
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(confirm).toBeEnabled();
});

test("GAP-321: a date half typed is left alone when the paper is read again with another", async ({
  page,
}) => {
  const paper = (expiryDate: string) => [
    { id: "doc1", docType: "insurance", expiryDate, reference: "P-1" },
  ];
  const { state } = await changedElsewhere(page, "/vehicles/v1", {
    "/api/vehicle/v1": {
      id: "v1",
      registration: "NB-1234",
      vehicleType: "Bus",
      lifecycle: "active",
      serviceIntervalKm: null,
      arrangement: "B",
    },
    "/api/vehicle/v1/document": paper("2027-01-31"),
  });
  await expect(page.getByRole("button", { name: /P-1/ })).toBeVisible();
  state.failing = /document$/;
  await comeBack(page);
  await secondsPass(page, 20);
  await page.getByRole("button", { name: /P-1/ }).click();
  const sheet = page.getByRole("dialog", { name: "Renew paperwork" });
  const date = sheet.locator('input[type="date"]');
  await expect(date).toHaveValue("2027-01-31");
  await expect(sheet.getByText(WAITS)).toBeVisible();
  await date.focus();
  // The "1" of 12, which leaves January as it was: the browser says nothing of it.
  await page.keyboard.press("1");
  await readsHaveFailed(page);
  state.records["/api/vehicle/v1/document"] = paper("2027-06-30");
  state.failing = null;
  await comeBack(page);
  await expect(sheet.getByText(/^Changed since you opened this/)).toBeVisible();
  await page.keyboard.press("2");
  await expect(date).toHaveValue("2027-12-31");
});

test("GAP-321: signed out, a pad opened and closed again is no entry, even with the amount read again after it, and one saved is", async ({
  page,
}, testInfo) => {
  const { state } = await withDue(page);
  let isOut = false;
  await page.route("**/api/**", (route) =>
    isOut
      ? route.fulfill({
          status: 401,
          json: { code: "INVALID_TOKEN", error: "Invalid token", requestId: "r1" },
        })
      : route.fallback(),
  );
  const sheet = page.getByRole("dialog", { name: "Write off" });
  const pad = page.getByRole("dialog", { name: "Amount" });
  const cover = page.getByText("You've been signed out.", { exact: true });
  const openPad = async () => {
    await page.getByRole("button", { name: /Rent.*Rs 70,000/ }).click();
    await page.getByRole("button", { name: "Write off" }).click();
    await sheet.getByRole("button", { name: "Rs 70,000" }).click();
    await expect(pad).toBeVisible();
    // Until it has the focus, Escape is still for the sheet beneath it.
    await expect
      .poll(() => pad.evaluate((element) => element.contains(document.activeElement)))
      .toBe(true);
  };
  const signOut = async () => {
    isOut = true;
    await comeBack(page);
    await secondsPass(page, 20);
  };
  await openPad();
  await page.keyboard.press("Escape");
  await expect(pad).toHaveCount(0);
  await expect(sheet).toBeVisible();
  // The due has gone up on the server, and the sheet follows it.
  state.records[DUES] = [rentDue({ amountMinor: "9000000" })];
  await comeBack(page);
  await expect(sheet.getByText("Changed since you opened this: was Rs 70,000.")).toBeVisible();
  await signOut();
  await expect(cover).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => page.innerText("body")).not.toMatch(/Kamal|Rs \d/);

  isOut = false;
  state.records[DUES] = [rentDue({})];
  await page.reload();
  await openPad();
  await pad.getByRole("button", { name: "5", exact: true }).click();
  await pad.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("button", { name: "Rs 700,000.05" })).toBeVisible();
  await signOut();
  await expect(
    sheet.getByText(/^You've been signed out\. What is shown was read on/),
  ).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Rs 700,000.05" })).toBeVisible();
  // Behind it is the cover: nothing of the page is drawn, in words or dimmed.
  const behind = page.locator("#root");
  await expect(behind).toContainText("You've been signed out.");
  await expect.poll(() => behind.innerText()).not.toMatch(/Kamal|Rent|Rs \d/);
  await testInfo.attach("kept", { body: await page.screenshot(), contentType: "image/png" });

  // Closed, the sheet goes under the cover too.
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(cover).toBeVisible();
  await expect.poll(() => page.innerText("body")).not.toMatch(/Kamal|Rs \d/);
});

test("GAP-321: signed out with an amount half keyed, only its pad is shown, and what it is saved to comes back with it", async ({
  page,
}, testInfo) => {
  await withDue(page);
  await page.getByRole("button", { name: /Rent.*Rs 70,000/ }).click();
  await page.getByRole("button", { name: "Write off" }).click();
  const sheet = page.locator("[role=dialog]", { has: page.getByText("Reason") });
  await sheet.getByRole("button", { name: "Rs 70,000" }).click();
  const pad = page.getByRole("dialog", { name: "Amount" });
  await pad.getByRole("button", { name: "5", exact: true }).click();
  await expect(sheet).toBeVisible();
  await page.route("**/api/**", (route) =>
    route.fulfill({
      status: 401,
      json: { code: "INVALID_TOKEN", error: "Invalid token", requestId: "r1" },
    }),
  );
  await comeBack(page);
  await secondsPass(page, 20);
  await expect(sheet).toBeHidden();
  await expect(pad).toBeVisible();
  await testInfo.attach("pad", { body: await page.screenshot(), contentType: "image/png" });
  await pad.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("button", { name: "Rs 700,000.05" })).toBeVisible();
});
