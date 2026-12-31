import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoHorizontalScrollAt360And320, mockJson } from "./support/mocks.js";
import { mockVehicles } from "./support/vehicles.js";

/**
 * GAP-323: the next daily lease is already agreed, so each sheet asks which of
 * the two it is for, on the smallest phone. It is 1 Jan 2027 in Colombo.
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
  await mockJson(page, /\/api\/daily-lease\/dl2\/(change-driver|rate)$/, 201, {});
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

const SHEETS = [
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
];

for (const { action, title, fill, path, body } of SHEETS) {
  test(`${title}: with two daily leases the person says which, and it goes to that one`, async ({
    page,
  }) => {
    const { sheet, sent } = await openSheet(page, [NEXT, RUNNING], action, title);
    const save = sheet.getByRole("button", { name: title, exact: true });
    await fill(page);
    await expect(save).toBeDisabled();
    await expect(sheet).toContainText("Choose which one.");
    await page.screenshot({ path: test.info().outputPath("asked.png") });

    const picker = sheet.getByRole("button", { name: "Choose daily lease" });
    await expectTapSize(picker);
    await picker.click();
    const list = page.getByRole("dialog", { name: "Daily lease", exact: true });
    const next = list.getByRole("button", { name: /Starts 6 Jan 2027, no last day agreed/ });
    await expectTapSize(next);
    await expectTapSize(list.getByRole("button", { name: /Running since 1 Jun 2026, last day/ }));
    await page.screenshot({ path: test.info().outputPath("list.png") });
    await next.click();
    await expect(list).toBeHidden();
    await expect(sheet.getByText("Starts 6 Jan 2027, no last day agreed")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("chosen.png") });

    expect(sent).toEqual([]);
    await expectTapSize(save);
    await save.click();
    await expect.poll(() => sent).toEqual([{ path, body }]);
    await expectNoHorizontalScrollAt360And320(page);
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
    await page.screenshot({ path: test.info().outputPath("one.png") });
    await sheet.getByRole("button", { name: title, exact: true }).click();
    await expect.poll(() => sent).toEqual([{ path, body }]);
  });
}
