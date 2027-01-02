import { addDays, businessToday } from "@fleetsettle/shared";
import { expect, test, type Page } from "@playwright/test";
import { earlierDay, openRecordableHome, type HomeWork } from "./support/homeWorkload.js";

/**
 * F-4.6 step 3 (GAP-398): one of several waiting days recorded by itself from
 * the card that confirms them all, and the rest still confirmed in one tap.
 * What only a real layout can show: that no money button moves, or comes under
 * a second tap, and that it fits a phone.
 */
const OPEN = "Record a day by itself";
const waitingFor = (first: number): HomeWork => ({
  earlier: [
    ...Array.from({ length: first }, (_, i) => earlierDay(1, first - i, "Nimal Silva")),
    earlierDay(2, 2, "Kamal Fernando"),
    earlierDay(2, 1, "Kamal Fernando"),
  ],
});
const ago = (days: number) => addDays(businessToday(), -days);

const sheet = (page: Page) => page.getByRole("dialog", { name: OPEN });
const rows = (page: Page) => sheet(page).getByRole("list", { name: "Days" }).getByRole("button");
const opener = (page: Page) => page.getByRole("button", { name: OPEN }).first();

/** Where the second driver's card and its buttons are, and how tall the first one's is. */
const layout = (page: Page) =>
  page.locator("section .rounded-md.border").evaluateAll((cards) =>
    cards.map((card) => {
      const { y, height } = card.getBoundingClientRect();
      const buttons = [...card.querySelectorAll("button")].map((b) => b.getBoundingClientRect().y);
      return { y, height, buttons: card.textContent?.includes("Kamal") === true ? buttons : [] };
    }),
  );

/** Too small to tap, too close together, or wider than the sheet. */
const misfits = (page: Page) =>
  sheet(page).evaluate((dialog) => {
    const boxes = [...dialog.querySelectorAll("button")]
      .map((button) => ({ button, box: button.getBoundingClientRect() }))
      // Not the ones scrolled out of sight.
      .filter(({ button, box }) =>
        button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
      )
      .map(({ box }) => box);
    const small = boxes.filter((box) => box.width < 44 || box.height < 44).length;
    const close = boxes.filter((a, i) =>
      boxes.some(
        (b, j) =>
          j > i &&
          Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom) < 8,
      ),
    ).length;
    const wide = [...dialog.querySelectorAll(":not(.sr-only)")].filter(
      (el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== "visible",
    ).length;
    return { small, close, wide };
  });

async function enter(page: Page, label: string, digits: string): Promise<void> {
  await page.getByText(label, { exact: true }).locator("..").getByRole("button").click();
  const pad = page.getByRole("dialog", { name: label });
  for (const digit of digits) await pad.getByRole("button", { name: digit, exact: true }).click();
  await pad.getByRole("button", { name: "Save" }).click();
  await expect(pad).toHaveCount(0);
}

test('one day of three "Didn\'t run", one paid short, and the last confirmed: each recorded as it was, and nothing on Home moves', async ({
  page,
}) => {
  const home = await openRecordableHome(page, waitingFor(3));
  const sent: unknown[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") sent.push(request.postDataJSON());
  });
  await expect(page.getByText("3 days waiting", { exact: false })).toBeVisible();
  const before = await layout(page);
  expect(before[1]?.buttons).toHaveLength(2);

  await opener(page).click();
  await expect(rows(page)).toHaveCount(3);
  await rows(page).nth(0).click();
  expect(await misfits(page)).toEqual({ small: 0, close: 0, wide: 0 });
  await sheet(page).getByRole("button", { name: "Didn't run" }).click();
  await page.getByRole("button", { name: "Breakdown" }).click();
  await expect(rows(page).nth(0)).toContainText("Didn't run");

  await rows(page).nth(1).click();
  await sheet(page).getByRole("button", { name: "Something else" }).click();
  await enter(page, "Earned today", "1500000");
  await enter(page, "Received today", "1000000");
  await page
    .getByRole("dialog", { name: "Something else" })
    .getByRole("button", { name: "Save" })
    .click();
  await expect(rows(page).nth(1)).toContainText("paid short");
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await expect(sheet(page)).toHaveCount(0);
  expect(await layout(page)).toEqual(before);

  await page.getByRole("button", { name: /^Confirm \d+ \w+ at expected amount$/ }).click();
  await expect(page.getByText("3 days recorded")).toBeVisible();
  const after = await layout(page);
  expect(after).toEqual(before);
  expect(home.writes).toHaveLength(3);
  expect(sent).toEqual([
    expect.objectContaining({ businessDate: ago(3), action: "did_not_run" }),
    expect.objectContaining({
      businessDate: ago(2),
      action: "something_else",
      earnedMinor: "1500000",
      receivedMinor: "1000000",
    }),
    { dates: [ago(1)] },
  ]);
});

test("nine days: no money button until a day is chosen, a double tap records nothing else, and the day's buttons are in view", async ({
  page,
}) => {
  for (const { width, height } of [
    { width: 320, height: 568 },
    { width: 360, height: 640 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize({ width, height });
    const home = await openRecordableHome(page, waitingFor(9));
    await opener(page).click();
    await expect(rows(page)).toHaveCount(9);
    // A second tap as it opens can land on a day, which only chooses it.
    await expect(sheet(page).getByRole("button", { name: "Paid in full" })).toHaveCount(0);
    for (const nth of [8, 4, 1]) {
      await rows(page).nth(nth).dblclick();
      await expect(rows(page).nth(nth)).toHaveAttribute("aria-pressed", "true");
      await expect(sheet(page).getByRole("button", { name: "Didn't run" })).toBeInViewport({
        ratio: 1,
      });
    }
    await rows(page).first().scrollIntoViewIfNeeded();
    expect(await misfits(page)).toEqual({ small: 0, close: 0, wide: 0 });
    expect(home.writes).toEqual([]);
    await sheet(page).getByRole("button", { name: "Paid in full" }).dblclick();
    await expect(rows(page).nth(1)).toContainText("Paid in full");
    await expect(sheet(page)).toBeVisible();
    expect(home.writes).toEqual([`dl1 ${ago(8)} paid_in_full`]);
  }
});

test("by keyboard: a day chosen and answered, the focus never lost, and given back to the card", async ({
  page,
}) => {
  await openRecordableHome(page, waitingFor(3));
  await opener(page).focus();
  await page.keyboard.press("Enter");
  await expect(sheet(page)).toBeVisible();
  await rows(page).nth(2).focus();
  await page.keyboard.press("Space");
  const paid = sheet(page).getByRole("button", { name: "Paid in full" });
  await expect(paid).toHaveAccessibleDescription(/^NB-1001 · .* Expected from Nimal Silva$/);
  await page.keyboard.press("Tab");
  await expect(paid).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(rows(page).nth(2)).toContainText("Paid in full");
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest("[role=dialog]") !== null))
    .toBe(true);
  await page.keyboard.press("Escape");
  await expect(opener(page)).toBeFocused();
});
