import { expect, test, type Locator, type Page } from "@playwright/test";
import { LATE_OF_EVERY_KIND, LATE_WAIVED_IN_FULL } from "./support/lateLines.js";
import { mockJson } from "./support/mocks.js";
import { REPORT_PATHS, mockReports } from "./support/reportMocks.js";

/**
 * M-48 / GAP-246. Which form a report takes depends on measured width, which
 * jsdom does not have; the sort rules themselves are in `reportSort.test.ts`.
 */

const PHONE = { width: 360, height: 640 };
const LAPTOP = { width: 1024, height: 768 };
const DESKTOP = { width: 1280, height: 800 };

async function open(page: Page, report: keyof typeof REPORT_PATHS, size = LAPTOP) {
  await page.setViewportSize(size);
  await mockReports(page);
  await page.goto(REPORT_PATHS[report]);
  await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error("expected the element to be laid out");
  return found;
}

const firstCells = (page: Page) =>
  page.locator("tbody tr td:first-child:not([colspan])").allInnerTexts();

for (const [name, path] of Object.entries(REPORT_PATHS)) {
  test(`${name}: nothing scrolls sideways at any width, page or table`, async ({ page }) => {
    await mockReports(page);
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
    await expect(page.getByText(/^Loading/)).toHaveCount(0);
    for (const width of [320, 360, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 768 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(width);
      if (width >= 1024) {
        // The table's own box may scroll on a phone; with this much room it should not need to.
        const spill = await page
          .locator("div:has(> table)")
          .evaluateAll((boxes) => boxes.map((el) => el.scrollWidth - el.clientWidth));
        expect(spill.every((px) => px <= 0)).toBe(true);
      }
    }
  });
}

test("on a phone the table view has no sort control and the chart and table still take turns", async ({
  page,
}) => {
  await open(page, "trips", PHONE);
  await expect(page.locator("table")).toHaveCount(0);
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await expect(page.locator("table")).toHaveCount(1);
  await expect(page.locator("th button")).toHaveCount(0);
  await expect(page.locator("th[aria-sort]")).toHaveCount(0);
});

/** Which reports keep the pair side by side at each window, from the arrangement each one asked for. */
const PAIRS = [
  { report: "cash-position", size: LAPTOP, beside: true },
  { report: "vehicle-month", size: LAPTOP, beside: false },
  { report: "vehicle-month", size: DESKTOP, beside: true },
  { report: "trips", size: DESKTOP, beside: false },
] as const;

for (const { report, size, beside } of PAIRS) {
  test(`${report} at ${size.width.toString()}px shows chart and table together, ${beside ? "side by side" : "one above the other"}`, async ({
    page,
  }) => {
    await open(page, report, size);
    const chart = await box(page.locator(".recharts-wrapper"));
    const table = await box(page.locator("table").first());
    if (beside) {
      expect(chart.x + chart.width).toBeLessThanOrEqual(table.x);
      expect(table.y).toBeLessThan(chart.y + chart.height);
    } else {
      expect(chart.y + chart.height).toBeLessThanOrEqual(table.y);
    }
    await expect(page.getByRole("group", { name: "View" })).toHaveCount(0);
  });
}

test("chart figures stay on one line, clear of the names, with a loss among them", async ({
  page,
}) => {
  for (const size of [LAPTOP, DESKTOP]) {
    await open(page, "vehicle-year", size);
    const labels = page.locator(".recharts-label-list text");
    await expect(labels).toHaveCount(3);
    await expect(labels.locator("tspan")).toHaveCount(3);
    const name = await box(page.getByText("CAA-9012").first());
    const loss = await box(labels.last());
    expect(loss.x).toBeGreaterThan(name.x + name.width);
  }
});

test("every figure in the wide month is on the phone too", async ({ page }) => {
  await open(page, "vehicle-month");
  await expect(page.locator("table")).toBeVisible();
  const figures = async () =>
    (await page.locator("main, body").first().innerText()).match(/Rs −?[\d,]+(\.\d\d)?/g) ?? [];
  // A column shows cents for all its rows or none (M-16); the amount is the same either way.
  const plain = (list: string[]) => new Set(list.map((text) => text.replace(/\.00$/, "")));
  const wide = plain(await figures());

  await page.setViewportSize(PHONE);
  const phone = await figures();
  await page.getByRole("button", { name: "Table", exact: true }).click();
  for (const vehicle of ["NB-1234", "CAB-5678", "CAA-9012"]) {
    await page.getByRole("button", { name: vehicle }).click();
  }
  const narrow = plain([...phone, ...(await figures())]);
  expect(wide.size).toBeGreaterThan(8);
  expect([...wide].filter((figure) => !narrow.has(figure))).toEqual([]);
});

test("sort controls are full-size, spaced, and work from the keyboard", async ({ page }) => {
  await open(page, "trips");
  const buttons = page.locator("th button");
  await expect(buttons).toHaveCount(6);
  const boxes = await Promise.all((await buttons.all()).map(box));
  boxes.forEach((target, index) => {
    expect(target.height).toBeGreaterThanOrEqual(44);
    expect(target.width).toBeGreaterThanOrEqual(44);
    const before = boxes[index - 1];
    if (before !== undefined) {
      expect(target.x - (before.x + before.width)).toBeGreaterThanOrEqual(8);
    }
  });

  await expect(page.getByRole("columnheader", { name: "Profit", exact: true })).toHaveAttribute(
    "aria-sort",
    "descending",
  );
  await page.getByRole("button", { name: "Profit / km" }).focus();
  await page.keyboard.press("Enter");
  expect(await firstCells(page)).toEqual(["NB-1234", "CAA-9012", "CAB-5678"]);
  await page.keyboard.press("Enter");
  // The trip with no distance recorded is still last, not the smallest.
  expect(await firstCells(page)).toEqual(["CAA-9012", "NB-1234", "CAB-5678"]);
  await expect(page.getByLabel("Not available: no distance recorded")).toBeVisible();
});

test("two fills on one day both survive every sort", async ({ page }) => {
  await open(page, "fuel-efficiency");
  for (const name of ["Amount", "Amount", "Litres", "Date"]) {
    await page.getByRole("button", { name, exact: true }).click();
    expect((await firstCells(page)).sort()).toEqual([
      "18 Nov 2026",
      "2 Nov 2026",
      "9 Nov 2026",
      "9 Nov 2026",
    ]);
  }
});

test("a sort survives the window narrowing and coming back, and paper ignores it", async ({
  page,
}) => {
  await open(page, "receivables");
  const asSent = ["Nimal Perera", "Lanka Tours", "Sunil Fernando", "Unnamed driver"];
  await expect(page.locator("tbody tr")).toHaveCount(4);
  await page.getByRole("button", { name: "Oldest due" }).click();
  const byDate = ["Lanka Tours", "Unnamed driver", "Sunil Fernando", "Nimal Perera"];
  expect(await firstCells(page)).toEqual(byDate);

  await page.setViewportSize(PHONE);
  await expect.poll(() => firstCells(page)).toEqual(asSent);
  await page.setViewportSize(LAPTOP);
  await expect.poll(() => firstCells(page)).toEqual(byDate);

  await page.evaluate(() => {
    window.addEventListener("beforeprint", () => {
      document.body.dataset["printed"] = [...document.querySelectorAll(".print-area tbody tr")]
        .map((row) => row.querySelector("td")?.textContent)
        .join("|");
    });
  });
  await page.pdf();
  expect(await page.evaluate(() => document.body.dataset["printed"])).toBe(asSent.join("|"));
  expect(await firstCells(page)).toEqual(byDate);
});

test("a sort outlasts its table being put away, on a report whose phone form shows the chart first", async ({
  page,
}) => {
  await open(page, "trips");
  await page.getByRole("button", { name: "Agreed" }).click();
  await page.getByRole("button", { name: "Agreed" }).click();
  const byAgreed = ["CAA-9012", "CAB-5678", "NB-1234"];
  expect(await firstCells(page)).toEqual(byAgreed);

  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.locator("table")).toHaveCount(0);
  await page.setViewportSize(LAPTOP);
  await expect.poll(() => firstCells(page)).toEqual(byAgreed);
  await expect(page.getByRole("columnheader", { name: "Agreed" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
});

test("the catalogue is a grid with nothing folded away on a laptop, and a folded list on a phone", async ({
  page,
}) => {
  await open(page, "catalogue");
  await expect(page.getByRole("button", { name: /Show all/ })).toHaveCount(0);
  const month = await box(page.getByRole("button", { name: "How was this month" }));
  const lost = await box(page.getByRole("button", { name: "Lost days" }));
  expect(lost.y).toBe(month.y);
  await expect(page.getByRole("button", { name: "Goodwill given" })).toBeVisible();

  await page.setViewportSize(PHONE);
  await expect(page.getByRole("button", { name: "Show all (6)" })).toHaveCount(1);
});

test("late lines of every kind add up to the figures above them, whole at every width", async ({
  page,
}) => {
  await mockReports(page);
  const vehicle = (id: string, registration: string, [earned, costs, profit]: string[]) => ({
    vehicleId: id,
    registration,
    earnedMinor: earned,
    costsMinor: costs,
    profitMinor: profit,
    ownerShares: [],
  });
  await page.route("**/api/reports/vehicle-month?**", (route) =>
    route.fulfill({
      json: {
        period: { id: "p2", periodStart: "2026-12-01", periodEnd: "2026-12-31" },
        vehicles: [
          {
            ...vehicle("v1", "NB-1234", ["132906750", "265813550", "-132906800"]),
            lateFacts: LATE_OF_EVERY_KIND,
          },
          { ...vehicle("v2", "KP-8890", ["0", "0", "0"]), lateFacts: LATE_WAIVED_IN_FULL },
        ],
      },
    }),
  );
  await page.setViewportSize(PHONE);
  await page.goto(REPORT_PATHS["vehicle-month"]);
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await page.getByRole("button", { name: /NB-1234/ }).click();
  await page.getByRole("button", { name: /KP-8890/ }).click();
  await expect(page.getByText("Earned · Waiver · Rent")).toBeVisible();
  await expect(page.getByText("Rs −1,000,000")).toBeVisible();
  await expect(page.getByText("Spent · Write-off")).toBeVisible();
  // Rs 0 and Rs 0, and the charge and its waiver say why.
  await expect(page.getByText("Nothing earned or spent")).toHaveCount(0);

  for (const width of [320, 360, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    // The form is chosen by a measurement taken after the resize: wait for it, or the old one is what gets checked.
    const wideForm = page.getByRole("row", { name: /All vehicles/ });
    await expect(wideForm).toHaveCount(width >= 1024 ? 1 : 0);
    const broken = () =>
      page.locator(".shadow-card span.tabular-nums").evaluateAll((all) =>
        all.flatMap((el) => {
          const card = el.closest(".shadow-card")?.getBoundingClientRect();
          // "Rs" and its number can be two rects on one line: count the lines, not the rects.
          const rects = [...el.getClientRects()];
          // eslint-disable-next-line no-restricted-syntax -- screen pixels, not money
          const lines = new Set(rects.map((rect) => Math.round(rect.top))).size;
          const inside = rects.every((rect) => card !== undefined && rect.right <= card.right);
          return lines === 1 && inside ? [] : [el.textContent];
        }),
      );
    expect(await broken(), `at ${width.toString()}px`).toEqual([]);
  }
  const waiver = page.getByRole("row", { name: /Waiver · Rent/ });
  await expect(waiver.getByRole("cell").nth(1)).toHaveText("Rs −1,000,000.00");
  await expect(page.getByText("Nothing earned or spent")).toHaveCount(0);
});

for (const size of [PHONE, DESKTOP]) {
  test(`GAP-251: no entries yet, a real zero and a month before any vehicle all read differently at ${size.width.toString()}px`, async ({
    page,
  }) => {
    const zero = { earnedMinor: "0", costsMinor: "0", profitMinor: "0", ownerShares: [] };
    const month = {
      p2: [
        {
          ...zero,
          vehicleId: "v1",
          registration: "NB-1234",
          earnedMinor: "18000000",
          profitMinor: "18000000",
          noEntriesYet: false,
        },
        { ...zero, vehicleId: "v2", registration: "CAB-5678", noEntriesYet: false },
        { ...zero, vehicleId: "v3", registration: "NEW-9012", noEntriesYet: true },
      ],
      p1: [],
    };
    await page.setViewportSize(size);
    await mockReports(page);
    await page.route("**/api/reports/vehicle-month?**", (route) => {
      const id = new URL(route.request().url()).searchParams.get("periodId") as keyof typeof month;
      const start = id === "p2" ? "2026-11" : "2026-10";
      return route.fulfill({
        json: {
          period: { id, periodStart: `${start}-01`, periodEnd: `${start}-30` },
          vehicles: month[id],
        },
      });
    });
    await page.goto(REPORT_PATHS["vehicle-month"]);
    const wide = size === DESKTOP;
    // The chart has a place for two vehicles; on a phone the third is named under it.
    const chart = page.locator(".recharts-wrapper");
    await expect(chart).toContainText("CAB-5678");
    await expect(chart).not.toContainText("NEW-9012");
    const reason = page.getByLabel("Not available: no entries yet");
    await expect(reason).toHaveCount(wide ? 3 : 1);
    if (!wide) await page.getByRole("button", { name: "Table", exact: true }).click();

    await expect(page.getByText("Nothing earned or spent")).toHaveCount(1);
    await expect(reason).toHaveCount(wide ? 3 : 1);
    const unused = wide
      ? page.getByRole("row", { name: /NEW-9012/ })
      : page.locator(".shadow-card", { hasText: "NEW-9012" });
    await expect(unused).toBeVisible();
    await expect(unused).not.toContainText("Rs");
    if (wide) {
      await expect(page.getByRole("row", { name: /All vehicles/ })).toContainText("Rs 180,000");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);

    await page.goto(`${REPORT_PATHS["vehicle-month"]}?periodId=p1`);
    await expect(page.getByText("No vehicles to show for these dates")).toBeVisible();
    await expect(page.getByText("NB-1234")).toHaveCount(0);
    await expect(page.getByLabel("Not available: no vehicles")).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width);
    const spill = await page
      .locator(".shadow-card")
      .evaluateAll((cards) => cards.map((card) => card.scrollWidth - card.clientWidth));
    expect(spill.every((px) => px <= 0)).toBe(true);
  });
}

test("the driver statement still prints alone, and a report prints with its figures", async ({
  page,
}) => {
  await open(page, "vehicle-month", DESKTOP);
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("row", { name: /Brake repair/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /All vehicles/ })).toBeVisible();

  await page.emulateMedia({ media: "screen" });
  await mockJson(page, "**/api/driver/d1", 200, { id: "d1", name: "Sunil Fernando" });
  const owed = { owedToUsMinor: "800000", owedByUsMinor: "1200000" };
  await mockJson(page, "**/api/driver/d1/balances", 200, { driverId: "d1", ...owed });
  await mockJson(page, "**/api/driver/d1/view?**", 200, {
    ...owed,
    days: [],
    trips: [],
    advances: [],
    offsets: [],
    deposit: null,
    owedToUsObligations: [],
  });
  await page.goto("/people/drivers/d1/statement");
  await expect(page.getByText("Rs 8,000")).toBeVisible();
  await expect(page.getByText("From", { exact: true })).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(page.getByText("Rs 8,000")).toBeVisible();
  await expect(page.getByText("Driver statement")).toBeVisible();
  for (const chrome of [page.getByText("From", { exact: true }), page.locator("nav, h1")]) {
    await expect(chrome.filter({ visible: true })).toHaveCount(0);
  }
});
