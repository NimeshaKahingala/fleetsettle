import { expect, test, type Page } from "@playwright/test";
import { goOffline, goOnline } from "./support/connection.js";
import { earlierDay, lease, openHomeWith } from "./support/homeWorkload.js";
import { expectNoHorizontalScrollAt360And320, mockJson } from "./support/mocks.js";
import { mockPeople } from "./support/people.js";
import { mockVehicles } from "./support/vehicles.js";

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
  await goOffline(page);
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

  await goOnline(page);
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

  await goOnline(page);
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

  await goOnline(page);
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

  await goOnline(page);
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
  await goOffline(page);
  await save.click();
  await closeSheet(page);
  await open();
  await enterAmount(page, "9");
  await expect(save).toBeEnabled();
  await save.click();
  await expect(sheet.getByText(BOTH_WAITING)).toBeVisible();
  await expectNoHorizontalScrollAt360And320(page);

  await goOnline(page);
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
  await goOffline(page);
  await sheet.getByRole("button", { name: "Save settlement" }).click();
  await closeSheet(page);
  await settleAdvance.nth(1).click();
  await enterAmount(page, "9");

  await goOnline(page);
  await expect.poll(() => sent.length).toBe(1);
  await settle(page);
  expect(sent).toEqual([
    { path: "/api/advance/a0/settle", body: expect.objectContaining({ amountMinor: "5" }) },
  ]);
  await expect(sheet.getByRole("button", { name: "Rs 0.09" })).toBeVisible();
});

/**
 * M-28 and M-61: the entries made in the field are saved with no connection,
 * and are no less so once the person has been away and back, when every read
 * behind them has been asked for and could not be made.
 */
interface FieldEntry {
  name: string;
  open: (page: Page) => Promise<void>;
  /** To where Save can be tapped. It is gone through once with a connection, as a day's work has. */
  fill: (page: Page) => Promise<void>;
  save: (page: Page) => Promise<void>;
  path: string;
  sends: Record<string, unknown>;
}

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: true });
const inSheet = (page: Page, name: string | RegExp) =>
  page.getByRole("dialog").last().getByRole("button", { name, exact: true });

const openWork = async (page: Page) => {
  await mockVehicles(page);
  await mockPeople(page);
  await openHomeWith(page, {
    today: [lease(1, "Nimal Silva")],
    earlier: [earlierDay(2, 2, "Kamal Fernando"), earlierDay(2, 1, "Kamal Fernando")],
  });
  await expect(button(page, "Paid in full")).toBeVisible();
};
const DUE = "44444444-4444-4444-8444-444444444444";
const openDriver = async (page: Page) => {
  await mockPeople(page);
  const due = {
    id: DUE,
    kind: "daily_lease",
    dueOn: "2026-12-01",
    amountMinor: "750000",
    effectiveDueOn: "2026-12-01",
    settledMinor: "0",
    waivedMinor: "0",
    writtenOffMinor: "0",
    status: "pending",
  };
  await mockJson(page, "**/api/driver/d1/view?*", 200, {
    owedToUsMinor: "750000",
    owedByUsMinor: "0",
    days: [],
    trips: [],
    advances: [],
    offsets: [],
    deposit: { id: "dep1", status: "held", heldMinor: "500000", movements: [] },
    owedToUsObligations: [due],
  });
  await page.goto("/people/drivers/d1");
  await expect(button(page, "Driver money")).toBeVisible();
};
const driverMoney = (action: string) => async (page: Page) => {
  await button(page, "Driver money").click();
  await button(page, action).click();
};
const add = (what: RegExp) => async (page: Page) => {
  await button(page, "Add").click();
  await page.getByRole("button", { name: what }).click();
};
const five = (page: Page) => enterAmount(page, "5");
const tap = (name: string | RegExp) => (page: Page) => inSheet(page, name).click();
const nothing = () => Promise.resolve();

const payment = (what: RegExp, save: string, direction: string): FieldEntry => ({
  name: `Payment ${direction}`,
  open: openWork,
  fill: async (page) => {
    await add(what)(page);
    await page
      .getByRole("button", { name: /Driver 1/ })
      .last()
      .click();
    await five(page);
  },
  save: tap(save),
  path: "/api/payment",
  sends: { direction, partyId: "d1", amountMinor: "5" },
});

const FIELD_ENTRIES: FieldEntry[] = [
  {
    name: "Fuel",
    open: openWork,
    fill: async (page) => {
      await add(/^Fuel/)(page);
      // Filled in by itself (GAP-347), once the list is there: chosen here at both openings.
      await inSheet(page, /^(Choose vehicle|Vehicle: .*)$/).click();
      await page
        .getByRole("dialog", { name: "Vehicle", exact: true })
        .getByRole("button", { name: "WP CAB-1001", exact: true })
        .click();
      await expect(inSheet(page, "Vehicle: WP CAB-1001")).toBeVisible();
      await five(page);
    },
    save: tap(/^(Save|Log|Record)/),
    path: "/api/expense",
    sends: { category: "fuel", amountMinor: "5" },
  },
  {
    name: "Expense",
    open: openWork,
    fill: async (page) => {
      await openExpense(page);
      await enterExpense(page, "5", "Repairs");
    },
    save: tap("Record expense"),
    path: "/api/expense",
    sends: { category: "repairs", amountMinor: "5" },
  },
  payment(/^Payment received/, "Record payment", "received"),
  payment(/^Payment made/, "Record payment made", "paid"),
  {
    name: "Home: Paid in full",
    open: openWork,
    fill: nothing,
    save: (page) => button(page, "Paid in full").click(),
    path: "/api/day-record/confirm",
    sends: { action: "paid_in_full" },
  },
  {
    name: "Home: Confirm all",
    open: openWork,
    fill: nothing,
    save: (page) => button(page, /^Confirm all 2/).click(),
    path: "/api/day-record/dl2/confirm-week",
    sends: { dates: [expect.any(String), expect.any(String)] },
  },
  {
    name: "Home: Something else",
    open: openWork,
    fill: async (page) => {
      await button(page, "Something else").click();
      for (const field of [/^Enter earned/, /^Enter received/]) {
        await inSheet(page, field).click();
        await inSheet(page, "5").click();
        await inSheet(page, "Save").click();
      }
    },
    save: tap("Save"),
    path: "/api/day-record/confirm",
    sends: { action: "something_else", earnedMinor: "5", receivedMinor: "5" },
  },
  {
    name: "Advance",
    open: openDriver,
    fill: async (page) => {
      await driverMoney("Record an advance")(page);
      await five(page);
    },
    save: tap("Record advance"),
    path: "/api/advance",
    sends: { driverId: "d1", amountMinor: "5" },
  },
  {
    name: "Pay the driver",
    open: openDriver,
    fill: async (page) => {
      await driverMoney("Pay the driver")(page);
      await five(page);
    },
    save: tap("Pay driver"),
    path: "/api/payment",
    sends: { partyId: "d1", amountMinor: "5" },
  },
  {
    name: "Deposit",
    open: openDriver,
    fill: async (page) => {
      await driverMoney("Record a deposit")(page);
      await five(page);
    },
    save: tap("Record deposit"),
    path: "/api/deposit",
    sends: { amountMinor: "5" },
  },
  {
    name: "Deposit movement, against arrears",
    open: openDriver,
    fill: async (page) => {
      await driverMoney("Record deposit movement")(page);
      const sheet = page.getByRole("dialog");
      await sheet.getByLabel("Movement").selectOption("applied");
      await sheet.getByLabel("Arrears").selectOption(DUE);
      await five(page);
    },
    save: tap("Record movement"),
    path: "/api/deposit/dep1/movement",
    sends: { movementType: "applied", amountMinor: "5", obligationId: DUE },
  },
  {
    name: "Loan payment",
    open: async (page) => {
      await mockVehicles(page);
      await page.goto("/vehicles/v1");
      await expect(button(page, "Record a payment")).toBeVisible();
    },
    fill: async (page) => {
      await button(page, "Record a payment").click();
      await enterAmount(page, "5");
    },
    save: tap("Record the payment"),
    path: "/api/vehicle-loan/11111111-1111-4111-8111-111111111111/payment",
    sends: { amountMinor: "5" },
  },
  {
    name: "Banking",
    open: async (page) => {
      await mockPeople(page);
      await mockJson(page, "**/api/banking-event", 200, []);
      await mockJson(page, "**/api/reports/cash-position", 200, {
        depositsHeldMinor: "0",
        partners: [],
        banked: [],
        driverAdvances: [],
      });
      await page.goto("/cash");
      await expect(button(page, "Record banking")).toBeVisible();
    },
    fill: async (page) => {
      await button(page, "Record banking").click();
      for (const field of [/^Enter recorded/, /^Enter counted/]) {
        await inSheet(page, field).click();
        await inSheet(page, "5").click();
        await inSheet(page, "Save").click();
      }
      await page.getByLabel("Destination").fill("Bank");
    },
    save: tap(/^(Save|Record)/),
    path: "/api/banking-event",
    sends: { amountRecordedMinor: "5", amountCountedMinor: "5" },
  },
  {
    name: "Start daily lease",
    open: async (page) => {
      await mockVehicles(page);
      await mockJson(page, "**/api/driver", 200, [{ id: "d1", name: "Sunil", mobile: null }]);
      await page.goto("/vehicles/v1/daily-lease/new");
      await expect(button(page, "Choose driver")).toBeVisible();
    },
    fill: async (page) => {
      await button(page, "Choose driver").click();
      await page.getByRole("button", { name: /Sunil/ }).last().click();
      await button(page, "Enter daily lease amount").click();
      await inSheet(page, "5").click();
      await inSheet(page, "Save").click();
    },
    save: (page) => button(page, "Start daily lease").click(),
    path: "/api/daily-lease",
    sends: { driverId: "d1" },
  },
];

for (const entry of FIELD_ENTRIES) {
  for (const returned of [false, true]) {
    test(`${entry.name}: saved ${returned ? "with no connection, after a return to the tab" : "with no connection"}`, async ({
      page,
    }) => {
      const sent: { path: string; body: unknown }[] = [];
      await entry.open(page);
      await page.route("**/api/**", (route) => {
        const request = route.request();
        if (request.method() === "GET") return route.fallback();
        sent.push({ path: new URL(request.url()).pathname, body: request.postDataJSON() });
        return route.fulfill({ status: 201, json: { id: "saved" } });
      });
      if (!entry.path.endsWith("/daily-lease")) {
        await entry.fill(page);
        while ((await page.getByRole("dialog").count()) > 0) {
          await page.keyboard.press("Escape");
          await page.waitForTimeout(400);
        }
      }
      await goOffline(page);
      if (returned) {
        await page.evaluate(() =>
          document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
        );
        await expect(page.getByText(/^No connection\. What is shown was read on/)).toBeVisible();
      }
      await entry.fill(page);
      await entry.save(page);
      await settle(page);
      expect(sent).toEqual([]);
      await goOnline(page);
      await expect.poll(() => sent.length).toBe(1);
      expect(sent[0]).toMatchObject({ path: entry.path, body: entry.sends });
    });
  }
}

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
