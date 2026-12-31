import { expect, test, type Locator, type Page } from "@playwright/test";
import { lease, openHomeWith } from "./support/homeWorkload.js";
import { SESSION_OPERATE, expectNoHorizontalScrollAt360And320, mockJson } from "./support/mocks.js";

/** GAP-347 (M-61): signing out, or changing business, while entries wait for a connection. */

const VEHICLE = {
  id: "v1",
  registration: "NC-1234",
  vehicleType: "bus",
  lifecycle: "active",
  serviceIntervalKm: null,
  arrangement: "B",
};
const SELECTED = "fleetsettle.selectedBusinessId";

/** Home, for somebody in two businesses with the first one open. Returns the business each cost was sent to. */
async function openHome(page: Page) {
  const sentTo: (string | undefined)[] = [];
  await openHomeWith(page, { today: [lease(1, "Nimal Silva")] });
  await mockJson(page, "**/api/vehicle", 200, [
    VEHICLE,
    { ...VEHICLE, id: "v2", registration: "CAR-5678" },
  ]);
  await mockJson(page, "**/api/session", 200, {
    ...SESSION_OPERATE,
    businesses: [
      ...SESSION_OPERATE.businesses,
      { businessId: "b2", name: "Second Fleet", role: "owner_manager" },
    ],
  });
  await page.route("**/api/expense", (route) => {
    sentTo.push(route.request().headers()["x-business-id"]);
    return route.fulfill({ status: 201, json: { id: `e${sentTo.length.toString()}` } });
  });
  await page.evaluate((key) => localStorage.setItem(key, "b1"), SELECTED);
  await page.reload();
  await expect(page.getByRole("button", { name: "Paid in full" })).toBeVisible();
  return sentTo;
}

const fuel = (page: Page) => page.getByRole("dialog", { name: "Log a fuel fill" });

async function openFuel(page: Page) {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: /^Fuel/ }).click();
  await expect(fuel(page)).toBeVisible();
}

async function closeSheet(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

async function enterFive(page: Page) {
  await fuel(page)
    .getByRole("button", { name: /^Enter amount/ })
    .click();
  await page.getByRole("button", { name: "5", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).last().click();
}

async function saveTwoOffline(page: Page) {
  for (const last of [false, true]) {
    await openFuel(page);
    await enterFive(page);
    await page.context().setOffline(true);
    await fuel(page).getByRole("button", { name: "Log fuel fill" }).click();
    await expect(fuel(page).getByText(/waiting for a connection/)).toContainText(
      last ? "Your last 2 entries" : "Your last entry",
    );
    await closeSheet(page);
  }
}

/**
 * Chromium drops the pretended lost connection for a moment as a page goes.
 * The entry would sometimes be sent then, and be in doubt, not unsent.
 */
async function holdBackOnlineWhileGoing(page: Page) {
  await page.addInitScript(() => {
    let going = false;
    window.addEventListener("beforeunload", () => {
      going = true;
    });
    window.addEventListener("online", (event) => {
      if (going) event.stopImmediatePropagation();
    });
  });
}

async function openSignOut(page: Page) {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  const sheet = page.getByRole("dialog", { name: "Sign out?" });
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Long enough for anything that is going to be sent to have been. */
const settle = (page: Page) => page.waitForTimeout(700);

/** The two buttons, once the sheet has stopped moving: big enough, and apart. */
async function expectApart(page: Page, stay: Locator, leave: Locator) {
  await page.waitForTimeout(600);
  const [first, second] = [await stay.boundingBox(), await leave.boundingBox()];
  if (first === null || second === null) throw new Error("a button is not drawn");
  for (const { width, height } of [first, second]) {
    expect(width).toBeGreaterThanOrEqual(44);
    expect(height).toBeGreaterThanOrEqual(44);
  }
  expect(second.y - (first.y + first.height)).toBeGreaterThanOrEqual(16);
  expect(second.y + second.height).toBeLessThanOrEqual(640);
}

test("sign out with two waiting: staying keeps them, and they are sent", async ({ page }) => {
  const sentTo = await openHome(page);
  await saveTwoOffline(page);
  const sheet = await openSignOut(page);
  await expect(sheet).toContainText("2 entries are waiting for a connection:");
  await expect(sheet.getByRole("listitem")).toHaveText(["Fuel fill (2)"]);
  await expect(sheet).toContainText("Signing out discards them. They will not be recorded.");
  const stay = sheet.getByRole("button", { name: "Stay signed in" });
  await expectApart(page, stay, sheet.getByRole("button", { name: /^Sign out and discard 2/ }));
  await page.screenshot({ path: test.info().outputPath("sign-out.png") });
  await expectNoHorizontalScrollAt360And320(page);
  await stay.click();
  await expect(sheet).toBeHidden();
  await page.context().setOffline(false);
  await expect.poll(() => sentTo).toEqual(["b1", "b1"]);
});

test("sign out with two waiting, and leave: neither is ever sent, and nothing more is said", async ({
  page,
}) => {
  const sentTo = await openHome(page);
  await saveTwoOffline(page);
  const sheet = await openSignOut(page);
  await sheet.getByRole("button", { name: "Sign out and discard 2 entries" }).click();
  await page.context().setOffline(false);
  await settle(page);
  await page.goto("/");
  await expect(page.getByText("Choose a business")).toBeVisible();
  await page.getByRole("button", { name: /Test Fleet/ }).click();
  await expect(page.getByRole("button", { name: "Paid in full" })).toBeVisible();
  await settle(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sentTo).toEqual([]);
});

test("change business with two waiting: asked first; staying keeps them, leaving does not", async ({
  page,
}) => {
  const sentTo = await openHome(page);
  await saveTwoOffline(page);
  await page.getByRole("button", { name: /Test Fleet/ }).click();
  const businesses = page.getByRole("dialog", { name: "Businesses" });
  const sheet = page.getByRole("dialog", { name: "Change business?" });
  await businesses.getByRole("button", { name: /Second Fleet/ }).click();
  await expect(sheet).toContainText("2 entries are waiting for a connection:");
  const leave = sheet.getByRole("button", { name: "Change and discard 2 entries" });
  const stay = sheet.getByRole("button", { name: "Stay in this business" });
  await expectApart(page, stay, leave);
  await page.screenshot({ path: test.info().outputPath("change-business.png") });
  await stay.click();
  await expect(sheet).toBeHidden();
  expect(await page.evaluate((key) => localStorage.getItem(key), SELECTED)).toBe("b1");

  await businesses.getByRole("button", { name: /Second Fleet/ }).click();
  const reloaded = page.waitForEvent("load");
  await leave.click();
  await reloaded;
  await page.context().setOffline(false);
  await settle(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Second Fleet/ })).toBeVisible();
  await settle(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sentTo).toEqual([]);
});

test("the page lost with one waiting: said at the next start, once, over a Home that has not moved", async ({
  page,
}) => {
  await holdBackOnlineWhileGoing(page);
  const sentTo = await openHome(page);
  await openFuel(page);
  await enterFive(page);
  await page.context().setOffline(true);
  await fuel(page).getByRole("button", { name: "Log fuel fill" }).click();
  await closeSheet(page);
  // The page goes, as it does when signing in again.
  await page.reload();
  const notice = page.getByRole("dialog", { name: "1 entry was not saved" });
  await expect(notice).toContainText("Fuel fill");
  await page.waitForTimeout(600);
  await page.screenshot({ path: test.info().outputPath("not-saved.png") });
  await expectNoHorizontalScrollAt360And320(page);
  await notice.getByRole("button", { name: "I've read this" }).click();
  await expect(notice).toBeHidden();
  await page.context().setOffline(false);
  await page.reload();
  await expect(page.getByRole("button", { name: "Paid in full" })).toBeVisible();
  await settle(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sentTo).toEqual([]);
});

test("GAP-364 (b): another tab changes business: a waiting entry still goes to its own", async ({
  page,
}) => {
  const sentTo = await openHome(page);
  await saveTwoOffline(page);
  await page.evaluate((key) => localStorage.setItem(key, "b2"), SELECTED);
  await page.context().setOffline(false);
  await expect.poll(() => sentTo).toEqual(["b1", "b1"]);
});

test("the fuel sheet has its vehicle at every opening, and keeps one chosen there", async ({
  page,
}) => {
  await openHome(page);
  const first = fuel(page).getByRole("button", { name: "Vehicle: NC-1234" });
  const chosen = fuel(page).getByRole("button", { name: "Vehicle: CAR-5678" });
  await openFuel(page);
  await expect(first).toBeVisible();
  await closeSheet(page);
  await openFuel(page);
  await first.click();
  await page.getByRole("button", { name: "CAR-5678", exact: true }).click();
  await enterFive(page);
  await expect(chosen).toBeVisible();
  await expect(fuel(page).getByRole("button", { name: "Log fuel fill" })).toBeEnabled();
  await closeSheet(page);
  await openFuel(page);
  await expect(first).toBeVisible();
});

/** Every POST of a cost is lost on the way back, as when the connection drops before the answer. */
async function loseAnswers(page: Page) {
  const sent: unknown[] = [];
  await page.route("**/api/expense", (route) => {
    sent.push(route.request().postDataJSON());
    return route.abort("connectionreset");
  });
  return sent;
}

test("unanswered, then held in the same opening: one entry that may be saved, in every place", async ({
  page,
}) => {
  await holdBackOnlineWhileGoing(page);
  await openHome(page);
  const sent = await loseAnswers(page);
  await openFuel(page);
  await enterFive(page);
  const save = fuel(page).getByRole("button", { name: "Log fuel fill" });
  await save.click();
  await expect(fuel(page).getByText(/this may have been saved/)).toBeVisible();
  await page.context().setOffline(true);
  await save.click();
  await expect(save).toBeDisabled();
  await closeSheet(page);

  const signOut = await openSignOut(page);
  await expect(signOut).toContainText("1 entry was sent, but the server didn't answer:");
  await expect(signOut).toContainText("leaves it unknown whether it was saved.");
  await expect(signOut).not.toContainText("will not be recorded");
  const stay = signOut.getByRole("button", { name: "Stay signed in" });
  await expectApart(page, stay, signOut.getByRole("button", { name: "Sign out", exact: true }));
  await page.screenshot({ path: test.info().outputPath("in-doubt-sign-out.png") });
  await stay.click();
  await expect(signOut).toBeHidden();

  await page.reload();
  const notice = page.getByRole("dialog", { name: "1 entry may not have been saved" });
  await expect(notice.getByRole("listitem")).toHaveText(["Fuel fill"]);
  await expect(notice).not.toContainText("Not recorded");
  expect(sent).toHaveLength(1);
});

const DOUBT = "The server didn't answer, so this may have been saved.";
const HELD = `${DOUBT} It is waiting for a connection to be tried again. Keep the app open until then.`;

test("unanswered, held, then refused with the sheet closed: the same", async ({ page }) => {
  await openHome(page);
  await loseAnswers(page);
  await openFuel(page);
  await enterFive(page);
  const save = fuel(page).getByRole("button", { name: "Log fuel fill" });
  await save.click();
  await expect(fuel(page).getByText(/this may have been saved/)).toBeVisible();
  await page.context().setOffline(true);
  await save.click();
  await closeSheet(page);
  await mockJson(page, "**/api/expense", 401, {
    code: "INVALID_TOKEN",
    error: "Invalid token",
    requestId: "r1",
  });
  const refused = page.waitForResponse("**/api/expense");
  await page.context().setOffline(false);
  await refused;
  await settle(page);
  await page.reload();
  const notice = page.getByRole("dialog", { name: "1 entry may not have been saved" });
  await expect(notice.getByRole("listitem")).toHaveText(["Fuel fill"]);
  await expect(notice).not.toContainText("Not recorded");
});

test("unanswered, held, then refused and opened again: one line about one entry", async ({
  page,
}) => {
  await openHome(page);
  await loseAnswers(page);
  await openFuel(page);
  await enterFive(page);
  const save = fuel(page).getByRole("button", { name: "Log fuel fill" });
  await save.click();
  await expect(fuel(page).getByText(/this may have been saved/)).toBeVisible();
  await page.context().setOffline(true);
  await save.click();
  await expect(fuel(page).getByRole("status")).toHaveText(`About your last entry: ${HELD}`);
  await closeSheet(page);
  await openFuel(page);
  await expect(fuel(page).getByRole("status")).toHaveText(`About an earlier entry: ${HELD}`);
  await expectNoHorizontalScrollAt360And320(page);
  await closeSheet(page);
  await mockJson(page, "**/api/expense", 401, {
    code: "INVALID_TOKEN",
    error: "Invalid token",
    requestId: "r1",
  });
  const refused = page.waitForResponse("**/api/expense");
  await page.context().setOffline(false);
  await refused;
  await settle(page);
  // Opened again with the page still there: the same one entry, in the same doubt.
  await openFuel(page);
  await expect(fuel(page).getByRole("status")).toHaveText(
    `About an earlier entry: ${DOUBT} Check what is recorded before saving it again.`,
  );
  await page.setViewportSize({ width: 360, height: 640 });
  await page.screenshot({ path: test.info().outputPath("in-doubt-reopened.png") });
  await closeSheet(page);
  // Said and read: it is not said again.
  await page.reload();
  await expect(page.getByRole("button", { name: "Paid in full" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a note that cannot be read does not stop the app", async ({ page }) => {
  await openHome(page);
  const note = { id: "n", userId: "u1", businessName: { x: 1 }, notSaved: ["fuel"], inDoubt: [] };
  for (const stored of [[note], [{ ...note, businessName: null, notSaved: ["__proto__"] }]]) {
    await page.evaluate(
      (value) => localStorage.setItem("fleetsettle.lostEntries", value),
      JSON.stringify(stored),
    );
    await page.reload();
    await expect(page.getByText("NB-1001", { exact: false }).first()).toBeVisible();
    await expect(page.getByText("Something went wrong")).toHaveCount(0);
  }
  await expect(page.getByRole("dialog", { name: "1 entry was not saved" })).toContainText(
    "Other change",
  );
});

test("one business, a second created while an entry is unanswered: staying stays in it", async ({
  page,
}) => {
  const businesses = [...SESSION_OPERATE.businesses];
  await openHomeWith(page, { today: [lease(1, "Nimal Silva")] });
  await mockJson(page, "**/api/vehicle", 200, [VEHICLE]);
  await page.route("**/api/session", (route) =>
    route.fulfill({ json: { ...SESSION_OPERATE, businesses } }),
  );
  await page.route("**/api/expense", () => new Promise<void>(() => undefined));
  await page.route("**/api/business", (route) => {
    businesses.push({ businessId: "b2", name: "Second Fleet", role: "owner_manager" });
    return route.fulfill({
      status: 201,
      json: { kind: "created", id: "b2", name: "Second Fleet" },
    });
  });
  await openFuel(page);
  await enterFive(page);
  await fuel(page).getByRole("button", { name: "Log fuel fill" }).click();
  await closeSheet(page);
  await page.getByRole("button", { name: /Test Fleet/ }).click();
  await page.getByRole("button", { name: "Create a business" }).click();
  await page.getByLabel("Business name").fill("Second Fleet");
  await page.getByRole("button", { name: "Create business" }).click();
  const reread = page.waitForResponse("**/api/session");
  await page.getByRole("button", { name: "Stay in this business" }).click();
  await reread;
  await settle(page);
  await expect(page.getByText("Choose a business")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The new one is in the list, and the one already open just closes it.
  await page.getByRole("button", { name: /Test Fleet/ }).click();
  const list = page.getByRole("dialog", { name: "Businesses" });
  await expect(list.getByRole("button", { name: /Second Fleet/ })).toBeVisible();
  await list.getByRole("button", { name: /Test Fleet/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
