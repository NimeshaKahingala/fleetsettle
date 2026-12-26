import type { Page } from "@playwright/test";
import { AGEING, CASH, LOST_DAYS, RECEIVABLES, TAKE_OUT, YEAR } from "./dashboardFigures.js";

/** Every amount cents-long and over Rs 1,000,000, and every profit a loss: what breaks a layout. */
function extreme(body: unknown): unknown {
  return JSON.parse(
    JSON.stringify(body, (key, value: unknown) => {
      if (!key.endsWith("Minor") || typeof value !== "string") return value;
      return key === "profitMinor" || key === "distributableMinor" ? "-132906750" : "132906750";
    }),
  ) as unknown;
}

/** The six reads the dashboard makes besides the months themselves. */
export async function mockDashboardReads(page: Page, figures: "usual" | "extreme" = "usual") {
  const shown = (body: unknown) => (figures === "extreme" ? extreme(body) : body);
  await page.route("**/api/reports/vehicle-year?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    return route.fulfill({
      json: shown({ ...YEAR, from: params.get("from"), to: params.get("to") }),
    });
  });
  for (const [name, body] of Object.entries({
    receivables: RECEIVABLES,
    ageing: AGEING,
    "cash-position": CASH,
    "distributable-cash": TAKE_OUT,
    "lost-days": LOST_DAYS,
  })) {
    await page.route(new RegExp(`/api/reports/${name}(\\?|$)`), (route) =>
      route.fulfill({ json: shown(body) }),
    );
  }
}
