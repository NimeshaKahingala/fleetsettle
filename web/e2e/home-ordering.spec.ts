import { addDays, businessToday } from "@fleetsettle/shared";
import { expect, test, type Page } from "@playwright/test";
import {
  TWO_CONFIRM_ALLS,
  TWO_EARLIER_DAYS,
  earlierDay,
  everyOtherDay,
  lease,
  openRecordableHome,
} from "./support/homeWorkload.js";
import { ME_OPERATE, SESSION_OPERATE, mockJson } from "./support/mocks.js";

/**
 * F-10.4/F-10.1/F-4.1/F-2.2/F-2.7/F-10.1 — the Home screen aggregates seven
 * flows into a stated priority order (`user-flows.md` §7): failed messages,
 * expired paperwork, today's card, earlier unconfirmed days, rent due,
 * expired deposit holds, trips in progress — things silently getting worse
 * before things merely waiting (`user-flows.md:1105`). `HomeScreen.test.tsx`
 * already covers every section in isolation; none of those tests renders
 * more than one section at once, so nothing asserts their *relative* order.
 * This is that assertion, at the golden 360×640 viewport.
 *
 * Item 1, failed messages (F-10.4), is deliberately absent below —
 * `HomeScreen.tsx`'s own comment: "P14 is blocked and has no read endpoint."
 * There is nothing to mock or assert until that flow exists.
 */
test("F-4.1/F-2.2/F-2.7/F-10.1: Home's sections render in the spec's stated priority order", async ({
  page,
}) => {
  await mockJson(page, "**/api/me", 200, ME_OPERATE);
  await mockJson(page, "**/api/session", 200, SESSION_OPERATE);

  await mockJson(page, "**/api/home/paperwork-warnings", 200, [
    {
      subjectType: "vehicle",
      subjectId: "v1",
      subjectLabel: "CAB-1234",
      docType: "insurance",
      expiryDate: "2026-07-20",
      isExpired: true,
    },
  ]);
  await mockJson(page, "**/api/daily-lease", 200, [
    {
      id: "dl1",
      vehicleId: "v1",
      vehicleRegistration: "CAB-1111",
      vehicleType: "Bus",
      driverId: "d1",
      driverName: "TodayDriver",
      dailyLeaseAmountMinor: "500000",
    },
  ]);
  await mockJson(page, "**/api/day-record", 200, [
    {
      id: "dr1",
      dailyLeaseId: "dl2",
      vehicleId: "v2",
      vehicleRegistration: "CAB-2222",
      driverId: "d2",
      driverName: "EarlierDriver",
      businessDate: "2026-08-15",
      expectedMinor: "500000",
    },
  ]);
  await mockJson(page, "**/api/reports/receivables", 200, [
    {
      partyType: "customer",
      partyId: "c1",
      partyName: "Perera Tours",
      outstandingMinor: "1500000",
      oldestDueOn: "2026-07-01",
    },
  ]);
  await mockJson(page, "**/api/home/deposit-releases", 200, [
    {
      depositId: "dep1",
      partyType: "customer",
      partyId: "c1",
      partyName: "Perera Tours",
      holdReleaseDate: "2026-07-01",
      heldMinor: "5000000",
    },
  ]);
  await mockJson(page, "**/api/trip", 200, [
    {
      id: "t1",
      vehicleId: "v3",
      vehicleRegistration: "CAB-9999",
      customerId: "c1",
      customerName: "Perera Tours",
      driverId: null,
      driverName: null,
      startDate: "2026-08-01",
      endDate: "2026-08-03",
      destination: "Kandy",
    },
  ]);
  // Every `ConfirmDayCard`/`ConfirmWeekGroupCard` rendered below also fires
  // its own two reads: the day itself (never confirmed yet, in this fixture)
  // and its lease's current rate.
  await mockJson(page, "**/api/day-record/**", 404, {
    code: "NOT_FOUND",
    error: "not yet confirmed",
    requestId: "req-1",
  });
  await mockJson(page, "**/api/daily-lease/**", 200, {
    id: "dl",
    vehicleId: "v1",
    driverId: "d1",
    patternType: "every_day",
    patternWeekdays: null,
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    dailyLeaseAmountMinor: "500000",
  });

  await page.goto("/");

  const paperwork = page.getByText("Paperwork expired", { exact: true });
  const todayCard = page.getByText("Expected from TodayDriver", { exact: true });
  const earlierDays = page.getByText("Earlier days · 1", { exact: true });
  const rentDue = page.getByText("Rent due · 1", { exact: true });
  const deposits = page.getByText("Deposits to release · 1", { exact: true });
  const trips = page.getByText("Trips in progress · 1", { exact: true });

  await expect(paperwork).toBeVisible();
  await expect(todayCard).toBeVisible();
  await expect(earlierDays).toBeVisible();
  await expect(rentDue).toBeVisible();
  await expect(deposits).toBeVisible();
  await expect(trips).toBeVisible();

  // Single-column at 360×640 (the `lg:` two-column split never engages), so
  // top-to-bottom `y` is the real reading order a person scans in.
  const tops = await Promise.all(
    [paperwork, todayCard, earlierDays, rentDue, deposits, trips].map(async (locator) => {
      const box = await locator.boundingBox();
      if (!box) throw new Error("expected section marker to have a bounding box");
      return box.y;
    }),
  );
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
});

/**
 * M-50 (GAP-253): recording a day moves nothing, so a second click on the same
 * spot cannot record another driver's. Only a real layout can show it.
 */
const WRITES = /^(Paid in full|Something else|Didn't run|Confirm all)/;

interface Spot {
  /** The button's words and the first line of the card it is on. */
  name: string;
  y: number;
}

/** Every button that writes money, and where it is. */
const writeButtons = (page: Page): Promise<Spot[]> =>
  page.locator("header + div button").evaluateAll(
    (buttons, source) =>
      buttons
        .filter((button) => new RegExp(source).test(button.textContent ?? ""))
        .map((button) => ({
          name: `${button.textContent ?? ""} | ${button.closest(".rounded-md.border")?.querySelector("p")?.textContent ?? ""}`,
          y: button.getBoundingClientRect().y,
        })),
    WRITES.source,
  );

/**
 * Today's cards show one by one, each once its own day is read, and `nth` is
 * counted anew at every use: until all are there it can name one card and then
 * click another.
 */
const allFourShown = (page: Page) =>
  expect(page.getByRole("button", { name: /^(Paid in full|Confirm all)/ })).toHaveCount(4);

const CLICKS = [
  {
    what: "one earlier day of two drivers",
    work: TWO_EARLIER_DAYS,
    button: "Paid in full",
    // The two today cards come first.
    nth: 2,
    says: "Earlier days · 1",
  },
  {
    what: '"Confirm all" with two drivers behind',
    work: TWO_CONFIRM_ALLS,
    button: "Confirm all 2 at expected amount",
    nth: 0,
    says: "Earlier days · 2",
  },
  {
    what: "today's first bus of two",
    work: TWO_EARLIER_DAYS,
    button: "Paid in full",
    nth: 0,
    says: "Earlier days · 2",
  },
];

for (const { width, height } of [
  { width: 360, height: 640 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
]) {
  for (const { what, work, button, nth, says } of CLICKS) {
    test(`${what} at ${width.toString()}px: no other money button moves, or lands under the click`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openRecordableHome(page, work);
      await allFourShown(page);
      const tapped = page.getByRole("button", { name: button }).nth(nth);
      await tapped.scrollIntoViewIfNeeded();
      const box = await tapped.boundingBox();
      if (box === null) throw new Error("expected the button to be laid out");
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const before = await writeButtons(page);
      const card = await tapped.evaluate(
        (el) => el.closest(".rounded-md.border")?.querySelector("p")?.textContent ?? "",
      );
      const others = before.filter((spot) => !spot.name.endsWith(card));
      expect(others.length).toBeGreaterThan(0);
      expect(others.length).toBeLessThan(before.length);

      const unmoved = async () => {
        expect(await writeButtons(page)).toEqual(others);
        const under = await page.evaluate(
          ({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.textContent ?? "",
          point,
        );
        expect(under).not.toMatch(WRITES);
      };

      // The card's height on every frame from the tap on, not only once settled.
      await tapped.evaluate((el) => {
        const tappedCard = el.closest(".rounded-md.border")?.parentElement;
        const heights = new Set<number>();
        (window as unknown as { heights: Set<number> }).heights = heights;
        const sample = () => {
          if (tappedCard) heights.add(tappedCard.getBoundingClientRect().height);
          requestAnimationFrame(sample);
        };
        sample();
      });
      await page.mouse.click(point.x, point.y);
      await expect(page.getByText("Not yet saved")).toHaveCount(0);
      await expect(page.getByRole("button", { name: WRITES })).toHaveCount(others.length);
      await unmoved();

      const list = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/day-record");
      await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
      await (await list).finished();
      await expect(page.getByText(says, { exact: true })).toBeVisible();
      await unmoved();
      const heights = await page.evaluate(
        () => (window as unknown as { heights: Set<number> }).heights.size,
      );
      expect(heights).toBe(1);
    });
  }
}

test("a recorded card is gone once the person has left Home and come back", async ({ page }) => {
  await openRecordableHome(page, TWO_CONFIRM_ALLS);
  await page.getByRole("button", { name: "Confirm all 2 at expected amount" }).first().click();
  await expect(page.getByText("2 days recorded")).toBeVisible();
  await page.getByRole("button", { name: "Vehicles" }).click();
  await expect(page.getByRole("heading", { name: "Vehicles", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Home" }).click();
  await expect(page.getByText("Earlier days · 2", { exact: true })).toBeVisible();
  await expect(page.getByText("2 days recorded")).toHaveCount(0);
});

for (const { what, work, button, nth, says } of CLICKS) {
  test(`${what}: Home left and opened again before the answer, and nothing moves when it lands`, async ({
    page,
  }) => {
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await openRecordableHome(page, work, () => held);
    await allFourShown(page);
    const tapped = page.getByRole("button", { name: button }).nth(nth);
    const card = await tapped.evaluate(
      (el) => el.closest(".rounded-md.border")?.querySelector("p")?.textContent ?? "",
    );
    await tapped.click();
    await expect(page.getByText("Not yet saved")).toBeVisible();
    await page.getByRole("button", { name: "Vehicles" }).click();
    await expect(page.getByRole("heading", { name: "Vehicles", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Home" }).click();

    await expect(page.getByText("Not yet saved")).toHaveCount(1);
    await expect(page.getByText("Expected from Kamal Fernando").first()).toBeVisible();
    const before = await writeButtons(page);
    expect(before.length).toBeGreaterThan(0);
    expect(before.filter((spot) => spot.name.endsWith(card))).toEqual([]);

    answer();
    await expect(page.getByText("Not yet saved")).toHaveCount(0);
    await expect(page.getByText(says, { exact: true })).toBeVisible();
    expect(await writeButtons(page)).toEqual(before);
  });
}

for (const width of [320, 360]) {
  for (const days of [3, 4, 9, 15]) {
    test(`"Confirm all" of ${days.toString()} alternate days at ${width.toString()}px: the recorded card is no taller`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 640 });
      await openRecordableHome(page, everyOtherDay(days));
      await expect(page.getByText("Confirm all 2 at expected amount")).toBeVisible();
      const [, ...others] = await writeButtons(page);
      await page
        .getByRole("button", { name: /^Confirm all/ })
        .first()
        .click();
      await expect(page.getByText(`${days.toString()} days recorded`)).toBeVisible();
      expect(await writeButtons(page)).toEqual(others);
    });
  }
}

/** Two minutes either side of the start of the real business day in Colombo, 18:30Z the day before. */
const midnight = Date.parse(`${addDays(businessToday(), -1)}T18:30:00Z`);
const BEFORE = new Date(midnight - 120_000);
const AFTER = new Date(midnight + 120_000);
// Home is opened yesterday, so an `earlierDay` one day ago is the day on its today's cards.

const LONG_NAME = "Kankanamalage Don Sunil Jayasinghe Wickramasinghe Arachchige";

const refresh = async (page: Page) => {
  const list = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/day-record");
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await (await list).finished();
};

/**
 * On every frame from now on: where the marked elements are, and any money
 * button at the point that was clicked.
 */
const watch = (page: Page, point: { x: number; y: number }, marked: string[]) =>
  page.evaluate(
    ({ point, marked, source }) => {
      const seen = new Set<string>();
      (window as unknown as { seen: Set<string> }).seen = seen;
      const elements = marked.map((text) =>
        [...document.querySelectorAll("header + div .rounded-md.border")].find((card) =>
          (card.textContent ?? "").includes(text),
        ),
      );
      const sample = () => {
        elements.forEach((el, i) => {
          const at = el?.getBoundingClientRect();
          seen.add(
            `${marked[i] ?? ""}: ${at ? `${at.y.toString()}+${at.height.toString()}` : "?"}`,
          );
        });
        const under = document.elementFromPoint(point.x, point.y)?.closest("button");
        if (under && new RegExp(source).test(under.textContent ?? "")) {
          seen.add(`under the click: ${under.textContent ?? ""}`);
        }
        requestAnimationFrame(sample);
      };
      sample();
    },
    { point, marked, source: WRITES.source },
  );
const seen = (page: Page) =>
  page.evaluate(() => [...(window as unknown as { seen: Set<string> }).seen]);

const centre = async (page: Page, name: string, nth: number) => {
  const button = page.getByRole("button", { name }).nth(nth);
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  if (box === null) throw new Error("expected the button to be laid out");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

function heldAnswer() {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    wait: () => held,
    answer: () => {
      release();
    },
  };
}

for (const { width, height } of [
  { width: 360, height: 640 },
  { width: 1280, height: 800 },
]) {
  test(`an earlier day unanswered across midnight at ${width.toString()}px: one write, nothing covers it, it settles in place`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.clock.install({ time: BEFORE });
    const { wait, answer } = heldAnswer();
    const home = await openRecordableHome(
      page,
      { earlier: [earlierDay(1, 2, "Nimal Silva"), earlierDay(2, 2, "Kamal Fernando")] },
      wait,
    );
    await expect(page.getByRole("button", { name: "Didn't run" })).toHaveCount(2);
    const point = await centre(page, "Didn't run", 0);
    await page.mouse.click(point.x, point.y);
    await page.getByRole("button", { name: "Breakdown" }).click();
    await expect(page.getByText("Not yet saved")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await watch(page, point, ["NB-1001", "NB-1002"]);

    await page.clock.setFixedTime(AFTER);
    home.arrive(earlierDay(1, 1, "Nimal Silva"));
    await refresh(page);
    await expect(page.getByText("Earlier days · 3", { exact: true })).toBeVisible();
    await expect(page.getByText("Not yet saved")).toHaveCount(1);
    await expect(page.getByRole("button", { name: /^Confirm all/ })).toHaveCount(0);

    answer();
    await expect(page.getByText("Not yet saved")).toHaveCount(0);
    await refresh(page);
    await expect(page.getByText("Earlier days · 2", { exact: true })).toBeVisible();
    await expect(page.getByText("Didn't run", { exact: true }).first()).toBeVisible();
    // One place and height each, and no money button under the click, on every frame.
    expect(await seen(page)).toHaveLength(2);
    expect(home.writes).toEqual([`dl1 ${addDays(businessToday(), -2)} did_not_run`]);
  });

  test(`today's card unanswered across midnight at ${width.toString()}px: one write, nothing covers it, it settles in place`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.clock.install({ time: BEFORE });
    const { wait, answer } = heldAnswer();
    const home = await openRecordableHome(
      page,
      {
        today: [lease(1, "Nimal Silva"), lease(2, "Kamal Fernando")],
        earlier: [earlierDay(1, 4, "Nimal Silva"), earlierDay(1, 3, "Nimal Silva")],
      },
      wait,
    );
    const all = page.getByRole("button", { name: "Confirm all 2 at expected amount" });
    await expect(all).toBeVisible();
    await expect(page.getByRole("button", { name: "Didn't run" })).toHaveCount(2);
    const point = await centre(page, "Didn't run", 0);
    await page.mouse.click(point.x, point.y);
    await page.getByRole("button", { name: "Breakdown" }).click();
    await expect(page.getByText("Not yet saved")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await watch(page, point, ["NB-1001 · ", "2 days waiting"]);

    await page.clock.setFixedTime(AFTER);
    home.arrive(earlierDay(1, 1, "Nimal Silva"), earlierDay(2, 1, "Kamal Fernando"));
    await refresh(page);
    // Three waiting days here, and the fourth on its own card above.
    await expect(page.getByText("Earlier days · 3", { exact: true })).toBeVisible();
    await expect(page.getByText("Not yet saved")).toHaveCount(1);
    await expect(page.getByText(/has to be saved first$/)).toBeVisible();
    await expect(page.getByRole("button", { name: /^Confirm all/ })).toHaveCount(0);
    // Both buses' new day can be recorded, and bus 2's day before.
    await expect(page.getByRole("button", { name: "Paid in full" })).toHaveCount(3);

    answer();
    await expect(page.getByText("Not yet saved")).toHaveCount(0);
    await refresh(page);
    await expect(all).toBeVisible();
    await expect(page.getByText("Earlier days · 3", { exact: true })).toBeVisible();
    expect(await seen(page)).toHaveLength(2);
    expect(home.writes).toEqual([`dl1 ${addDays(businessToday(), -1)} did_not_run`]);
  });
}

for (const width of [320, 360]) {
  for (const { what, name } of [
    { what: "short names", name: "Al" },
    { what: "60-character names", name: LONG_NAME },
  ]) {
    test(`the first click after midnight at ${width.toString()}px, three buses, ${what}: nothing moves while the new day is read`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 640 });
      await page.clock.install({ time: BEFORE });
      await openRecordableHome(page, {
        today: [lease(1, name), lease(2, name), lease(3, name)],
        earlier: [1, 2].flatMap((n) => [earlierDay(n, 3, name), earlierDay(n, 2, name)]),
      });
      await expect(page.getByText(`Expected from ${name}`)).toHaveCount(3);
      const { wait, answer } = heldAnswer();
      await page.route(`**/api/day-record/*/${businessToday()}`, async (route) => {
        await wait();
        await route.fallback();
      });
      await page.clock.setFixedTime(AFTER);
      const point = await centre(page, "Confirm all 2 at expected amount", 0);
      await watch(page, point, [`NB-1002 · ${name}2 days waiting`]);
      const own = "under the click: Confirm all 2 at expected amount";
      await page.mouse.click(point.x, point.y);
      await expect(page.getByText("2 days recorded")).toBeVisible();
      // Today's three places are blank until the new day is read.
      await expect(page.getByRole("button", { name: "Paid in full" })).toHaveCount(0);
      answer();
      await expect(page.getByRole("button", { name: "Paid in full" })).toHaveCount(3);
      expect((await seen(page)).filter((line) => line !== own)).toHaveLength(1);
      const under = await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.textContent ?? "",
        point,
      );
      expect(under).not.toMatch(WRITES);
    });
  }
}
