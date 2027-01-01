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
 * when what is owed changes while it is open (GAP-319). Every case of each is
 * in `CollectPaymentAgain.test.tsx`; these are the ones a browser decides.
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

/** The lease screen, for a customer who owes Rs 7 for July and for August. */
async function openLease(page: Page) {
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
  const dues = paymentsServer([dueOf("july", "2026-07-12"), dueOf("august", "2026-08-12")]);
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
  for (const key of "700") await page.getByRole("button", { name: key, exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(confirm(page)).toBeEnabled();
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
  const api = await openLease(page);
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
  await page.waitForTimeout(600);
  await done.click();
  await expect(sheet(page)).toBeHidden();
});

test("GAP-319: back in the app after somebody else collected July: taps meant for Confirm save nothing", async ({
  page,
}) => {
  const api = await openLease(page);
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
  const api = await openLease(page);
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
  const api = await openLease(page);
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
