import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { SESSION_OPERATE, mockJson, mockOperateDashboardEndpoints } from "./support/mocks.js";
import { REPORT_PATHS, mockReports } from "./support/reportMocks.js";

/**
 * M-51 / GAP-260: what a report hands over. Every expected file and page here
 * is written out by hand from `reportMocks.ts`, never built by the code under
 * test. The clock stands at half past one in the morning of 1 December in
 * Colombo, which is still 30 November in UTC and on this machine's clock.
 */
const JUST_PAST_MIDNIGHT = new Date("2026-11-30T20:00:00Z");
const LAPTOP = { width: 1024, height: 768 };
const PHONE = { width: 360, height: 640 };

const download = (page: Page) => page.getByRole("button", { name: "Download CSV" });
const print = (page: Page) => page.getByRole("button", { name: "Print" });

async function open(page: Page, path: string, size = LAPTOP) {
  await page.setViewportSize(size);
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText(/^Loading/)).toHaveCount(0);
}

async function saved(page: Page): Promise<{ name: string; bytes: Buffer }> {
  const [file] = await Promise.all([page.waitForEvent("download"), download(page).click()]);
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) };
}

interface Expected {
  title: string;
  file: string;
  csv: string[];
  /** The period, or the day, the page says it is for. */
  dates: string;
  /** Every row of every table on the page, cell by cell, then anything outside them. */
  paper: string[];
  landscape?: true;
  /** Lines on the page that are not in a table. */
  beside?: string[];
}

const WINDOW = "1 Nov 2026 – 30 Nov 2026";

const REPORTS: Record<Exclude<keyof typeof REPORT_PATHS, "catalogue" | "export">, Expected> = {
  "vehicle-month": {
    title: "How was this month",
    file: "fleetsettle-how-was-this-month-2026-11-01-to-2026-11-30-open.csv",
    csv: [
      "Vehicle,Line,Earned (Rs),Spent (Rs),Profit (Rs),Included in earned (Rs),Included in spent (Rs),Included in profit (Rs),Belongs to,Month",
      "NB-1234,Vehicle,180000.00,46000.00,134000.00,,,,,2026-11-01 to 2026-11-30 (open)",
      "NB-1234,Kamal Silva · 50% profit share,,,,,,67000.00,,2026-11-01 to 2026-11-30 (open)",
      "NB-1234,Ruwan Dias · 50% profit share,,,,,,67000.00,,2026-11-01 to 2026-11-30 (open)",
      "NB-1234,Brake repair,,,,,8500.00,,2026-10-01,2026-11-01 to 2026-11-30 (open)",
      "CAB-5678,Vehicle,95000.00,12500.50,82499.50,,,,,2026-11-01 to 2026-11-30 (open)",
      "CAB-5678,Kamal Silva · 50% profit share,,,,,,41249.75,,2026-11-01 to 2026-11-30 (open)",
      "CAB-5678,Ruwan Dias · 50% profit share,,,,,,41249.75,,2026-11-01 to 2026-11-30 (open)",
      "CAA-9012,Vehicle,5000.00,8000.00,-3000.00,,,,,2026-11-01 to 2026-11-30 (open)",
      "CAA-9012,Kamal Silva · 50% profit share,,,,,,-1500.00,,2026-11-01 to 2026-11-30 (open)",
      "CAA-9012,Ruwan Dias · 50% profit share,,,,,,-1500.00,,2026-11-01 to 2026-11-30 (open)",
    ],
    dates: `${WINDOW} (open)`,
    paper: [
      "Vehicle|Earned|Spent|Profit",
      "NB-1234|Rs 180,000|Rs 46,000.00|Rs 134,000.00",
      "Kamal Silva · 50% profit share|Rs 67,000.00",
      "Ruwan Dias · 50% profit share|Rs 67,000.00",
      "The figures above already allow for these",
      "Brake repairBelongs to October 2026|Rs 8,500.00|",
      "CAB-5678|Rs 95,000|Rs 12,500.50|Rs 82,499.50",
      "Kamal Silva · 50% profit share|Rs 41,249.75",
      "Ruwan Dias · 50% profit share|Rs 41,249.75",
      "CAA-9012|Rs 5,000|Rs 8,000.00|Rs −3,000.00",
      "Kamal Silva · 50% profit share|Rs −1,500.00",
      "Ruwan Dias · 50% profit share|Rs −1,500.00",
      "All vehicles|Rs 280,000|Rs 66,500.50|Rs 213,499.50",
    ],
  },
  "vehicle-year": {
    title: "How was the year",
    file: "fleetsettle-how-was-the-year-2026-01-01-to-2026-11-30.csv",
    csv: [
      "Vehicle,Line,Earned (Rs),Spent (Rs),Profit (Rs),Included in profit (Rs),Overheads (Rs)",
      "NB-1234,Vehicle,1800000.00,460000.00,1340000.00,,",
      "NB-1234,Kamal Silva · 50% profit share,,,,670000.00,",
      "NB-1234,Ruwan Dias · 50% profit share,,,,670000.00,",
      "CAB-5678,Vehicle,950000.00,125005.00,824995.00,,",
      "CAB-5678,Kamal Silva · 50% profit share,,,,412497.50,",
      "CAB-5678,Ruwan Dias · 50% profit share,,,,412497.50,",
      "CAA-9012,Vehicle,50000.00,80000.00,-30000.00,,",
      "CAA-9012,Kamal Silva · 50% profit share,,,,-15000.00,",
      "CAA-9012,Ruwan Dias · 50% profit share,,,,-15000.00,",
      ",Overheads,,,,,72500.00",
    ],
    dates: "1 Jan 2026 – 30 Nov 2026",
    paper: [
      "Vehicle|Earned|Spent|Profit",
      "NB-1234|Rs 1,800,000|Rs 460,000|Rs 1,340,000.00",
      "Kamal Silva · 50% profit share|Rs 670,000.00",
      "Ruwan Dias · 50% profit share|Rs 670,000.00",
      "CAB-5678|Rs 950,000|Rs 125,005|Rs 824,995.00",
      "Kamal Silva · 50% profit share|Rs 412,497.50",
      "Ruwan Dias · 50% profit share|Rs 412,497.50",
      "CAA-9012|Rs 50,000|Rs 80,000|Rs −30,000.00",
      "Kamal Silva · 50% profit share|Rs −15,000.00",
      "Ruwan Dias · 50% profit share|Rs −15,000.00",
      "All vehicles|Rs 2,800,000|Rs 665,005|Rs 2,134,995.00",
    ],
    beside: ["Overheads", "Rs 72,500"],
  },
  trips: {
    title: "Which trips made money",
    file: "fleetsettle-which-trips-made-money-2026-12-01.csv",
    csv: [
      "Vehicle,Agreed (Rs),Costs (Rs),Driver fee (Rs),Profit (Rs),Profit / km (Rs)",
      "NB-1234,95000.00,21000.00,6000.00,68000.00,161.90",
      "CAB-5678,40000.00,9000.50,3500.00,27499.50,no distance recorded",
      "CAA-9012,15000.00,17000.00,2500.00,-4500.00,-34.62",
    ],
    dates: "As of 1 Dec 2026",
    landscape: true,
    paper: [
      "Vehicle|Agreed|Costs|Driver fee|Profit|Profit / km",
      "NB-1234|Rs 95,000|Rs 21,000.00|Rs 6,000|Rs 68,000.00|Rs 161.90",
      "CAB-5678|Rs 40,000|Rs 9,000.50|Rs 3,500|Rs 27,499.50|—no distance recorded",
      "CAA-9012|Rs 15,000|Rs 17,000.00|Rs 2,500|Rs −4,500.00|Rs −34.62",
    ],
  },
  "fuel-efficiency": {
    title: "Is the bus drinking fuel",
    file: "fleetsettle-is-the-bus-drinking-fuel-nb-1234-2026-11-01-to-2026-11-30.csv",
    csv: [
      "Vehicle,Date,Amount (Rs),Litres,km/l",
      "NB-1234,2026-11-02,18500.00,52.1,no paired odometer reading",
      "NB-1234,2026-11-09,21000.00,60.0,6.42",
      "NB-1234,2026-11-09,4500.00,no litres recorded,no paired odometer reading",
      "NB-1234,2026-11-18,9900.00,28.4,10.15",
    ],
    dates: WINDOW,
    beside: ["NB-1234"],
    paper: [
      "Date|Amount|Litres|km/l",
      "2 Nov 2026|Rs 18,500|52.1|—no paired odometer reading",
      "9 Nov 2026|Rs 21,000|60.0|6.42",
      "9 Nov 2026|Rs 4,500|—no litres recorded|—no paired odometer reading",
      "18 Nov 2026|Rs 9,900|28.4|10.15",
    ],
  },
  receivables: {
    title: "Who owes us",
    file: "fleetsettle-who-owes-us-2026-12-01.csv",
    csv: [
      "Who,Type,Outstanding (Rs),Oldest due",
      "Nimal Perera,Customer,120000.00,2026-11-12",
      "Lanka Tours,Customer,45000.50,2026-09-30",
      "Sunil Fernando,Driver,9000.00,2026-11-02",
      "Unnamed driver,Driver,3000.00,2026-10-15",
    ],
    dates: "As of 1 Dec 2026",
    paper: [
      "Who|Type|Outstanding|Oldest due",
      "Nimal Perera|Customer|Rs 120,000.00|12 Nov 2026",
      "Lanka Tours|Customer|Rs 45,000.50|30 Sept 2026",
      "Sunil Fernando|Driver|Rs 9,000.00|2 Nov 2026",
      "Unnamed driver|Driver|Rs 3,000.00|15 Oct 2026",
    ],
  },
  ageing: {
    title: "Who is overdue, and by how long",
    file: "fleetsettle-who-is-overdue-and-by-how-long-2026-11-30.csv",
    csv: [
      "Who,Type,Age,Outstanding (Rs)",
      "Lanka Tours,Customer,Current,15000.50",
      "Lanka Tours,Customer,61–90 days,30000.00",
      "Nimal Perera,Customer,1–30 days,120000.00",
      "Sunil Fernando,Driver,Over 90 days,9000.00",
      "Unnamed driver,Driver,31–60 days,3000.00",
    ],
    dates: "As of 30 Nov 2026",
    paper: [
      "Who|Type|Age|Outstanding",
      "Lanka Tours|Customer|Current|Rs 15,000.50",
      "Lanka Tours|Customer|61–90 days|Rs 30,000.00",
      "Nimal Perera|Customer|1–30 days|Rs 120,000.00",
      "Sunil Fernando|Driver|Over 90 days|Rs 9,000.00",
      "Unnamed driver|Driver|31–60 days|Rs 3,000.00",
    ],
  },
  "cash-position": {
    title: "Where is our cash",
    file: "fleetsettle-where-is-our-cash-2026-12-01.csv",
    csv: [
      'Name,Held per partner (Rs),In each account (Rs),"With drivers, as advances (Rs)",Held as deposits (Rs)',
      "Kamal Silva,82500.00,,,",
      "Ruwan Dias,124000.00,,,",
      "Commercial Bank,,450000.00,,",
      "Sampath Bank,,99999.00,,",
      "Sunil Fernando,,,7500.00,",
      "Unnamed driver,,,12000.00,",
      "Deposits,,,,50000.00",
    ],
    dates: "As of 1 Dec 2026",
    beside: [
      "Held per partner",
      "In each account",
      "With drivers, as advances",
      "Held as deposits",
      "Rs 50,000",
      "A liability, not partner cash.",
    ],
    paper: [
      "Partner|Held",
      "Kamal Silva|Rs 82,500",
      "Ruwan Dias|Rs 124,000",
      "Account|Held",
      "Commercial Bank|Rs 450,000",
      "Sampath Bank|Rs 99,999",
      "Driver|Outstanding",
      "Sunil Fernando|Rs 7,500",
      "Unnamed driver|Rs 12,000",
    ],
  },
  "distributable-cash": {
    title: "What can we safely take out",
    file: "fleetsettle-what-can-we-safely-take-out-2026-12-01.csv",
    csv: [
      "Cash on hand and in bank (Rs),Held as deposits (Rs),Loan instalments due (Rs),Safe to take out (Rs)",
      "756499.00,50000.00,a loan has no monthly instalment set,a loan has no monthly instalment set",
    ],
    dates: "As of 1 Dec 2026",
    paper: [
      "Cash on hand and in bank|Held as deposits|Loan instalments due|Safe to take out",
      "Rs 756,499|Rs 50,000|—a loan has no monthly instalment set|—a loan has no monthly instalment set",
    ],
  },
  "lost-days": {
    title: "Lost days",
    file: "fleetsettle-lost-days-2026-11-01-to-2026-11-30.csv",
    csv: [
      "Driver,Lost (days),Eligible (days),Value (Rs)",
      "Sunil Fernando,4,24,30000.00",
      "Unnamed driver,10,12,75000.00",
    ],
    dates: WINDOW,
    paper: [
      "Driver|Lost / eligible|Value",
      "Sunil Fernando|4 / 24|Rs 30,000",
      "Unnamed driver|10 / 12|Rs 75,000",
    ],
  },
  goodwill: {
    title: "Goodwill given",
    file: "fleetsettle-goodwill-given-2026-11-01-to-2026-11-30.csv",
    csv: ["Type,Total (Rs)", "Waiver,9000.00", "Goodwill,7500.00", "Auto-waived,750.00"],
    dates: WINDOW,
    beside: ["Total given", "Rs 17,250"],
    paper: ["Type|Total", "Waiver|Rs 9,000", "Goodwill|Rs 7,500", "Auto-waived|Rs 750"],
  },
  utilisation: {
    title: "How hard is each vehicle working",
    file: "fleetsettle-how-hard-is-each-vehicle-working-nb-1234-2026-11-01-to-2026-11-30.csv",
    csv: [
      "Vehicle,Revenue per available day (Rs),Earning (days),Idle (days),Off the road (days)",
      "NB-1234,no available day in this window,0,0,30",
    ],
    dates: WINDOW,
    beside: ["NB-1234"],
    paper: [
      "Revenue per available day|Earning (days)|Idle (days)|Off the road (days)",
      "—no available day in this window|0|0|30",
    ],
  },
};

const each = Object.entries(REPORTS) as [keyof typeof REPORTS, Expected][];

/** Presses every sort heading there is, so the screen is in anything but the report's own order. */
async function sortEverything(page: Page) {
  for (const heading of await page.locator("th button").all()) await heading.click();
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(JUST_PAST_MIDNIGHT);
  await mockReports(page);
});

for (const [name, expected] of each) {
  test(`${name}: the file is the table, in the report's own order, whatever the sort`, async ({
    page,
  }) => {
    await open(page, REPORT_PATHS[name]);
    await sortEverything(page);
    const { name: fileName, bytes } = await saved(page);
    expect(fileName).toBe(expected.file);
    // The three bytes that tell Excel this is UTF-8, then CRLF after every row.
    expect(bytes.subarray(0, 3).toString("hex")).toBe("efbbbf");
    expect(bytes.subarray(3).toString("utf8")).toBe(`${expected.csv.join("\r\n")}\r\n`);
  });

  test(`${name}: the printed page is the whole table, headed, and nothing else`, async ({
    page,
  }) => {
    await open(page, REPORT_PATHS[name]);
    await sortEverything(page);
    await page.emulateMedia({ media: "print" });
    const paper = page.locator(".print-area");
    await expect(paper).toBeVisible();
    for (const line of [
      "Test Fleet",
      expected.title,
      expected.dates,
      "Figures read and printed on 1 Dec 2026, 01:30",
      ...(expected.beside ?? []),
    ]) {
      await expect(paper.getByText(line, { exact: true }).first()).toBeVisible();
    }
    const rows = await paper.locator("tr").evaluateAll((all) =>
      all.map((row) =>
        [...row.children]
          .map((cell) => cell.textContent)
          .join("|")
          .replace(/^\|/, ""),
      ),
    );
    expect(rows).toEqual(expected.paper);

    for (const chrome of ["nav", "button", "input", "svg", '[role="status"]']) {
      await expect(page.locator(chrome).filter({ visible: true })).toHaveCount(0);
    }
    await expect(page.locator("h1").filter({ visible: true })).toHaveCount(1);

    // A4 less its margins, in CSS pixels. Nothing may reach past it, be cut, or need a scroll bar.
    const width = expected.landscape === true ? 1009 : 680;
    await page.setViewportSize({ width, height: 900 });
    await expect(paper).toBeVisible();
    const cut = await paper.locator("*").evaluateAll(
      (all, right) =>
        all
          .filter((el) => {
            const style = getComputedStyle(el);
            return (
              el.getBoundingClientRect().right > right ||
              style.overflowX !== "visible" ||
              style.textOverflow === "ellipsis"
            );
          })
          .map((el) => el.outerHTML.slice(0, 120)),
      width,
    );
    expect(cut).toEqual([]);
  });
}

test("the money columns add up to the totals the report shows", async ({ page }) => {
  const cents = (rupees: string) => BigInt(rupees.replace(".", ""));
  const sum = (csv: string[], column: string) => {
    const index = csv[0]?.split(",").indexOf(column) ?? -1;
    expect(index).toBeGreaterThan(0);
    return csv.slice(1).reduce((total, line) => {
      const cell = line.split(",")[index] ?? "";
      return cell === "" ? total : total + cents(cell);
    }, 0n);
  };
  for (const [name, columns] of [
    ["vehicle-month", ["Earned (Rs)", "Spent (Rs)", "Profit (Rs)"]],
    ["vehicle-year", ["Earned (Rs)", "Spent (Rs)", "Profit (Rs)"]],
    ["goodwill", ["Total (Rs)"]],
  ] as const) {
    await open(page, REPORT_PATHS[name]);
    const { bytes } = await saved(page);
    const csv = bytes.toString("utf8").replace("\uFEFF", "").trimEnd().split("\r\n");
    const total =
      name === "goodwill"
        ? page.locator(".shadow-card", { hasText: "Total given" })
        : page.getByRole("row", { name: /All vehicles/ });
    const shown = ((await total.innerText()).match(/Rs −?[\d,]+(\.\d\d)?/g) ?? []).map((text) =>
      cents(
        text
          .replace("Rs ", "")
          .replace("−", "-")
          .replaceAll(",", "")
          .replace(/^(-?\d+)$/, "$1.00"),
      ),
    );
    expect(columns.map((column) => sum(csv, column))).toEqual(shown);
    // Each owner's share is in its own column, and comes to the same profit.
    if (name !== "goodwill") {
      expect(sum(csv, "Included in profit (Rs)")).toBe(sum(csv, "Profit (Rs)"));
    }
  }
});

test("GAP-251: a vehicle with no entries yet, a real zero and a month before any vehicle, in the file and on paper", async ({
  page,
}) => {
  const zero = { earnedMinor: "0", costsMinor: "0", profitMinor: "0", ownerShares: [] };
  const vehicles = {
    p2: [
      { ...zero, vehicleId: "v2", registration: "CAB-5678", noEntriesYet: false },
      { ...zero, vehicleId: "v3", registration: "NEW-9012", noEntriesYet: true },
    ],
    p1: [],
  };
  await page.route("**/api/reports/vehicle-month?**", (route) => {
    const id = new URL(route.request().url()).searchParams.get("periodId") as keyof typeof vehicles;
    const month = id === "p2" ? "2026-11" : "2026-10";
    return route.fulfill({
      json: {
        period: { id, periodStart: `${month}-01`, periodEnd: `${month}-30` },
        vehicles: vehicles[id],
      },
    });
  });
  await open(page, REPORT_PATHS["vehicle-month"]);
  const csv = (await saved(page)).bytes.toString("utf8").split("\r\n");
  expect(csv.slice(1, -1)).toEqual([
    "CAB-5678,Vehicle,0.00,0.00,0.00,,,,,2026-11-01 to 2026-11-30 (open)",
    "CAB-5678,Nothing earned or spent,,,,,,,,2026-11-01 to 2026-11-30 (open)",
    "NEW-9012,Vehicle,no entries yet,no entries yet,no entries yet,,,,,2026-11-01 to 2026-11-30 (open)",
  ]);
  await page.emulateMedia({ media: "print" });
  const paper = page.locator(".print-area");
  await expect(paper.getByRole("row", { name: /NEW-9012/ })).toHaveText(/(—no entries yet){3}/);
  await expect(paper.getByRole("row", { name: /CAB-5678/ })).toHaveText(/(Rs 0){3}/);

  // Nothing listed, so nothing to hand over.
  await page.emulateMedia({ media: "screen" });
  await open(page, `${REPORT_PATHS["vehicle-month"]}?periodId=p1`);
  await expect(page.getByText("No vehicles to show for these dates")).toBeVisible();
  await expect(download(page)).toHaveCount(0);
  await expect(print(page)).toHaveCount(0);
});

test("a year with overheads and no vehicle says there are no vehicles, on screen, in the file and on paper", async ({
  page,
}) => {
  await page.route("**/api/reports/vehicle-year?**", (route) =>
    route.fulfill({
      json: { from: "2026-01-01", to: "2026-11-30", vehicles: [], overheadsMinor: "7250000" },
    }),
  );
  await open(page, REPORT_PATHS["vehicle-year"]);
  await expect(page.getByLabel("Not available: no vehicles")).toHaveCount(3);
  const { bytes } = await saved(page);
  expect(bytes.toString("utf8").trimEnd().split("\r\n").slice(1)).toEqual([
    ",No vehicles to show for these dates,no vehicles,no vehicles,no vehicles,,",
    ",Overheads,,,,,72500.00",
  ]);
  await page.emulateMedia({ media: "print" });
  const paper = page.locator(".print-area");
  await expect(paper.getByText("No vehicles to show for these dates")).toBeVisible();
  await expect(paper.getByText("Rs 72,500")).toBeVisible();
  await expect(paper.getByText(/no entries yet|Rs 0/)).toHaveCount(0);
});

/** One vehicle that earned `earnedMinor` in the month `id`. */
const oneVehicleMonth = (id: string, earnedMinor: string) => ({
  period: { id, periodStart: "2026-11-01", periodEnd: "2026-11-30" },
  vehicles: [
    {
      vehicleId: "v1",
      registration: "NB-1234",
      earnedMinor,
      costsMinor: "0",
      profitMinor: earnedMinor,
      noEntriesYet: false,
      ownerShares: [],
    },
  ],
});
const monthRow = (rupees: string, open: boolean) =>
  `NB-1234,Vehicle,${rupees},0.00,${rupees},,,,,2026-11-01 to 2026-11-30${open ? " (open)" : ""}`;
const MONTH_FILE = "fleetsettle-how-was-this-month-2026-11-01-to-2026-11-30";
const rowsOf = (bytes: Buffer) => bytes.toString("utf8").trimEnd().split("\r\n").slice(1);

test("a month the list does not have is not passed off as final", async ({ page }) => {
  await page.route("**/api/reports/vehicle-month?**", (route) =>
    route.fulfill({ json: oneVehicleMonth("p9", "100000") }),
  );
  await open(page, `${REPORT_PATHS["vehicle-month"]}?periodId=p9`);
  const { name, bytes } = await saved(page);
  expect(name).toBe(`${MONTH_FILE}-open.csv`);
  expect(rowsOf(bytes)).toEqual([monthRow("1000.00", true)]);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-area").getByText(`${WINDOW} (open)`)).toBeVisible();
});

test("a month closed elsewhere is handed over as closed only with figures read after that", async ({
  page,
}) => {
  let closed = false;
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("**/api/accounting-period", (route) =>
    route.fulfill({
      json: [
        {
          id: "p2",
          periodStart: "2026-11-01",
          periodEnd: "2026-11-30",
          status: closed ? "closed" : "open",
        },
      ],
    }),
  );
  await page.route("**/api/reports/vehicle-month?**", async (route) => {
    if (closed) await held;
    await route.fulfill({ json: oneVehicleMonth("p2", closed ? "250000" : "100000") });
  });
  await open(page, REPORT_PATHS["vehicle-month"]);
  expect((await saved(page)).name).toBe(`${MONTH_FILE}-open.csv`);

  // Back to the tab: both are asked for again, and the list answers first.
  closed = true;
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await expect(download(page)).toHaveCount(0);
  await expect(print(page)).toHaveCount(0);
  // The figures already on screen stay there.
  await expect(page.getByRole("row", { name: /NB-1234/ })).toContainText("Rs 1,000");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-area")).toHaveCount(0);
  await page.emulateMedia({ media: "screen" });

  answer();
  await expect(page.getByRole("row", { name: /NB-1234/ })).toContainText("Rs 2,500");
  const { name, bytes } = await saved(page);
  expect(name).toBe(`${MONTH_FILE}.csv`);
  expect(rowsOf(bytes)).toEqual([monthRow("2500.00", false)]);
});

/**
 * A phone at a month's own address, with the month list and each read of the
 * figures answered only when the test says so.
 */
async function phoneAtMonth(page: Page, status: "open" | "closed") {
  const asked: string[] = [];
  const answers: Record<string, () => void> = {};
  const inTurn = (name: string) => {
    asked.push(name);
    return new Promise<void>((resolve) => {
      answers[name] = resolve;
    });
  };
  let reads = 0;
  await page.route("**/api/accounting-period", async (route) => {
    await inTurn("list");
    await route.fulfill({
      json: [{ id: "p2", periodStart: "2026-11-01", periodEnd: "2026-11-30", status }],
    });
  });
  await page.route("**/api/reports/vehicle-month?**", async (route) => {
    reads += 1;
    await inTurn(`figures ${reads.toString()}`);
    await route.fulfill({ json: oneVehicleMonth("p2", "100000") });
  });
  await page.setViewportSize(PHONE);
  await page.goto(`${REPORT_PATHS["vehicle-month"]}?periodId=p2`);
  await expect.poll(() => [...asked].sort()).toEqual(["figures 1", "list"]);
  return {
    asked,
    answer: async (name: string) => {
      const path = name === "list" ? "/api/accounting-period" : "/api/reports/vehicle-month";
      const landed = page.waitForResponse((response) => response.url().includes(path));
      answers[name]?.();
      await (await landed).finished();
    },
  };
}
const kpis = (page: Page) => page.getByText("Rs 1,000", { exact: true });

for (const order of [
  ["list", "figures 1"],
  ["figures 1", "list"],
]) {
  test(`on a phone an open month by address asks for list and figures together, once, and shows when both are in: ${order.join(", then ")}`, async ({
    page,
  }) => {
    const { asked, answer } = await phoneAtMonth(page, "open");
    await answer(order[0] ?? "");
    await expect(page.getByText("Loading how this month went…")).toBeVisible();
    await answer(order[1] ?? "");
    await expect(kpis(page).first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(asked).toHaveLength(2);
  });

  test(`on a phone a closed month by address shows no later, and its second read changes nothing: ${order.join(", then ")}`, async ({
    page,
  }) => {
    const { asked, answer } = await phoneAtMonth(page, "closed");
    await answer(order[0] ?? "");
    await answer(order[1] ?? "");
    // Shown with the second read still unanswered.
    await expect(kpis(page).first()).toBeVisible();
    await expect.poll(() => asked).toHaveLength(3);
    expect(asked[2]).toBe("figures 2");
    await expect(page.locator(".recharts-bar-rectangle path").first()).toBeVisible();
    // The chart draws itself in: wait until two looks in a row are the same.
    let before = await page.screenshot();
    await expect
      .poll(async () => {
        const last = before;
        before = await page.screenshot();
        return before.equals(last);
      })
      .toBe(true);
    await page.evaluate(() => {
      new MutationObserver((changes) => {
        document.body.dataset["changed"] = changes
          .map((change) => `${change.target.nodeName} ${change.attributeName ?? change.type}`)
          .join(",");
      }).observe(document.querySelector("#root") ?? document.body, {
        attributes: true,
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
    await answer("figures 2");
    await page.waitForLoadState("networkidle");
    await expect(page.locator("body")).not.toHaveAttribute("data-changed", /./);
    expect((await page.screenshot()).equals(before)).toBe(true);
    expect(asked).toHaveLength(3);

    // Coming back to the tab asks for each once, as it always has.
    await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await expect.poll(() => asked.slice(3).sort()).toEqual(["figures 3", "list"]);
    await answer("list");
    await answer("figures 3");
    await page.waitForLoadState("networkidle");
    expect(asked).toHaveLength(5);

    // On a laptop, those second figures are what is handed over.
    await page.setViewportSize(LAPTOP);
    expect((await saved(page)).name).toBe(`${MONTH_FILE}.csv`);
  });
}

test("a closed month whose second read fails keeps its figures on screen, and hands nothing over", async ({
  page,
}) => {
  await mockJson(page, "**/api/accounting-period", 200, [
    { id: "p2", periodStart: "2026-11-01", periodEnd: "2026-11-30", status: "closed" },
  ]);
  let reads = 0;
  await page.route("**/api/reports/vehicle-month?**", (route) => {
    reads += 1;
    return reads === 1
      ? route.fulfill({ json: oneVehicleMonth("p2", "100000") })
      : route.fulfill({ status: 409, json: { code: "CONFLICT", error: "no", requestId: "r1" } });
  });
  const refused = page.waitForResponse((response) => response.status() === 409);
  await page.setViewportSize(LAPTOP);
  await page.goto(`${REPORT_PATHS["vehicle-month"]}?periodId=p2`);
  await refused;
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("row", { name: /NB-1234/ })).toContainText("Rs 1,000");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(download(page)).toHaveCount(0);
  await expect(print(page)).toHaveCount(0);
});

test("a month list that fails gives no figures to hand over", async ({ page }) => {
  await mockJson(page, "**/api/accounting-period", 409, {
    code: "CONFLICT",
    error: "no",
    requestId: "r1",
  });
  const figures = page.waitForResponse("**/api/reports/vehicle-month?**");
  await page.setViewportSize(LAPTOP);
  await page.goto(`${REPORT_PATHS["vehicle-month"]}?periodId=p2`);
  await figures;
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(download(page)).toHaveCount(0);
  await expect(print(page)).toHaveCount(0);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-area")).toHaveCount(0);
});

test("after a save made over an open report the file and the page are the new reading, and the buttons never went", async ({
  page,
}) => {
  let written = false;
  let answer: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("**/api/reports/vehicle-month?**", async (route) => {
    if (written) await held;
    await route.fulfill({ json: oneVehicleMonth("p2", written ? "250000" : "100000") });
  });
  await page.route("**/api/expense", (route) => {
    written = true;
    return route.fulfill({ status: 201, json: { id: "e1" } });
  });
  await open(page, REPORT_PATHS["vehicle-month"]);
  await expect(download(page)).toBeVisible();
  // Every time the button leaves the page is counted, however short.
  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((el) =>
      el.textContent.includes("Download CSV"),
    );
    button?.setAttribute("data-first", "yes");
    new MutationObserver(() => {
      if (button?.isConnected !== true) document.body.dataset["lost"] = "yes";
    }).observe(document.body, { childList: true, subtree: true });
  });

  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: /^Expense/ }).click();
  await page.getByRole("button", { name: "Enter amount" }).click();
  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).last().click();
  await page.getByRole("button", { name: "Choose category" }).click();
  await page.getByRole("button", { name: "Servicing" }).click();
  // Ten minutes after the report was first read.
  await page.clock.setFixedTime(new Date("2026-11-30T20:10:00Z"));
  const again = page.waitForRequest("**/api/reports/vehicle-month?**");
  await page.getByRole("button", { name: "Record expense" }).click();
  await again;

  // Pressed while the figures are being read again: a whole file, of the ones on screen.
  expect(rowsOf((await saved(page)).bytes)).toEqual([monthRow("1000.00", true)]);
  await page.emulateMedia({ media: "print" });
  const heading = page.locator(".print-area header");
  await expect(heading.getByText("Figures read on 1 Dec 2026, 01:30")).toBeVisible();
  await page.emulateMedia({ media: "screen" });

  answer();
  await expect(page.getByRole("row", { name: /NB-1234/ })).toContainText("Rs 2,500");
  expect(rowsOf((await saved(page)).bytes)).toEqual([monthRow("2500.00", true)]);
  await expect(download(page)).toHaveAttribute("data-first", "yes");
  await expect(page.locator("body[data-lost]")).toHaveCount(0);
  await page.emulateMedia({ media: "print" });
  await expect(heading.getByText("Figures read and printed on 1 Dec 2026, 01:40")).toBeVisible();
});

/** Each vehicle, with its lines, is taller than half a page: whole vehicles need a page each, and split ones would fit on fewer. */
test("a long report breaks between vehicles, never inside one", async ({ page }) => {
  const line = (id: string, n: number) => ({
    id: `${id}-${n.toString()}`,
    line: "entry",
    label: `Repair ${n.toString()}`,
    amountMinor: "100000",
    sign: "cost",
    belongsToPeriodStart: "2026-10-01",
  });
  await page.route("**/api/reports/vehicle-month?**", (route) =>
    route.fulfill({
      json: {
        period: { id: "p2", periodStart: "2026-11-01", periodEnd: "2026-11-30" },
        vehicles: ["v1", "v2", "v3", "v4"].map((id) => ({
          vehicleId: id,
          registration: `CAB-${id}`,
          earnedMinor: "0",
          costsMinor: "1800000",
          profitMinor: "-1800000",
          noEntriesYet: false,
          ownerShares: [],
          lateFacts: Array.from({ length: 18 }, (_, n) => line(id, n)),
        })),
      },
    }),
  );
  await open(page, REPORT_PATHS["vehicle-month"]);
  const pages = async () => {
    const pdf = await page.pdf({ preferCSSPageSize: true });
    const text = pdf.toString("latin1");
    // A4 standing up, in points, and one object for each page.
    expect(text).toMatch(/\/MediaBox \[0 0 59[45](\.\d+)? 84[12](\.\d+)?\]/);
    return text.match(/\/Type \/Page\b/g)?.length;
  };
  expect(await pages()).toBe(4);
  // A `tfoot` left as one is printed at the foot of every page, reading as that page's total.
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-area tfoot")).toHaveCSS("display", "table-row-group");
  // The same page without the rule, to show that it is the rule that does it.
  await page.addStyleTag({
    content: "@media print { .print-area.print-portrait :is(tbody, tr) { break-inside: auto } }",
  });
  expect(await pages()).toBeLessThan(4);
});

test("Print opens the browser's own dialog, which finds the report ready", async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => {
      window.dispatchEvent(new Event("beforeprint"));
      document.body.dataset["printed"] =
        document.querySelector(".print-area tbody tr")?.textContent ?? "nothing";
      window.dispatchEvent(new Event("afterprint"));
    };
  });
  await open(page, REPORT_PATHS.receivables);
  await print(page).click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", /^Nimal Perera/);
  await expect(page.locator(".print-area")).toHaveCount(0);
});

test("printing leaves the screen as it was: same table, same sort", async ({ page }) => {
  await open(page, REPORT_PATHS.trips);
  await page.getByRole("button", { name: "Vehicle", exact: true }).click();
  const table = page.locator("table");
  await table.evaluate((el) => el.setAttribute("data-before", "yes"));
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-area")).toBeVisible();
  // Two frames, for a measurement of the hidden screen to have been acted on.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  await page.emulateMedia({ media: "screen" });
  await expect(page.locator(".print-area")).toHaveCount(0);
  await expect(table).toHaveAttribute("data-before", "yes");
  await expect(page.getByRole("columnheader", { name: "Vehicle" })).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
});

/** What everything on paper is painted with, and every colour the theme has. */
async function printedColours(page: Page, colorScheme: "light" | "dark") {
  await page.emulateMedia({ media: "print", colorScheme });
  await expect(page.locator(".print-area")).toBeVisible();
  return page.evaluate(() => {
    const root = document.documentElement;
    const theme = [...root.computedStyleMap()]
      .map(([name]) => name)
      .filter((name) => name.startsWith("--color-"))
      .map((name) => `${name}: ${getComputedStyle(root).getPropertyValue(name)}`);
    const painted = [...document.querySelectorAll(".print-area, .print-area *")].map((el) => {
      const { color, backgroundColor, borderColor, boxShadow } = getComputedStyle(el);
      return [el.textContent, color, backgroundColor, borderColor, boxShadow].join(" | ");
    });
    return { theme, painted };
  });
}

const DAY_STATES = [
  "open",
  "ran_paid_full",
  "ran_paid_short",
  "ran_unpaid",
  "did_not_run",
  "paused_for_trip",
];

for (const [name, path, badges] of [
  [
    "who is overdue",
    REPORT_PATHS.ageing,
    ["Current", "1–30 days", "31–60 days", "61–90 days", "Over 90 days"],
  ],
  [
    "the driver statement",
    "/people/drivers/d1/statement",
    ["Ran, paid full", "Ran, paid short", "Ran, unpaid", "Did not run", "Part settled"],
  ],
] as const) {
  for (const theme of ["the device's", "the app's own"]) {
    test(`${name}: a dark screen, by ${theme} setting, prints in the light theme's colours`, async ({
      page,
    }) => {
      const owed = { owedToUsMinor: "800000", owedByUsMinor: "1200000" };
      await mockJson(page, "**/api/driver/d1", 200, { id: "d1", name: "Sunil Fernando" });
      await mockJson(page, "**/api/driver/d1/balances", 200, { driverId: "d1", ...owed });
      await mockJson(page, "**/api/driver/d1/view?**", 200, {
        ...owed,
        days: DAY_STATES.map((state, n) => ({
          businessDate: `2026-11-0${(n + 1).toString()}`,
          state,
          earnedMinor: "750000",
          receivedMinor: "0",
          lostReason: null,
        })),
        trips: [],
        advances: ["open", "part_settled", "settled"].map((status) => ({
          id: status,
          amountMinor: "100000",
          issuedOn: "2026-11-02",
          status,
        })),
        offsets: [],
        deposit: null,
        owedToUsObligations: [],
      });
      await page.setViewportSize(LAPTOP);
      await page.goto(path);
      for (const badge of badges) {
        await expect(page.getByText(badge, { exact: true }).first()).toBeVisible();
      }
      const light = await printedColours(page, "light");
      expect(light.theme.length).toBeGreaterThan(30);
      // Nothing behind the page but the white body, even with backgrounds printed.
      const grounds = await page
        .locator(":has(.print-area)")
        .evaluateAll((all) => all.map((el) => getComputedStyle(el).backgroundColor));
      expect([...new Set(grounds)].sort()).toEqual(["rgb(255, 255, 255)", "rgba(0, 0, 0, 0)"]);
      if (theme === "the app's own") {
        await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
      }
      const dark = await printedColours(page, "dark");
      expect(dark.theme).toEqual(light.theme);
      expect(dark.painted).toEqual(light.painted);
    });
  }
}

/** The names in `reportMocks.ts` that a person typed. */
const NAMES =
  /NB-1234|CAB-5678|CAA-9012|Kamal Silva|Ruwan Dias|Brake repair|Nimal Perera|Lanka Tours|Sunil Fernando|Commercial Bank|Sampath Bank/g;

for (const [name, { csv }] of each) {
  // Goodwill and safe-to-take-out hold no name at all.
  if (!csv.some((line) => line.search(NAMES) >= 0)) continue;
  test(`${name}: a name that begins like a formula is made safe in this report's own file`, async ({
    page,
  }) => {
    await mockReports(page, "=1+1 ");
    await open(page, REPORT_PATHS[name]);
    const { bytes } = await saved(page);
    expect(bytes.subarray(3).toString("utf8")).toBe(
      `${csv.map((line) => line.replaceAll(NAMES, "'=1+1 $&")).join("\r\n")}\r\n`,
    );
  });
}

test("a late line is under Earned if it was earned and Spent if it was a cost: on screen, in the file, on paper", async ({
  page,
}) => {
  const late = (id: string, label: string, sign: "earned" | "cost", amountMinor: string) => ({
    id,
    line: "entry",
    label,
    amountMinor,
    sign,
    belongsToPeriodStart: "2026-10-01",
  });
  await page.route("**/api/reports/vehicle-month?**", (route) =>
    route.fulfill({
      json: {
        period: { id: "p1", periodStart: "2026-10-01", periodEnd: "2026-10-31" },
        vehicles: [
          {
            vehicleId: "v1",
            registration: "NB-1234",
            earnedMinor: "18000000",
            costsMinor: "4600000",
            profitMinor: "13400000",
            noEntriesYet: false,
            ownerShares: [],
            lateFacts: [
              late("l1", "Late rent", "earned", "1200000"),
              late("l2", "Late repair", "cost", "850000"),
            ],
          },
        ],
      },
    }),
  );
  await open(page, `${REPORT_PATHS["vehicle-month"]}?periodId=p1`);
  /** Where a line's amount stands, by the heading above it. */
  const under = (scope: string, line: string) =>
    page.locator(`${scope} tr`, { hasText: line }).evaluate((row) => {
      const headings = [...(row.closest("table")?.querySelectorAll("th[scope=col]") ?? [])];
      let column = 0;
      for (const cell of (row as HTMLTableRowElement).cells) {
        if (/^Rs/.test(cell.textContent)) {
          return `${headings[column]?.textContent ?? "nothing"}: ${cell.textContent}`;
        }
        column += cell.colSpan;
      }
      return "no amount";
    });
  expect(await under("table", "Late rent")).toBe("Earned: Rs 12,000");
  expect(await under("table", "Late repair")).toBe("Spent: Rs 8,500");

  // A closed month, so its name and its rows do not say "open".
  const { name, bytes } = await saved(page);
  expect(name).toBe("fleetsettle-how-was-this-month-2026-10-01-to-2026-10-31.csv");
  expect(bytes.toString("utf8").trimEnd().split("\r\n").slice(1)).toEqual([
    "NB-1234,Vehicle,180000.00,46000.00,134000.00,,,,,2026-10-01 to 2026-10-31",
    "NB-1234,Late rent,,,,12000.00,,,2026-10-01,2026-10-01 to 2026-10-31",
    "NB-1234,Late repair,,,,,8500.00,,2026-10-01,2026-10-01 to 2026-10-31",
  ]);

  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-area")).toBeVisible();
  expect(await under(".print-area", "Late rent")).toBe("Earned: Rs 12,000");
  expect(await under(".print-area", "Late repair")).toBe("Spent: Rs 8,500");
  await expect(
    page.locator(".print-area").getByText("1 Oct 2026 – 31 Oct 2026", { exact: true }),
  ).toBeVisible();
});

test("a tab left open overnight says which day its figures are from, in the file and on paper", async ({
  page,
}) => {
  for (const name of ["trips", "receivables", "cash-position", "distributable-cash"] as const) {
    await page.emulateMedia({ media: "screen" });
    // Half past eleven at night in Colombo, then ten past seven the next morning.
    await page.clock.setFixedTime(new Date("2026-11-30T18:00:00Z"));
    await open(page, REPORT_PATHS[name]);
    await expect(download(page)).toBeVisible();
    await page.clock.setFixedTime(new Date("2026-12-01T01:40:00Z"));
    const { name: fileName } = await saved(page);
    expect(fileName).toBe(REPORTS[name].file.replace("2026-12-01", "2026-11-30"));
    await page.emulateMedia({ media: "print" });
    const heading = page.locator(".print-area header");
    await expect(heading.getByText("As of 30 Nov 2026", { exact: true })).toBeVisible();
    await expect(heading.getByText("Figures read on 30 Nov 2026, 23:30")).toBeVisible();
    await expect(heading.getByText("Printed on 1 Dec 2026, 07:10")).toBeVisible();
  }
});

test("a PDF is offered under the file's own name, and the tab gets its title back", async ({
  page,
}) => {
  await open(page, REPORT_PATHS.ageing);
  const title = await page.title();
  expect(title).toBe("FleetSettle");
  // What the browser itself wrote in the PDF as its title, which is what it names the file after.
  const pdf = (await page.pdf()).toString("latin1");
  expect(pdf).toContain(`/Title (${REPORTS.ageing.file.replace(/\.csv$/, "")})`);
  await expect.poll(() => page.title()).toBe(title);
});

test("a name of seventy letters with no space wraps, and the amount beside it stays on the page", async ({
  page,
}) => {
  const long = "W".repeat(70);
  await mockReports(page, long);
  for (const { name, width } of [
    ...(["receivables", "ageing", "cash-position", "lost-days", "vehicle-month"] as const).map(
      (report) => ({ name: report, width: 680 }),
    ),
    { name: "trips" as const, width: 1009 },
  ]) {
    await page.emulateMedia({ media: "screen" });
    await open(page, REPORT_PATHS[name]);
    await page.emulateMedia({ media: "print" });
    await page.setViewportSize({ width, height: 900 });
    const paper = page.locator(".print-area");
    await expect(paper.getByText(long).first()).toBeVisible();
    const past = await paper.locator("td, th, span").evaluateAll(
      (all, right) =>
        all
          .filter((el) => {
            const box = el.getBoundingClientRect();
            return (
              box.right > right || (el.scrollWidth > el.clientWidth + 1 && el.tagName === "TD")
            );
          })
          .map((el) => el.textContent),
      width,
    );
    expect(past, name).toEqual([]);
    // Only the long name gives way: a short word beside it is still on one line.
    if (name === "receivables") {
      const lines = await paper
        .getByText("Customer", { exact: true })
        .first()
        .evaluate((el) => {
          const words = document.createRange();
          words.selectNodeContents(el);
          return words.getClientRects().length;
        });
      expect(lines).toBe(1);
    }
  }
});

for (const [name] of each) {
  test(`${name}: the buttons are full-size and apart on a laptop, and absent on a phone`, async ({
    page,
  }) => {
    await open(page, REPORT_PATHS[name]);
    await expect(download(page)).toBeVisible();
    const [first, second] = [await download(page).boundingBox(), await print(page).boundingBox()];
    if (first === null || second === null) throw new Error("expected both buttons laid out");
    for (const box of [first, second]) {
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    expect(second.x - (first.x + first.width)).toBeGreaterThanOrEqual(8);

    await page.setViewportSize(PHONE);
    await expect(download(page)).toHaveCount(0);
    await expect(print(page)).toHaveCount(0);
  });
}

test("the transactions page keeps its own one download and gains neither button", async ({
  page,
}) => {
  await open(page, REPORT_PATHS.export);
  await expect(page.getByRole("button", { name: "Export CSV" })).toBeVisible();
  await expect(download(page)).toHaveCount(0);
  await expect(print(page)).toHaveCount(0);
});

const OWNERS_ONLY = /\/api\/reports\/(vehicle-year|goodwill|utilisation|export)\b/;
const OWNERS_REPORTS = ["vehicle-year", "goodwill", "utilisation", "export"] as const;

/** Signs in as `role`, and refuses the owners' four reports as the Worker does. */
async function signInAs(page: Page, role: "manager" | "driver") {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/reports/")) asked.push(request.url());
  });
  page.on("download", (file) => asked.push(`saved ${file.suggestedFilename()}`));
  const driver = role === "driver" ? { driverId: "d1" } : {};
  await mockJson(page, "**/api/me", 200, { userId: "u1", businessId: "b1", role, ...driver });
  await mockJson(page, "**/api/session", 200, {
    ...SESSION_OPERATE,
    businesses: [{ businessId: "b1", name: "Test Fleet", role, ...driver }],
  });
  await mockJson(page, role === "driver" ? /\/api\/reports\// : OWNERS_ONLY, 403, {
    code: "FORBIDDEN_CAPABILITY",
    error: "You cannot do that.",
    requestId: "r1",
  });
  await mockJson(page, "**/api/driver-view?**", 404, {
    code: "NOT_FOUND",
    error: "None",
    requestId: "r2",
  });
  return asked;
}

test("a manager takes the eight reports he may see, and never asks for an owner's", async ({
  page,
}) => {
  const asked = await signInAs(page, "manager");
  await open(page, REPORT_PATHS.catalogue);
  const his = each.filter(([name]) => !(OWNERS_REPORTS as readonly string[]).includes(name));
  for (const name of [
    "How was the year",
    "Goodwill given",
    "How hard is each vehicle working",
    "Export transactions (CSV)",
  ]) {
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  }
  for (const [name, { title }] of his) {
    await page.getByRole("button", { name: title, exact: true }).click();
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    // Fuel first asks which vehicle.
    if (name !== "fuel-efficiency") await expect(download(page)).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible();
  }
  expect(his).toHaveLength(8);
  expect(asked.filter((url) => OWNERS_ONLY.test(url))).toEqual([]);
});

for (const name of OWNERS_REPORTS) {
  test(`a manager who types the address of ${name} gets no figures, no file and no page`, async ({
    page,
  }) => {
    const asked = await signInAs(page, "manager");
    // Home is where he is sent (GAP-255).
    await mockOperateDashboardEndpoints(page);
    await open(page, REPORT_PATHS[name]);
    await expect(download(page)).toHaveCount(0);
    await expect(print(page)).toHaveCount(0);
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".print-area")).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    expect(asked.filter((entry) => entry.startsWith("saved") || OWNERS_ONLY.test(entry))).toEqual(
      [],
    );
  });
}

test("a driver has no report by any address: no request, no file, no page", async ({ page }) => {
  const asked = await signInAs(page, "driver");
  await page.setViewportSize(LAPTOP);
  for (const path of Object.values(REPORT_PATHS)) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/me$/);
    await expect(download(page)).toHaveCount(0);
    await expect(print(page)).toHaveCount(0);
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".print-area")).toHaveCount(0);
    await page.emulateMedia({ media: "screen" });
  }
  expect(asked).toEqual([]);
});
