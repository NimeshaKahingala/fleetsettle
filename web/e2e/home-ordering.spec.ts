import { expect, test, type Page } from "@playwright/test";
import {
  TWO_CONFIRM_ALLS,
  TWO_EARLIER_DAYS,
  everyOtherDay,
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

test("the first click after midnight, on a Home left open, moves no other money button", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-25T18:20:00Z") });
  await openRecordableHome(page, TWO_EARLIER_DAYS);
  await expect(page.getByText("Expected from Kamal Fernando")).toHaveCount(2);
  // 23:50 in Colombo when it opened; a quarter past midnight now.
  await page.clock.setFixedTime(new Date("2026-12-25T18:45:00Z"));
  const tapped = page.getByRole("button", { name: "Paid in full" }).nth(2);
  await tapped.scrollIntoViewIfNeeded();
  const last = async () => (await writeButtons(page)).at(-1)?.y;
  const before = await last();
  await tapped.click();
  await expect(page.getByText("Earlier days · 1", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Paid in full" })).toHaveCount(3);
  expect(await last()).toBe(before);
});
