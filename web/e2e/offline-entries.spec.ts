import { expect, test, type Page } from "@playwright/test";
import { lease, openHomeWith } from "./support/homeWorkload.js";
import { expectNoHorizontalScrollAt360And320, mockJson } from "./support/mocks.js";
import { mockPeople } from "./support/people.js";

/**
 * GAP-280 (M-61): an entry saved with no connection is sent as it stood when
 * Save was tapped, whatever the sheet holds by the time the connection returns.
 * GAP-279: one whose answer was lost, and is tried again, is one entry.
 */

const WAITING = "Your last entry is waiting for a connection. Keep the app open until it is sent.";
const BOTH_WAITING =
  "Your last 2 entries are waiting for a connection. Keep the app open until they are sent.";

type Entry = Record<string, unknown> & { requestKey?: string };

/** The Worker's own list of what reached it on `path`, and how many it was given at once. */
async function received(page: Page, path: string) {
  const state = { entries: [] as Entry[], most: 0 };
  let now = 0;
  await page.route(`**${path}`, async (route) => {
    now += 1;
    state.most = Math.max(state.most, now);
    state.entries.push(route.request().postDataJSON() as Entry);
    await new Promise((resolve) => setTimeout(resolve, 150));
    now -= 1;
    await route.fulfill({ status: 201, json: { id: `e${state.entries.length.toString()}` } });
  });
  return state;
}

/** Long enough for anything that is going to be sent to have been. */
const settle = (page: Page) => page.waitForTimeout(700);

async function enterAmount(page: Page, digit: string) {
  await page
    .getByRole("dialog")
    .last()
    .getByRole("button", { name: /^Enter amount/ })
    .click();
  await page.getByRole("button", { name: digit, exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).last().click();
}

async function openHome(page: Page) {
  await mockJson(page, "**/api/vehicle", 200, []);
  await mockJson(page, "**/api/business-member", 200, []);
  const got = await received(page, "/api/expense");
  await openHomeWith(page, { today: [lease(1, "Nimal Silva")] });
  await expect(page.getByRole("button", { name: "Paid in full" })).toBeVisible();
  return got;
}

const expense = (page: Page) => page.getByRole("dialog", { name: "Record expense" });
const record = (page: Page) => expense(page).getByRole("button", { name: "Record expense" });

async function openExpense(page: Page) {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: /^Expense/ }).click();
  await expect(expense(page)).toBeVisible();
}

async function enterExpense(page: Page, digit: string, category: string) {
  await enterAmount(page, digit);
  await page.getByRole("button", { name: "Choose category" }).click();
  await page.getByRole("button", { name: category, exact: true }).click();
}

async function closeSheet(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

/** Fuel of 5, saved with no connection, and the sheet closed. */
async function saveFiveOfFuelOffline(page: Page) {
  await openExpense(page);
  await enterExpense(page, "5", "Fuel");
  await page.context().setOffline(true);
  await record(page).click();
  await closeSheet(page);
}

test("the sheet left closed: the 5 of fuel is sent once, and Home has not moved", async ({
  page,
}) => {
  const got = await openHome(page);
  const before = await page.screenshot({ animations: "disabled" });
  await saveFiveOfFuelOffline(page);
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(300);
  expect(before.equals(await page.screenshot({ animations: "disabled" }))).toBe(true);
  expect(got.entries).toEqual([]);

  await page.context().setOffline(false);
  await expect.poll(() => got.entries.length).toBe(1);
  await settle(page);
  expect(got.entries).toEqual([expect.objectContaining({ amountMinor: "5", category: "fuel" })]);
});

test("the sheet opened again: it is empty, says one is waiting, and the 5 is sent", async ({
  page,
}) => {
  const got = await openHome(page);
  await saveFiveOfFuelOffline(page);
  await openExpense(page);

  await page.context().setOffline(false);
  await expect.poll(() => got.entries.length).toBe(1);
  await settle(page);
  expect(got.entries).toEqual([expect.objectContaining({ amountMinor: "5", category: "fuel" })]);
  await expect(expense(page).getByText("Your last entry was saved.")).toBeVisible();
  await expect(expense(page).getByText("Amount and category are required")).toHaveCount(0);
});

test("opened again and 9 of repairs typed: the 5 is sent, and the 9 is still there to save", async ({
  page,
}) => {
  const got = await openHome(page);
  await saveFiveOfFuelOffline(page);
  await openExpense(page);
  await enterExpense(page, "9", "Repairs");

  await page.context().setOffline(false);
  await expect.poll(() => got.entries.length).toBe(1);
  await settle(page);
  expect(got.entries).toEqual([expect.objectContaining({ amountMinor: "5", category: "fuel" })]);
  await record(page).click();
  await expect(expense(page)).toBeHidden();
  expect(got.entries[1]).toMatchObject({ amountMinor: "9", category: "repairs" });
});

test("two saved with no connection: both are sent, in order, each with its own details and key", async ({
  page,
}) => {
  const got = await openHome(page);
  await saveFiveOfFuelOffline(page);
  await openExpense(page);
  await enterExpense(page, "9", "Repairs");
  await expect(record(page)).toBeEnabled();
  await expect(expense(page).getByText(WAITING)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("one-waiting.png") });
  await record(page).click();
  await expect(expense(page).getByText(BOTH_WAITING)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("two-waiting.png") });
  await expectNoHorizontalScrollAt360And320(page);
  await closeSheet(page);

  await page.context().setOffline(false);
  await expect.poll(() => got.entries.length).toBe(2);
  await settle(page);
  expect(got.entries).toEqual([
    expect.objectContaining({ amountMinor: "5", category: "fuel" }),
    expect.objectContaining({ amountMinor: "9", category: "repairs" }),
  ]);
  const keys = got.entries.map(({ requestKey }) => requestKey);
  expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
  expect(new Set(keys).size).toBe(2);
  // The second waits for the first to be answered.
  expect(got.most).toBe(1);
});

test("two advances to a driver, from a sheet of another kind: both are sent, in order", async ({
  page,
}) => {
  await mockPeople(page);
  const got = await received(page, "/api/advance");
  await page.goto("/people/drivers/d1");
  const sheet = page.getByRole("dialog", { name: /advance/i });
  const save = sheet.getByRole("button", { name: "Record advance" });
  const open = async () => {
    await page.getByRole("button", { name: "Driver money" }).click();
    await page.getByRole("button", { name: "Record an advance" }).click();
    await expect(sheet).toBeVisible();
  };
  await open();
  await enterAmount(page, "5");
  await page.context().setOffline(true);
  await save.click();
  await closeSheet(page);
  await open();
  await enterAmount(page, "9");
  await expect(save).toBeEnabled();
  await save.click();
  await expect(sheet.getByText(BOTH_WAITING)).toBeVisible();
  await expectNoHorizontalScrollAt360And320(page);

  await page.context().setOffline(false);
  await expect.poll(() => got.entries.length).toBe(2);
  await settle(page);
  expect(got.entries).toEqual([
    expect.objectContaining({ driverId: "d1", amountMinor: "5" }),
    expect.objectContaining({ driverId: "d1", amountMinor: "9" }),
  ]);
  await expect(sheet).toBeHidden();
});

test("one advance settled, then another opened: the first is what is sent, against its own advance", async ({
  page,
}) => {
  await mockPeople(page);
  const sent: { path: string; body: unknown }[] = [];
  await page.route("**/api/advance/*/settle", (route) => {
    const { pathname } = new URL(route.request().url());
    sent.push({ path: pathname, body: route.request().postDataJSON() });
    return route.fulfill({ status: 201, json: { id: "s1" } });
  });
  await page.goto("/people/drivers/d1");
  const sheet = page.getByRole("dialog", { name: "Settle advance" });
  const settleAdvance = page.getByRole("button", { name: /^Settle advance from/ });
  await settleAdvance.nth(0).click();
  await enterAmount(page, "5");
  await page.context().setOffline(true);
  await sheet.getByRole("button", { name: "Save settlement" }).click();
  await closeSheet(page);
  await settleAdvance.nth(1).click();
  await enterAmount(page, "9");

  await page.context().setOffline(false);
  await expect.poll(() => sent.length).toBe(1);
  await settle(page);
  expect(sent).toEqual([
    { path: "/api/advance/a0/settle", body: expect.objectContaining({ amountMinor: "5" }) },
  ]);
  await expect(sheet.getByRole("button", { name: "Rs 0.09" })).toBeVisible();
});

/** Records what reached the server on `path`. The first is taken and its answer lost on the way back. */
async function firstAnswerLost(page: Page, path: string) {
  const entries: Entry[] = [];
  await page.route(`**${path}`, (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    entries.push(route.request().postDataJSON() as Entry);
    if (entries.length === 1) return route.abort();
    return route.fulfill({ status: 201, json: { id: "e1" } });
  });
  return entries;
}

/** GAP-279 (F-2.2): a save whose answer is lost and is tried again is one entry. */
async function saveTwiceAndExpectNoDoubt(
  page: Page,
  {
    sheet,
    save,
    entries,
    openIt,
  }: { sheet: string; save: string; entries: Entry[]; openIt: () => Promise<void> },
) {
  const dialog = page.getByRole("dialog", { name: sheet });
  const button = dialog.getByRole("button", { name: save });
  await openIt();
  await enterAmount(page, "5");
  await button.click();
  await expect(dialog.getByText(/may have been saved/)).toBeVisible();
  await expectNoHorizontalScrollAt360And320(page);
  expect(entries).toHaveLength(1);

  await button.click();
  await expect(dialog).toBeHidden();
  expect(entries).toHaveLength(2);
  expect(entries[0]?.requestKey).toMatch(/^[0-9a-f-]{36}$/);
  expect(entries[1]).toEqual(entries[0]);
  await expect(page.getByText(/may have been saved/)).toHaveCount(0);

  await openIt();
  await expect(dialog.getByRole("button", { name: /^Enter amount/ })).toBeVisible();
  await expect(dialog.getByText(/earlier entry|last entry|may have been saved/)).toHaveCount(0);
  // The next one is another entry.
  await enterAmount(page, "9");
  await button.click();
  await expect.poll(() => entries.length).toBe(3);
  expect(entries[2]?.requestKey).not.toBe(entries[0]?.requestKey);
}

test("an advance whose answer is lost, tried again: the same key twice, and no doubt left", async ({
  page,
}) => {
  await mockPeople(page);
  const entries = await firstAnswerLost(page, "/api/advance");
  await page.goto("/people/drivers/d1");
  await saveTwiceAndExpectNoDoubt(page, {
    sheet: "Record an advance",
    save: "Record advance",
    entries,
    openIt: async () => {
      await page.getByRole("button", { name: "Driver money" }).click();
      await page.getByRole("button", { name: "Record an advance" }).click();
    },
  });
});

test("a partner payout whose answer is lost, tried again: the same key twice, and no doubt left", async ({
  page,
}) => {
  await mockPeople(page);
  await mockJson(page, "**/api/partner/u1", 200, {
    userId: "u1",
    displayName: "Nimal",
    period: { id: "p1", periodStart: "2026-12-01", periodEnd: "2026-12-31" },
    putIn: { contributionsMinor: "0", outOfPocketMinor: "0" },
    takenOut: { payoutsMinor: "0", settlementsMinor: "0" },
    earned: { profitShareMinor: "0", managementFeeMinor: "0" },
    holdingMinor: "0",
    balanceMinor: "0",
  });
  for (const list of ["capital-contribution", "partner-payout", "banking-event"]) {
    await mockJson(page, `**/api/${list}?userId=u1`, 200, []);
  }
  const entries = await firstAnswerLost(page, "/api/partner-payout");
  await page.goto("/partners/u1");
  await saveTwiceAndExpectNoDoubt(page, {
    sheet: "Partner payout",
    save: "Save payout",
    entries,
    openIt: async () => {
      await page.getByRole("button", { name: "Partner money" }).click();
      await page.getByRole("button", { name: "Partner payout" }).click();
    },
  });
});
