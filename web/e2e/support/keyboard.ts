import { expect, type Locator, type Page } from "@playwright/test";

export const WAYS_OUT = ["Escape", "Close"] as const;

export async function press(page: Page, name: string) {
  const button = page.getByRole("button", { name, exact: true });
  await button.focus();
  await page.keyboard.press("Enter");
}

/** Until then a key, or a press outside it, is lost. */
export async function waitUntilTopSheetTakesKeys(page: Page, title: string): Promise<Locator> {
  const sheet = page.getByRole("dialog", { name: title, exact: true });
  await expect(sheet).toBeVisible();
  // The sheet or menu it replaced has finished leaving, and Radix has had a
  // frame to hand Escape over to this one.
  await expect(page.locator('[role="dialog"][data-state="closed"]')).toHaveCount(0);
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  return sheet;
}

export async function closeTopSheet(page: Page, title: string, way: (typeof WAYS_OUT)[number]) {
  const sheet = await waitUntilTopSheetTakesKeys(page, title);
  if (way === "Escape") await page.keyboard.press("Escape");
  else {
    await sheet.getByRole("button", { name: "Close", exact: true }).focus();
    await page.keyboard.press("Enter");
  }
  await expect(sheet).toHaveCount(0);
}
