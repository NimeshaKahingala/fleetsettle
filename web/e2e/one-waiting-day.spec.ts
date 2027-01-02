import { addDays, businessToday } from "@fleetsettle/shared";
import { expect, test, type Page } from "@playwright/test";
import { goOffline, goOnline } from "./support/connection.js";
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

/** Leaving the app and coming back: Home reads its lists again. */
const comeBack = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
const tops = (page: Page, name: string | RegExp) =>
  page
    .getByRole("button", { name })
    .evaluateAll((all) => all.map((button) => button.getBoundingClientRect().y));
const refusal = (status: number) => ({
  status,
  json: { code: "REFUSED", error: "That month is already closed.", requestId: "r1" },
});

/** The sheet has slid in. */
const atRest = (page: Page) =>
  sheet(page).evaluate(async (dialog) => {
    await Promise.all(dialog.getAnimations().map((animation) => animation.finished));
  });
/** How many days are not wholly in sight when the keyboard reaches them, so that no scrolling shows them either. */
const daysHidden = (page: Page) =>
  rows(page).evaluateAll((all) => {
    const isSeen = (day: HTMLElement) => {
      day.focus();
      const { x, width, top, bottom } = day.getBoundingClientRect();
      return [top + 3, bottom - 3].every((y) =>
        day.contains(document.elementFromPoint(x + width / 2, y)),
      );
    };
    return (all as HTMLElement[]).filter((day) => !isSeen(day)).length;
  });

for (const { width, height } of [
  { width: 320, height: 568 },
  { width: 360, height: 640 },
  { width: 1280, height: 800 },
]) {
  test(`at ${width.toString()}px, a long name, the list old in any words, an answer lost: the chosen day's buttons stay, and every day can be reached`, async ({
    page,
  }) => {
    const where = () => tops(page, /^(Paid in full|Something else|Didn't run)$/);
    const old = (why: string) => sheet(page).getByText(`${why} What is shown was read on`);
    const name = "Wickramasinghe Mudiyanselage Lakshan Priyadarshana Bandara";
    await page.clock.install();
    await page.setViewportSize({ width, height });
    await openRecordableHome(page, {
      earlier: Array.from({ length: 9 }, (_, i) => earlierDay(1, 9 - i, name)),
    });
    await opener(page).click();
    await atRest(page);
    await rows(page).nth(8).click();
    const paid = sheet(page).getByRole("button", { name: "Paid in full" });
    // On the smallest the card does not fit, and the whole sheet scrolls: part of the way.
    await paid.evaluate((button) => {
      const all = button.closest(".overflow-y-auto");
      if (all !== null) all.scrollTop = 10;
    });
    const before = await where();
    expect(before).toHaveLength(3);

    await goOffline(page);
    await comeBack(page);
    await expect(old("No connection.")).toBeInViewport();
    expect(await where()).toEqual(before);
    await goOnline(page);
    // Read again, and not still on its way: coming back asks for nothing that is.
    await expect(sheet(page).getByText(/may have changed/)).toBeHidden();

    await page.route(/\/api\/day-record/, (route) =>
      route.request().method() === "GET" ? route.fulfill(refusal(500)) : route.abort(),
    );
    await comeBack(page);
    await expect
      .poll(
        async () => {
          // A read is tried three times more, each later than the last.
          await page.clock.fastForward(1_000);
          return old("Couldn't refresh.").isVisible();
        },
        { intervals: [50] },
      )
      .toBe(true);
    expect(await where()).toEqual(before);

    await paid.click();
    const reason = sheet(page).getByRole("alert");
    await expect(reason).toHaveText(/may have been saved/);
    await expect(reason).toBeInViewport({ ratio: 1 });
    expect(await where()).toEqual(before);
    expect(await daysHidden(page)).toBe(0);
  });
}

/**
 * As the first day's reason comes, a tap on the second and then on "Paid in
 * full". In the page, so that the first is within the half second whatever the
 * machine is doing. True if there was a "Paid in full" to tap.
 */
const answerSecondDayAsReasonComes = (page: Page) =>
  sheet(page).evaluate(async (dialog) => {
    const frame = () => new Promise(requestAnimationFrame);
    const tap = (button: Element | undefined) =>
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
    while (dialog.querySelector("[role=alert]") === null) await frame();
    await new Promise((resolve) => setTimeout(resolve, 200));
    tap(dialog.querySelectorAll("li button")[1]);
    await frame();
    const buttons = [...dialog.querySelectorAll("button")];
    const paid = buttons.find(
      // Not the unseen cards that keep the room.
      (button) => button.textContent === "Paid in full" && button.closest("[aria-hidden]") === null,
    );
    return tap(paid) ?? false;
  });

test("at 320px no button of Home or of an open sheet moves when the list changes by itself, or a day is refused", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const two = (n: number, driver: string) => [earlierDay(n, 3, driver), earlierDay(n, 2, driver)];
  const earlier = [...two(1, "Nimal Silva"), ...two(2, "Kamal Fernando"), ...two(3, "Sunil Jay")];
  await openRecordableHome(page, { earlier });
  let list = earlier;
  await page.route("**/api/day-record", (route) => route.fulfill({ json: list }));
  // From the heading, since reaching the third card scrolls the page.
  const onHome = async (name: string | RegExp) => {
    const heading = await page.getByRole("heading", { name: /^Earlier days/ }).boundingBox();
    return (await tops(page, name)).map((y) => y - (heading?.y ?? 0));
  };
  await expect(page.getByText("Earlier days · 6")).toBeVisible();
  const before = [await onHome(OPEN), await onHome(/^Confirm/)];
  expect(before.flat()).toHaveLength(6);

  // The first driver's older day, recorded on another phone.
  list = earlier.slice(1);
  await comeBack(page);
  await expect(page.getByText("Earlier days · 5")).toBeVisible();
  expect([await onHome(OPEN), await onHome(/^Confirm/)]).toEqual(before);

  await page.getByRole("button", { name: OPEN }).nth(2).click();
  await rows(page).nth(0).click();
  await expect(sheet(page).getByRole("button", { name: "Paid in full" })).toBeVisible();
  await atRest(page);
  const inSheet = await tops(page, "Paid in full");
  list = [earlierDay(4, 9, "Ravi Perera"), ...list];
  await comeBack(page);
  await expect(page.getByText("Earlier days · 6")).toBeAttached();
  expect(await tops(page, "Paid in full")).toEqual(inSheet);

  const sent: unknown[] = [];
  await page.route("**/api/day-record/confirm", (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill(refusal(409));
  });
  const answered = answerSecondDayAsReasonComes(page);
  await sheet(page).getByRole("button", { name: "Paid in full" }).click();
  // Never the first day again: the second, or none and nothing to tap.
  expect(await answered).toBe(false);
  await expect(sheet(page).getByText("Choose a day from the list.")).toBeVisible();
  expect(sent).toEqual([expect.objectContaining({ businessDate: ago(3) })]);
  // Choosing another day moves none, so that a second tap is on the same one.
  const days = () => rows(page).evaluateAll((all) => all.map((el) => el.getBoundingClientRect().y));
  const choose = (nth: number) =>
    expect(async () => {
      await rows(page).nth(nth).dblclick();
      await expect(rows(page).nth(nth)).toHaveAttribute("aria-pressed", "true", { timeout: 100 });
    }).toPass();
  await choose(0);
  await rows(page).nth(1).scrollIntoViewIfNeeded();
  const daysWere = await days();
  await choose(1);
  expect(await days()).toEqual(daysWere);
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByText(/was not saved\. Open it to see why\.$/)).toBeVisible();
  expect((await onHome(OPEN)).slice(0, 3)).toEqual(before[0]);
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
