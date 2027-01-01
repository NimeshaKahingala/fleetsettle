import type { LeaseResponse } from "@fleetsettle/shared/schemas";
import { expect, test, type Page } from "@playwright/test";
import { paymentsServer, dueOf, type PaymentBody } from "../src/test/paymentsServer.js";
import { goOffline, goOnline } from "./support/connection.js";
import {
  ME_OPERATE,
  SESSION_OPERATE,
  expectNoHorizontalScrollAt360And320,
  mockJson,
} from "./support/mocks.js";

/**
 * Collect payment when its answer is lost and it is tried again (GAP-317), and
 * when what is owed changes while it is open (GAP-319), and what those left
 * (GAP-392). Every case of each is in `CollectPaymentAgain.test.tsx`; these are
 * the ones a browser decides.
 */
const LOST =
  "The server didn't answer, so this may have been saved. Check what is recorded before saving it again.";
const MOVED = "What is owed has changed. Check the amount.";
const JULY = /Rent · 12 Jul\s*Rs 7\s*settled/;
const AUGUST = /Rent · 12 Aug\s*Rs 7\s*settled/;

const lease: LeaseResponse = {
  id: "l1",
  vehicleId: "v1",
  customerId: "c1",
  status: "active",
  startDate: "2026-01-12",
  endDate: null,
  billingDay: 12,
  rentAmountMinor: "700",
  mileageDailyLimitKm: null,
  mileageExcessRateMinor: null,
  reminderDaysBefore: 3,
};

const JULY_AND_AUGUST = [dueOf("july", "2026-07-12"), dueOf("august", "2026-08-12")];

/** The pad, from the lease screen, with the amount typed. They owe Rs 7 on each due. */
async function openLease(page: Page, owed = JULY_AND_AUGUST, amount = "700") {
  await mockJson(page, "**/api/me", 200, ME_OPERATE);
  await mockJson(page, "**/api/session", 200, SESSION_OPERATE);
  await mockJson(page, "**/api/customer/c1", 200, {
    id: "c1",
    customerType: "person",
    name: "Nimal Perera",
    nic: null,
    registrationNo: null,
    contactPerson: null,
    mobile: null,
    address: null,
  });
  await mockJson(page, "**/api/lease/l1", 200, lease);
  await mockJson(page, "**/api/lease/l1/billing-period", 200, []);
  const dues = paymentsServer(owed);
  const state = { ...dues, sent: [] as PaymentBody[], loseNext: false, reads: 0, signedOut: false };
  const refused = {
    status: 401,
    json: { code: "INVALID_TOKEN", error: "Invalid token", requestId: "r1" },
  };
  await page.route("**/obligation", (route) => {
    if (route.request().url().includes("/customer/")) state.reads += 1;
    return route.fulfill(state.signedOut ? refused : { json: dues.open() });
  });
  await page.route("**/api/payment", (route) => {
    const body = route.request().postDataJSON() as PaymentBody;
    state.sent.push(body);
    if (state.signedOut) return route.fulfill(refused);
    const json = dues.pay(body);
    if (state.loseNext) {
      state.loseNext = false;
      return route.abort();
    }
    return route.fulfill({ status: 201, json });
  });
  await page.goto("/leases/l1");
  await page.getByRole("button", { name: "Collect payment" }).click();
  for (const key of amount) await page.getByRole("button", { name: key, exact: true }).click();
  return state;
}

/** Long enough that a tap on what has just appeared is taken for it (`useTapGuard`). */
const beRead = (page: Page) => page.waitForTimeout(600);

/** And its preview, read. */
async function openPreview(page: Page, owed = JULY_AND_AUGUST, amount = "700") {
  const state = await openLease(page, owed, amount);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(confirm(page)).toBeEnabled();
  await beRead(page);
  return state;
}

const sheet = (page: Page) => page.getByRole("dialog", { name: "Collect payment" });
const confirm = (page: Page) => sheet(page).getByRole("button", { name: "Confirm" });
const amount = (page: Page) => page.getByRole("textbox", { name: "Amount received" });
const comeBack = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
const shot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath(`${name}.png`) });

test("GAP-317: saved, its answer lost, and confirmed again: July is never shown as August, and the sheet says what was settled", async ({
  page,
}) => {
  const api = await openPreview(page);
  const before = await confirm(page).boundingBox();
  api.loseNext = true;
  await confirm(page).click();
  await expect(sheet(page).getByText(LOST)).toBeInViewport({ ratio: 1 });
  await expect(sheet(page).getByText(/^What is owed has changed since/)).toBeInViewport({
    ratio: 1,
  });
  await expect(sheet(page).getByRole("listitem")).toHaveText([JULY]);
  // It has not moved under the thumb.
  expect(await confirm(page).boundingBox()).toEqual(before);
  await shot(page, "answer-lost");
  // Coming back to the app changes none of it.
  await comeBack(page);
  await expect(confirm(page)).toBeEnabled();

  await confirm(page).click();
  const saved = sheet(page).getByText("Saved. This is where the money went:");
  await expect(saved).toBeFocused();
  await expect(sheet(page).getByRole("listitem")).toHaveText([JULY]);
  await shot(page, "saved");
  const done = sheet(page).getByRole("button", { name: "Done" });
  await expect(done).toBeInViewport({ ratio: 1 });
  expect((await done.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(api.sent).toHaveLength(2);
  expect(api.sent[1]).toEqual(api.sent[0]);
  expect(api.recorded()).toBe(1);
  await expectNoHorizontalScrollAt360And320(page);
  await beRead(page);
  await done.click();
  await expect(sheet(page)).toBeHidden();
});

test("GAP-319: back in the app after somebody else collected July: taps meant for Confirm save nothing", async ({
  page,
}) => {
  const api = await openPreview(page);
  const box = await confirm(page).boundingBox();
  const at = [
    (box?.x ?? 0) + (box?.width ?? 0) / 2,
    (box?.y ?? 0) + (box?.height ?? 0) / 2,
  ] as const;
  api.change((rows) => rows.slice(1));
  await comeBack(page);
  await expect(sheet(page).getByText(MOVED)).toBeVisible();
  await page.mouse.dblclick(...at);
  await expect(amount(page)).toHaveText("Rs 7");
  await page.waitForTimeout(500);
  expect(api.sent).toEqual([]);
  await shot(page, "changed");
  await expectNoHorizontalScrollAt360And320(page);
});

test("GAP-319: back in the app with no connection, a payment can still be held, and what it settled is told", async ({
  page,
}) => {
  const api = await openPreview(page);
  await goOffline(page);
  await comeBack(page);
  await expect(confirm(page)).toBeEnabled();
  await confirm(page).click();
  await expect(sheet(page).getByText(/^Your last entry is waiting/)).toBeVisible();
  // Meanwhile, at the office.
  api.change((rows) => rows.slice(1));
  await goOnline(page);
  await expect(
    sheet(page).getByText("Saved, but what was owed had changed. This is where the money went:"),
  ).toBeVisible();
  await expect(sheet(page).getByRole("listitem")).toHaveText([AUGUST]);
  await shot(page, "saved-elsewhere");
  expect(api.sent).toHaveLength(1);
});

test("GAP-317: the session ends after the answer was lost: the payment stays as it was sent", async ({
  page,
}) => {
  const api = await openPreview(page);
  api.loseNext = true;
  await confirm(page).click();
  await expect(sheet(page).getByText(LOST)).toBeVisible();
  api.signedOut = true;
  await mockJson(page, /\/api\/(session|lease|customer)/, 401, {
    code: "INVALID_TOKEN",
    error: "Invalid token",
    requestId: "r1",
  });
  await comeBack(page);
  await page.waitForTimeout(1_000);
  await expect(sheet(page).getByText("You've been signed out.")).toBeInViewport({ ratio: 1 });
  await expect(sheet(page).getByRole("listitem")).toHaveText([JULY]);
  await confirm(page).click();
  await expect(sheet(page).getByText("Invalid token")).toBeVisible();
  await expect(sheet(page).getByRole("listitem")).toHaveText([JULY]);
  await shot(page, "signed-out");
});

for (const [side, x] of [
  ["right", 260],
  ["left", 100],
] as const) {
  test(`GAP-392: two quick taps on the ${side} of Save: the preview stays, and nothing is sent until it is tapped again`, async ({
    page,
  }) => {
    const api = await openLease(page);
    const save = await page.getByRole("button", { name: "Save" }).boundingBox();
    const y = (save?.y ?? 0) + 8;
    await page.mouse.click(x, y);
    await page.waitForTimeout(120);
    await page.mouse.click(x, y);
    await beRead(page);
    await expect(sheet(page).getByRole("listitem")).toHaveText([JULY]);
    expect(api.sent).toEqual([]);
    await confirm(page).click();
    await expect(sheet(page)).toBeHidden();
    expect(api.recorded()).toBe(1);
  });
}

for (const count of [1, 3, 4, 8]) {
  test(`GAP-392: ${count.toString()} dues, and the answer lost: it is said right above Confirm, which has not moved`, async ({
    page,
  }) => {
    const owed = Array.from({ length: count + 1 }, (_, i) =>
      dueOf(`due ${i.toString()}`, `2026-0${(i + 1).toString()}-12`),
    );
    const api = await openPreview(page, owed, (count * 700).toString());
    const before = await confirm(page).boundingBox();
    await expect(confirm(page)).toBeInViewport({ ratio: 1 });
    await expect(sheet(page).getByText(/^Received/)).toBeInViewport({ ratio: 1 });
    await shot(page, "preview");

    api.loseNext = true;
    await confirm(page).click();
    const lost = sheet(page).getByText(LOST);
    await expect(lost).toBeInViewport({ ratio: 1 });
    await expect(sheet(page).getByText(/^What is owed has changed since/)).toBeInViewport({
      ratio: 1,
    });
    await expect(sheet(page).getByRole("status").filter({ hasText: LOST })).toHaveCount(1);
    await expect(confirm(page)).toBeEnabled();
    expect(await confirm(page).boundingBox()).toEqual(before);
    const said = await lost.boundingBox();
    const gap = (before?.y ?? 0) - ((said?.y ?? 0) + (said?.height ?? 0));
    expect(gap).toBeGreaterThanOrEqual(8);
    expect(gap).toBeLessThanOrEqual(16);
    await shot(page, "answer-lost");

    // Every due can still be reached, with Confirm where it was.
    const last = sheet(page).getByRole("listitem").last();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    expect(await confirm(page).boundingBox()).toEqual(before);

    await goOffline(page);
    await confirm(page).click();
    await expect(sheet(page).getByText(/^About your last entry/)).toBeInViewport({ ratio: 1 });
    expect(await confirm(page).boundingBox()).toEqual(before);
    await shot(page, "held");
    await goOnline(page);

    await expect(sheet(page).getByText("Saved. This is where the money went:")).toBeInViewport({
      ratio: 1,
    });
    await expect(sheet(page).getByRole("button", { name: "Done" })).toBeInViewport({ ratio: 1 });
    await shot(page, "saved");
    expect(api.recorded()).toBe(1);
    await expectNoHorizontalScrollAt360And320(page);
  });
}

test("GAP-392: held, the sheet closed, and July collected meanwhile: the screen says where it went", async ({
  page,
}) => {
  const api = await openPreview(page);
  await goOffline(page);
  await confirm(page).click();
  await expect(sheet(page).getByText(/^Your last entry is waiting/)).toBeVisible();
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await expect(sheet(page)).toBeHidden();
  api.change((rows) => rows.slice(1));
  const tabs = page.getByRole("navigation", { name: "Operate" });
  const before = await tabs.boundingBox();
  await goOnline(page);

  const said = page.getByText("Rs 7 from Nimal Perera was saved, but what was owed had changed.");
  await expect(said).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("It went to: Rent · 12 Aug, Rs 7, settled.")).toBeInViewport({
    ratio: 1,
  });
  expect(await tabs.boundingBox()).toEqual(before);
  const dismiss = page.getByRole("button", { name: /^Dismiss/ });
  const box = await dismiss.boundingBox();
  expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(44);
  await shot(page, "said-on-the-screen");
  // It waits for somebody to look.
  await page.waitForTimeout(6_000);
  await expect(said).toBeVisible();
  await expectNoHorizontalScrollAt360And320(page);
  await dismiss.click();
  await expect(said).toBeHidden();
  expect(api.sent).toHaveLength(1);
});
