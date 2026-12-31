import { expect, test, type Locator, type Page } from "@playwright/test";
import { goOffline, goOnline } from "./support/connection.js";
import { expectNoHorizontalScrollAt360And320, mockJson } from "./support/mocks.js";
import { mockVehicles } from "./support/vehicles.js";

/**
 * GAP-323: with more than one daily lease not yet ended, each sheet says which
 * it is for, on the smallest phone: the one running, or, with none running, the
 * one the person chooses. It is 1 Jan 2027 in Colombo.
 */
test.use({ viewport: { width: 360, height: 640 } });

const LONG = "Warnakulasuriya Mudiyanselage Nimal Fernando";
const row = (id: string, from: string, to: string | null, driverId: string, name: string) => ({
  id,
  effectiveFrom: from,
  effectiveTo: to,
  dailyLeaseAmountMinor: "500000",
  amounts: [{ dailyLeaseAmountMinor: "500000", effectiveFrom: from, effectiveTo: null }],
  driverId,
  driverName: name,
});
const RUNNING = row("dl1", "2026-06-01", "2027-01-05", "d1", "Sunil Perera");
const NEXT = row("dl2", "2027-01-06", null, "d2", LONG);
const NEXT_ENDS = { ...NEXT, effectiveTo: "2027-01-20" };
const LATER = row("dl4", "2027-01-21", null, "d4", "Ruwan Alwis");

async function openSheet(page: Page, dailyLeases: object[], action: string, title: string) {
  const sent: { path: string; body: unknown }[] = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") {
      sent.push({ path: new URL(request.url()).pathname, body: request.postDataJSON() });
    }
  });
  await page.clock.install({ time: new Date("2026-12-31T20:00:00Z") });
  await mockVehicles(page);
  await mockJson(page, "**/api/vehicle/v1/daily-lease", 200, dailyLeases);
  await mockJson(page, "**/api/driver", 200, [
    { id: "d1", name: "Sunil Perera", mobile: null },
    { id: "d2", name: LONG, mobile: null },
    { id: "d3", name: "Kamal Dias", mobile: null },
  ]);
  await mockJson(page, /\/api\/daily-lease\/dl\d\/(change-driver|rate|end)$/, 201, {});
  await mockJson(page, "**/api/daily-lease/*/exception", 200, []);
  await page.goto("/vehicles/v1");
  await expect(page.getByText(/^History · /)).toBeVisible();
  await page.getByRole("button", { name: "Vehicle actions" }).click();
  await page.getByRole("button", { name: action }).click();
  const sheet = page.getByRole("dialog", { name: title });
  await expect(sheet).toBeVisible();
  return { sheet, sent };
}

async function expectTapSize(target: Locator) {
  await expect
    .poll(async () => {
      const box = await target.boundingBox();
      return box !== null && Math.min(box.width, box.height) >= 44;
    })
    .toBe(true);
}

interface SheetCase {
  action: string;
  title: string;
  fill: (page: Page) => Promise<void>;
  path: string;
  body: object;
  setDate?: (sheet: Locator) => Promise<void>;
}
const SHEETS: SheetCase[] = [
  {
    action: "Change daily lease driver",
    title: "Change driver",
    fill: async (page: Page) => {
      await page.getByRole("button", { name: "Choose driver" }).click();
      await page.getByRole("button", { name: "Kamal Dias" }).click();
    },
    path: "/api/daily-lease/dl2/change-driver",
    body: { driverId: "d3", effectiveFrom: "2027-01-07" },
  },
  {
    action: "Change the daily lease amount",
    title: "Change the daily lease amount",
    fill: async (page: Page) => {
      await page.getByRole("button", { name: "Enter new daily lease amount" }).click();
      await page.getByRole("button", { name: "6", exact: true }).click();
      await page.getByRole("button", { name: "Save", exact: true }).click();
    },
    path: "/api/daily-lease/dl2/rate",
    body: { dailyLeaseAmountMinor: "6", effectiveFrom: "2027-01-07" },
  },
  {
    action: "Skip daily lease day",
    title: "Skip daily lease day",
    fill: () => Promise.resolve(),
    path: "/api/daily-lease/dl2/exception",
    body: { exceptionDate: "2027-01-06" },
  },
  {
    action: "End daily lease",
    title: "End daily lease",
    fill: () => Promise.resolve(),
    path: "/api/daily-lease/dl2/end",
    body: { effectiveTo: "2027-01-06" },
    /** Nothing is filled in on one that has not begun. */
    setDate: async (sheet: Locator) => {
      const save = sheet.getByRole("button", { name: "End daily lease", exact: true });
      await expect(sheet.getByText("Choose a day")).toBeVisible();
      await expect(save).toBeDisabled();
      await sheet.getByLabel(/^Last day/).fill("2027-01-06");
    },
  },
];

for (const { action, title, fill, path, body, setDate } of SHEETS) {
  test(`${title}: with two ahead and none running the person says which, and it goes to that one`, async ({
    page,
  }) => {
    const { sheet, sent } = await openSheet(page, [LATER, NEXT_ENDS], action, title);
    const save = sheet.getByRole("button", { name: title, exact: true });
    await fill(page);
    await expect(save).toBeDisabled();
    await expect(sheet).toContainText("Choose which one.");
    await page.screenshot({ path: test.info().outputPath("asked.png") });

    const picker = sheet.getByRole("button", { name: "Choose daily lease" });
    await expectTapSize(picker);
    await picker.click();
    const list = page.getByRole("dialog", { name: "Daily lease", exact: true });
    const next = list.getByRole("button", { name: /Starts 6 Jan 2027, last day 20 Jan 2027/ });
    await expectTapSize(next);
    await expectTapSize(list.getByRole("button", { name: /Starts 21 Jan 2027, no last day/ }));
    await page.screenshot({ path: test.info().outputPath("list.png") });
    await next.click();
    await expect(list).toBeHidden();
    await expect(sheet.getByText("Starts 6 Jan 2027, last day 20 Jan 2027")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("chosen.png") });

    expect(sent).toEqual([]);
    await setDate?.(sheet);
    await expectTapSize(save);
    await save.click();
    await expect.poll(() => sent).toEqual([{ path, body }]);
    await expectNoHorizontalScrollAt360And320(page);
  });

  test(`${title}: with one running it is that one, and Change picks the next`, async ({ page }) => {
    const { sheet, sent } = await openSheet(page, [NEXT, RUNNING], action, title);
    await expect(sheet.getByText("Running since 1 Jun 2026, last day 5 Jan 2027")).toBeVisible();
    const change = sheet.getByRole("button", { name: /^Change\. Daily lease: Sunil Perera/ });
    await expectTapSize(change);
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 640 });
      expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await fill(page);
    await change.click();
    const list = page.getByRole("dialog", { name: "Daily lease", exact: true });
    await list.getByRole("button", { name: /Starts 6 Jan 2027/ }).click();
    await expect(list).toBeHidden();
    await expect(sheet.getByText("Starts 6 Jan 2027, no last day agreed")).toBeVisible();
    // Focus is back on the button, which now names the one chosen.
    await expect(sheet.getByRole("button", { name: /^Change\. Daily lease: War/ })).toBeFocused();
    await page.screenshot({ path: test.info().outputPath("changed.png") });
    expect(sent).toEqual([]);
    await setDate?.(sheet);
    await sheet.getByRole("button", { name: title, exact: true }).click();
    await expect.poll(() => sent).toEqual([{ path, body }]);
  });

  test(`${title}: a failed read and then no connection does not stop an entry being held and sent`, async ({
    page,
  }) => {
    const { sheet, sent } = await openSheet(page, [NEXT, RUNNING], action, title);
    if (title === "Change driver") {
      // The drivers have to have been read once.
      await sheet.getByRole("button", { name: "Choose driver" }).click();
      await expect(page.getByRole("button", { name: "Kamal Dias" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog", { name: "Driver", exact: true })).toBeHidden();
    }
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Coming back to the app on a bad signal: the list is read again, and fails.
    let failed = 0;
    await page.route("**/api/vehicle/v1/daily-lease", async (route) => {
      failed += 1;
      await route.abort();
    });
    await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(() => failed).toBeGreaterThan(0);
    for (const tries of [2, 3, 4]) {
      await page.clock.fastForward(10_000);
      await expect.poll(() => failed).toBeGreaterThanOrEqual(tries);
    }
    // The list stays, and the screen says that it is old (M-28).
    await expect(page.getByText(/^Couldn't refresh\. What is shown was read on/)).toBeVisible();

    await goOffline(page);
    await page.getByRole("button", { name: "Vehicle actions" }).click();
    await page.getByRole("button", { name: action }).click();
    await expect(sheet.getByText("Running since 1 Jun 2026, last day 5 Jan 2027")).toBeVisible();
    await expect(sheet.getByText(/^May be out of date: read on/)).toBeVisible();
    await fill(page);
    await sheet.getByRole("button", { name: title, exact: true }).click();
    await expect(sheet.getByText(/^Your last entry is waiting for a connection/)).toBeVisible();
    expect(sent).toEqual([]);
    await goOnline(page);
    await expect.poll(() => sent.map((one) => one.path)).toEqual([path.replace("dl2", "dl1")]);
    expect(JSON.stringify(sent[0]?.body)).toContain("2027-01-01");
  });

  test(`${title}: ended elsewhere while it is open, it says so on the return to the tab and saves nothing`, async ({
    page,
  }) => {
    const OPEN_ENDED = { ...RUNNING, effectiveTo: null };
    const { sheet, sent } = await openSheet(page, [OPEN_ENDED], action, title);
    await fill(page);
    const save = sheet.getByRole("button", { name: title, exact: true });
    await expect(save).toBeEnabled();
    const TAKEN_OVER = row("dl9", "2027-01-01", null, "d4", LONG);
    await mockJson(page, "**/api/vehicle/v1/daily-lease", 200, [
      TAKEN_OVER,
      { ...RUNNING, effectiveTo: "2026-12-31" },
    ]);
    await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await expect(sheet.getByText("Ran from 1 Jun 2026, last day 31 Dec 2026")).toBeVisible();
    await expect(
      sheet.getByText(
        "Changed since you opened this: was running since 1 Jun 2026, no last day agreed.",
      ),
    ).toBeVisible();
    await expect(
      sheet.getByText(`On 1 Jan 2027 the vehicle is on ${LONG}'s daily lease.`),
    ).toBeVisible();
    await expect(sheet.getByText("Sunil Perera", { exact: true })).toBeVisible();
    await expect(save).toBeDisabled();
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 640 });
      expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await page.screenshot({ path: test.info().outputPath("ended.png") });
    // Given a last day that is still to come, it can be saved, and says what it is.
    await mockJson(page, "**/api/vehicle/v1/daily-lease", 200, [
      { ...RUNNING, effectiveTo: "2027-01-04" },
    ]);
    await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await expect(sheet.getByText("Running since 1 Jun 2026, last day 4 Jan 2027")).toBeVisible();
    await save.click();
    await expect.poll(() => sent.map((one) => one.path)).toEqual([path.replace("dl2", "dl1")]);
  });

  test(`${title}: with one daily lease it is named and there is nothing to choose`, async ({
    page,
  }) => {
    const { sheet, sent } = await openSheet(page, [NEXT], action, title);
    await expect(sheet.getByText(LONG, { exact: true })).toBeVisible();
    await expect(sheet.getByText("Starts 6 Jan 2027, no last day agreed")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Choose daily lease" })).toHaveCount(0);
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 640 });
      expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await fill(page);
    await setDate?.(sheet);
    await page.screenshot({ path: test.info().outputPath("one.png") });
    await sheet.getByRole("button", { name: title, exact: true }).click();
    await expect.poll(() => sent).toEqual([{ path, body }]);
  });
}

test("Skip daily lease day: with one running and the next agreed, one tap skips today on the one running", async ({
  page,
}) => {
  const { sheet, sent } = await openSheet(
    page,
    [NEXT, RUNNING],
    "Skip daily lease day",
    "Skip daily lease day",
  );
  await page.screenshot({ path: test.info().outputPath("skip.png") });
  await sheet.getByRole("button", { name: "Skip daily lease day" }).click();
  await expect
    .poll(() => sent)
    .toEqual([{ path: "/api/daily-lease/dl1/exception", body: { exceptionDate: "2027-01-01" } }]);
});

test("End daily lease: with two ahead the later one can be chosen and ended", async ({ page }) => {
  const { sheet, sent } = await openSheet(
    page,
    [LATER, NEXT_ENDS],
    "End daily lease",
    "End daily lease",
  );
  await sheet.getByRole("button", { name: "Choose daily lease" }).click();
  await page.getByRole("button", { name: /^Ruwan Alwis/ }).click();
  await expect(
    sheet.getByRole("button", {
      name: "Daily lease: Ruwan Alwis, starts 21 Jan 2027, no last day agreed",
    }),
  ).toBeVisible();
  await sheet.getByLabel(/^Last day/).fill("2027-01-25");
  await sheet.getByRole("button", { name: "End daily lease" }).click();
  await expect
    .poll(() => sent)
    .toEqual([{ path: "/api/daily-lease/dl4/end", body: { effectiveTo: "2027-01-25" } }]);
});

test("End daily lease: on one that has not begun the date can be typed", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const { sheet, sent } = await openSheet(page, [NEXT], "End daily lease", "End daily lease");
  const save = sheet.getByRole("button", { name: "End daily lease" });
  await expect(save).toBeDisabled();
  await sheet.getByLabel(/^Last day/).focus();
  await page.keyboard.type("01062027", { delay: 60 });
  await expect(sheet.getByText("Wed 6 Jan")).toBeVisible();
  await expect(save).toBeEnabled();
  await save.click();
  await expect
    .poll(() => sent)
    .toEqual([{ path: "/api/daily-lease/dl2/end", body: { effectiveTo: "2027-01-06" } }]);
  expect(errors).toEqual([]);
});

test("Skip daily lease day: a date typed over the one offered is the date typed", async ({
  page,
}) => {
  const { sheet, sent } = await openSheet(
    page,
    [NEXT],
    "Skip daily lease day",
    "Skip daily lease day",
  );
  await sheet.getByLabel(/^Skipped date/).focus();
  await page.keyboard.type("01082027", { delay: 60 });
  await expect(sheet.getByText("Fri 8 Jan")).toBeVisible();
  await sheet.getByRole("button", { name: "Skip daily lease day" }).click();
  await expect
    .poll(() => sent)
    .toMatchObject([
      { path: "/api/daily-lease/dl2/exception", body: { exceptionDate: "2027-01-08" } },
    ]);
});
