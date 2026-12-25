import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoHorizontalScrollAt360And320 } from "./support/mocks.js";
import { mockPeople } from "./support/people.js";

/**
 * M-46 / GAP-244: list and detail side by side from `lg`, on People. What
 * the unit tests cannot see is geometry, real focus and the breakpoint.
 */

const PHONE = { width: 360, height: 640 };
const JUST_BELOW = { width: 1023, height: 768 };
const LAPTOP = { width: 1024, height: 768 };
const DESKTOP = { width: 1280, height: 800 };

const RAIL_WIDTH = 88;

function panes(page: Page) {
  return {
    list: page.getByRole("region", { name: "People" }),
    detail: page.getByRole("region", { name: /details$/i }),
  };
}

async function open(page: Page, path: string, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await mockPeople(page);
  await page.goto(path);
  return panes(page);
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error("expected the element to be laid out");
  return found;
}

const documentWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);
const scroller = (pane: Locator) => pane.locator("header + div");

for (const { size, listWidth } of [
  { size: LAPTOP, listWidth: 336 },
  { size: DESKTOP, listWidth: 384 },
]) {
  test(`at ${size.width.toString()}px the list sits beside the detail, with full-size spaced rows`, async ({
    page,
  }) => {
    const { list, detail } = await open(page, "/people", size);
    await expect(detail).toHaveText("Choose a driver or a customer to see their details here.");
    const rows = scroller(list).getByRole("button");
    await expect(rows).toHaveCount(14);

    const left = await box(list);
    const right = await box(detail);
    expect(left).toMatchObject({ x: RAIL_WIDTH, width: listWidth });
    expect(right).toMatchObject({
      x: RAIL_WIDTH + listWidth,
      width: size.width - RAIL_WIDTH - listWidth,
    });
    expect(await documentWidth(page)).toBe(size.width);

    const first = await box(rows.nth(0));
    const second = await box(rows.nth(1));
    expect(first.height).toBeGreaterThanOrEqual(44);
    expect(second.y - (first.y + first.height)).toBeGreaterThanOrEqual(8);
  });
}

test("choosing a person opens them beside the list, marks the row, and leaves focus and scroll where they were", async ({
  page,
}) => {
  const { list, detail } = await open(page, "/people", DESKTOP);
  const row = list.getByRole("button", { name: /Customer 1/ });
  await row.focus();
  const scrolled = await scroller(list).evaluate((el) => el.scrollTop);
  expect(scrolled).toBeGreaterThan(0);
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(/\/people\/customers\/c1$/);
  await expect(detail.getByRole("heading", { name: "Customer 1" })).toBeVisible();
  await expect(detail.getByRole("button", { name: "Back" })).toHaveCount(0);
  await expect(row).toHaveAttribute("aria-current", "true");
  await expect(list.locator("[aria-current]")).toHaveCount(1);
  await expect(row).toBeFocused();
  expect(await scroller(list).evaluate((el) => el.scrollTop)).toBe(scrolled);

  // From the last row, Tab carries on into the detail beside it.
  await list.getByRole("button", { name: /Customer 5/ }).focus();
  await page.keyboard.press("Tab");
  await expect(detail.getByRole("button", { name: "Customer actions" })).toBeFocused();
});

test("each pane scrolls alone, and the detail's action row stays below its scroll region", async ({
  page,
}) => {
  const { list, detail } = await open(page, "/people/drivers/d1", { width: 1024, height: 500 });
  const action = detail.getByRole("button", { name: "Driver money" });
  await expect(action).toBeVisible();
  await expect(detail.getByText(/^Advances/).first()).toBeVisible();

  const region = scroller(detail);
  const moved = await region.evaluate((el) => {
    el.scrollTop = 80;
    return el.scrollTop;
  });
  expect(moved).toBeGreaterThan(0);
  expect(await scroller(list).evaluate((el) => el.scrollTop)).toBe(0);

  const content = await box(region);
  const cta = await box(action);
  expect(cta.y).toBeGreaterThanOrEqual(content.y + content.height);
  expect(cta.x).toBeGreaterThanOrEqual((await box(detail)).x);
});

test("a person opened from a link is scrolled to in the list", async ({ page }) => {
  const { list } = await open(page, "/people/customers/c5", LAPTOP);
  await expect(list.locator("[aria-current]")).toBeInViewport({ ratio: 1 });
});

for (const late of ["driver", "customer"]) {
  test(`a customer opened from a link is still in view when the ${late} list arrives last`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 500 });
    await mockPeople(page);
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`**/api/${late}`, async (route) => {
      await held;
      await route.fallback();
    });
    await page.goto("/people/customers/c3");
    const { list } = panes(page);
    await expect(list.getByText(late === "driver" ? "Customers · 5" : "Drivers · 9")).toBeVisible();
    release();
    await expect(list.getByRole("button", { name: /Driver 1|Customer 1/ })).toHaveCount(2);
    await expect(list.locator("[aria-current]")).toBeInViewport({ ratio: 1 });
  });
}

test("someone chosen while narrow is in view in the list once the window widens again", async ({
  page,
}) => {
  const { list } = await open(page, "/people", { width: 1280, height: 500 });
  await expect(list).toBeVisible();
  await page.setViewportSize(PHONE);
  await page.getByRole("button", { name: "Show all (5)" }).click();
  await page.getByRole("button", { name: /Customer 5/ }).click();
  await expect(page.getByRole("heading", { name: "Customer 5" })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 500 });
  await expect(list.locator("[aria-current]")).toBeInViewport({ ratio: 1 });
});

for (const size of [PHONE, JUST_BELOW]) {
  test(`at ${size.width.toString()}px a detail is alone on screen and never asks for the list`, async ({
    page,
  }) => {
    const listReads: string[] = [];
    page.on("request", (request) => {
      if (/\/api\/(driver|customer)$/.test(request.url())) listReads.push(request.url());
    });
    await open(page, "/people/drivers/d1", size);
    await expect(page.getByRole("heading", { name: "Driver 1" })).toBeVisible();
    await expect(page.getByText(/^Advances/).first()).toBeVisible();
    await expect(page.getByRole("region")).toHaveCount(0);
    expect(listReads).toEqual([]);
    expect(await documentWidth(page)).toBe(size.width);

    await page.getByRole("button", { name: "Back" }).click();
    await expect(page).toHaveURL(/\/people$/);
    await expect(page.getByRole("heading", { name: "People" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Show all (9)" })).toBeVisible();
    await expect(page.getByText(/^Choose a driver/)).toHaveCount(0);
  });
}

for (const path of ["/people", "/people/drivers/d2", "/people/customers/c1"]) {
  test(`${path} has no horizontal scroll at 360px or 320px`, async ({ page }) => {
    await open(page, path, PHONE);
    await expect(page.locator("header h1")).not.toHaveText(/^(Driver|Customer)$/);
    await expectNoHorizontalScrollAt360And320(page);
  });
}

for (const { name, from, to } of [
  { name: "narrowing", from: DESKTOP, to: JUST_BELOW },
  { name: "widening", from: JUST_BELOW, to: DESKTOP },
]) {
  test(`${name} keeps a detail's open sheet, what was typed in it, and gives focus back on closing`, async ({
    page,
  }) => {
    const { list } = await open(page, "/people/drivers/d1", from);
    const opener = page.getByRole("button", { name: /^Offset/ });
    await opener.click();
    const note = page.getByLabel("Note");
    await note.fill("Agreed on");
    await page.setViewportSize(to);
    await expect(page.locator("nav")).toHaveCSS("width", to === DESKTOP ? "88px" : "1023px");
    await expect(note).toBeFocused();
    await page.keyboard.type(" Friday");
    await expect(note).toHaveValue("Agreed on Friday");
    // Nothing behind the sheet, the newly drawn list included, is reachable.
    await expect(list).toHaveCount(0);

    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(list).toHaveCount(to === DESKTOP ? 1 : 0);
    await expect(opener).toBeFocused();
  });
}

test("narrowing keeps a half-filled form opened from the list, though the list itself is hidden", async ({
  page,
}) => {
  const { list } = await open(page, "/people/drivers/d1", DESKTOP);
  await list.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Add a driver" }).click();
  const field = page.getByLabel("Name");
  await field.fill("Nimal");
  await page.setViewportSize(PHONE);
  await expect(page.locator("nav")).toHaveCSS("width", "360px");
  await expect(field).toHaveValue("Nimal");
  await expect(field).toBeFocused();
});

for (const { sheet, openSheet } of [
  { sheet: "the Add chooser", openSheet: [] },
  { sheet: "a form opened from it", openSheet: ["Add a driver"] },
]) {
  test(`closing ${sheet} after narrowing puts focus on the detail, not the hidden list`, async ({
    page,
  }) => {
    const { list } = await open(page, "/people/drivers/d1", DESKTOP);
    await list.getByRole("button", { name: "Add", exact: true }).click();
    for (const name of openSheet) await page.getByRole("button", { name }).click();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await page.setViewportSize(PHONE);
    await expect(page.locator("nav")).toHaveCSS("width", "360px");
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Back" })).toBeFocused();
  });
}

test("narrowing from a list row leaves focus on the detail, so Tab goes to its own controls", async ({
  page,
}) => {
  const { list } = await open(page, "/people", DESKTOP);
  await list.getByRole("button", { name: /Driver 3/ }).click();
  await expect(page).toHaveURL(/d3$/);
  await page.setViewportSize(PHONE);
  await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Back" })).toBeFocused();
});

test("the driver statement keeps the whole width, and its Back returns to the driver beside the list", async ({
  page,
}) => {
  const { list, detail } = await open(page, "/people/drivers/d1/statement", DESKTOP);
  await expect(page.getByRole("button", { name: "Print" })).toBeVisible();
  await expect(list).toHaveCount(0);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(detail.getByRole("heading", { name: "Driver 1" })).toBeVisible();
  await expect(list).toBeVisible();
});
