import type {
  LeaseClosureSummaryResponse,
  LeaseObligationRow,
  LeaseResponse,
  TripResponse,
} from "@fleetsettle/shared/schemas";
import { expect, test, type Page } from "@playwright/test";
import {
  ME_OPERATE,
  SESSION_OPERATE,
  expectNoHorizontalScrollAt360And320,
  mockJson,
} from "./support/mocks.js";

/**
 * GAP-263/GAP-290: what is still owed, the preview of a payment, and a due that
 * cannot be collected twice while the dues are being read again.
 */
const due = (over: Partial<LeaseObligationRow>): LeaseObligationRow => ({
  id: "july",
  kind: "rent",
  dueOn: "2026-07-12",
  effectiveDueOn: "2026-07-12",
  amountMinor: "7000000",
  settledMinor: "0",
  waivedMinor: "0",
  writtenOffMinor: "0",
  status: "pending",
  ...over,
});
const july = due({ writtenOffMinor: "4000000", status: "part_paid" });
const august = due({ id: "august", dueOn: "2026-08-12", effectiveDueOn: "2026-08-12" });
const fare = due({
  id: "fare",
  kind: "trip_fare",
  dueOn: "2026-07-20",
  settledMinor: "4000000",
  status: "part_paid",
});

const lease: LeaseResponse = {
  id: "l1",
  vehicleId: "v1",
  customerId: "c1",
  status: "active",
  startDate: "2026-01-12",
  endDate: null,
  billingDay: 12,
  rentAmountMinor: "7000000",
  mileageDailyLimitKm: null,
  mileageExcessRateMinor: null,
  reminderDaysBefore: 3,
};

/** A tap on a preview that has just appeared is not taken for it (GAP-392). */
async function confirmOnceRead(page: Page) {
  const confirm = page.getByRole("button", { name: "Confirm" });
  await expect(confirm).toBeEnabled();
  await page.waitForTimeout(600);
  await confirm.click();
}

async function mockCustomer(page: Page) {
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
  await mockJson(page, "**/api/customer/c1/obligation", 200, [july, fare, august]);
}

for (const viewport of [
  { width: 360, height: 640 },
  { width: 1280, height: 800 },
]) {
  test(`the lease shows what is still owed and previews every due it reaches (${viewport.width.toString()}px)`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await mockCustomer(page);
    await mockJson(page, "**/api/lease/l1/obligation", 200, [july, august]);

    await page.goto("/leases/l1");
    const row = page.getByRole("button", { name: /12 Jul 2026/ });
    await expect(row).toContainText("Rs 30,000");
    await expect(row).toContainText("still owed of Rs 70,000");

    await page.getByRole("button", { name: "Collect payment" }).click();
    for (const key of "7000000") await page.getByRole("button", { name: key, exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("dialog").getByRole("listitem")).toHaveText([
      /Rent · 12 Jul\s*Rs 30,000\s*settled/,
      /Trip fare · 20 Jul\s*Rs 30,000\s*settled/,
      /Rent · 12 Aug\s*Rs 10,000\s*part paid/,
    ]);
    const confirm = page.getByRole("button", { name: "Confirm" });
    await expect(confirm).toBeEnabled();
    const box = await confirm.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    // An amount never breaks across lines, however long the due's name is.
    const amount = page
      .getByRole("listitem")
      .filter({ hasText: "Trip fare" })
      .getByText("Rs 30,000");
    expect((await amount.boundingBox())?.height).toBeLessThan(30);
    if (viewport.width === 360) await expectNoHorizontalScrollAt360And320(page);
  });
}

test("a due just collected cannot be collected again before the dues reload", async ({ page }) => {
  await mockCustomer(page);
  let sent = 0;
  let release: () => void = () => {};
  const reloaded = new Promise<void>((resolve) => (release = resolve));
  const own = [due({ amountMinor: "700" }), { ...august, amountMinor: "700" }];
  for (const path of ["**/api/lease/l1/obligation", "**/api/customer/c1/obligation"]) {
    await page.route(path, async (route) => {
      if (sent > 0) await reloaded;
      const paid = path.includes("customer")
        ? own.slice(1)
        : [{ ...due({ amountMinor: "700" }), settledMinor: "700", status: "paid" }, own[1]];
      await route.fulfill({ json: sent > 0 ? paid : own });
    });
  }
  await page.route("**/api/payment", async (route) => {
    sent += 1;
    await route.fulfill({ status: 201, json: { id: `p${sent.toString()}` } });
  });

  const openFromJuly = async () => {
    await page.getByRole("button", { name: /12 Jul 2026/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Collect payment" }).click();
  };
  const amount = page.getByRole("textbox", { name: "Amount received" });
  await page.goto("/leases/l1");
  await openFromJuly();
  await expect(amount).toHaveText("Rs 7");
  await page.getByRole("button", { name: "Save" }).click();
  await confirmOnceRead(page);
  await expect(page.getByRole("dialog")).toBeHidden();

  await openFromJuly();
  await expect(page.getByText("Your last entry was saved.")).toBeVisible();
  await expect(page.getByText("Checking what is owed…")).toBeVisible();
  await expect(amount).toHaveText("Rs 0");
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();

  release();
  await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();
  await expect(amount).toHaveText("Rs 0");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Confirm" })).toBeHidden();
  expect(sent).toBe(1);
  await expectNoHorizontalScrollAt360And320(page);
});

test("a part-paid trip fare and the closing summary show what is still owed", async ({ page }) => {
  await mockCustomer(page);
  await mockJson(page, "**/api/trip/t1/expense", 200, []);
  await mockJson(page, "**/api/trip/t1", 200, {
    id: "t1",
    vehicleId: "v1",
    driverId: null,
    customerId: "c1",
    status: "booked",
    startDate: "2026-07-20",
    endDate: "2026-07-21",
    destination: "Kandy",
    agreedAmountMinor: "7000000",
    driverFeeMinor: "0",
    closingDate: null,
    cancelReason: null,
    advanceDisposition: null,
    holdExpiresOn: null,
    receivable: fare,
  } satisfies TripResponse);
  await page.goto("/trips/t1");
  await expect(page.getByRole("button", { name: /Part paid/ })).toContainText(
    "still owed of Rs 70,000",
  );

  await mockJson(page, "**/api/lease/l1", 200, { ...lease, status: "closing" });
  await mockJson(page, "**/api/lease/l1/deposit", 200, null);
  await mockJson(page, "**/api/lease/l1/closure-summary", 200, {
    unpaidObligations: [july],
    totalUnpaidMinor: "3000000",
    openIncidents: [],
  } satisfies LeaseClosureSummaryResponse);
  await page.goto("/leases/l1/close");
  await expect(page.getByText("Total unpaid")).toBeVisible();
  await expect(page.getByText("Rs 30,000")).toHaveCount(2);
  await expectNoHorizontalScrollAt360And320(page);
});

/** The lease screen for a customer whose dues are read when the test says. */
async function mockSlowDues(page: Page, current: () => LeaseObligationRow[]) {
  await mockCustomer(page);
  const reads: (() => void)[] = [];
  const sent: { amountMinor: string }[] = [];
  await page.route("**/api/lease/l1/obligation", (route) => route.fulfill({ json: current() }));
  await page.route("**/api/customer/c1/obligation", async (route) => {
    const json = current();
    await new Promise<void>((resolve) => reads.push(resolve));
    // A read the page no longer waits for may be gone by now.
    await route.fulfill({ json }).catch(() => undefined);
  });
  await page.route("**/api/payment", async (route) => {
    sent.push(route.request().postDataJSON() as { amountMinor: string });
    await route.fulfill({ status: 201, json: { id: "p1" } });
  });
  return { reads, sent };
}

const collectFrom = async (page: Page, date: RegExp) => {
  await page.getByRole("button", { name: date }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Collect payment" }).click();
  await expect(page.getByRole("textbox", { name: "Amount received" })).toBeVisible();
};

test("a due closed before the dues were read does not fill in the next one opened", async ({
  page,
}) => {
  const own = [due({}), { ...august, amountMinor: "3000000" }];
  const { reads, sent } = await mockSlowDues(page, () => own);
  await page.goto("/leases/l1");
  await collectFrom(page, /12 Jul 2026/);
  await expect(page.getByText("Checking what is owed…")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  for (const answer of reads.splice(0)) answer();

  await collectFrom(page, /12 Aug 2026/);
  const amount = page.getByRole("textbox", { name: "Amount received" });
  await expect.poll(() => reads.length).toBe(1);
  await expect(amount).toHaveText("Rs 0");
  for (const answer of reads.splice(0)) answer();
  await expect(amount).toHaveText("Rs 30,000");
  await page.getByRole("button", { name: "Save" }).click();
  await confirmOnceRead(page);
  await expect.poll(() => sent.map((body) => body.amountMinor)).toEqual(["3000000"]);
});

test("dues first asked for before a write-off never fill in the amount after it", async ({
  page,
}) => {
  let writtenOff = false;
  const { reads, sent } = await mockSlowDues(page, () => [writtenOff ? july : due({}), august]);
  await page.route("**/api/write-off", async (route) => {
    writtenOff = true;
    await route.fulfill({ status: 201, json: { id: "w1" } });
  });
  await page.goto("/leases/l1");
  await expect.poll(() => reads.length).toBe(1);
  await page.getByRole("button", { name: /12 Jul 2026/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Write off" }).click();
  await page.getByLabel("Reason").fill("Agreed");
  await page.getByRole("dialog").getByRole("button", { name: "Write off" }).click();
  await expect(page.getByRole("button", { name: /12 Jul 2026/ })).toContainText("Rs 30,000");
  await expect(page.getByRole("dialog")).toBeHidden();

  await collectFrom(page, /12 Jul 2026/);
  const amount = page.getByRole("textbox", { name: "Amount received" });
  reads.shift()?.();
  await expect(page.getByText("Checking what is owed…")).toBeVisible();
  await expect(amount).toHaveText("Rs 0");
  for (const answer of reads.splice(0)) answer();
  await expect(amount).toHaveText("Rs 30,000");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog").getByRole("listitem")).toHaveText([
    /Rent · 12 Jul\s*Rs 30,000\s*settled/,
  ]);
  await confirmOnceRead(page);
  await expect.poll(() => sent.map((body) => body.amountMinor)).toEqual(["3000000"]);
});

for (const width of [360, 320]) {
  test(`the longest due name and a large amount stay inside their row (${width.toString()}px)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 640 });
    await mockCustomer(page);
    const large = { kind: "customer_contribution", amountMinor: "999999999999999" };
    await mockJson(page, "**/api/lease/l1/obligation", 200, [due(large)]);
    await mockJson(page, "**/api/customer/c1/obligation", 200, [
      due({ kind: "customer_contribution", amountMinor: "4000650" }),
      due({ id: "o2", dueOn: "2026-08-12", ...large }),
    ]);
    await page.goto("/leases/l1");
    await page.getByRole("button", { name: "Collect payment" }).click();
    // Every digit the pad takes: the largest amount there is.
    for (const key of "999999999999999") {
      await page.getByRole("button", { name: key, exact: true }).click();
    }
    await page.getByRole("button", { name: "Save" }).click();
    const rows = page.getByRole("dialog").getByRole("listitem");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("part paid");
    const past = await rows.evaluateAll((items) =>
      items.map((item) => {
        const row = item.getBoundingClientRect();
        const inner = [...item.querySelectorAll("span, svg")].map(
          (el) => el.getBoundingClientRect().right,
        );
        return Math.max(item.scrollWidth - item.clientWidth, ...inner.map((r) => r - row.right));
      }),
    );
    for (const pixels of past) expect(pixels).toBeLessThanOrEqual(0);
  });
}
