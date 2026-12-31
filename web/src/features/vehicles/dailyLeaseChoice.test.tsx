import { asBusinessDate } from "@fleetsettle/shared";
import type { DriverResponse, VehicleDailyLeaseHistoryRow } from "@fleetsettle/shared/schemas";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { dailyLeaseRow } from "../../test/dailyLeases.js";
import { chooseAction } from "../../test/entityActions.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { BusinessClock } from "../../lib/useBusinessToday.js";
import { SkipDailyLeaseDaySheet } from "./SkipDailyLeaseDaySheet.js";
import { VehicleOverviewScreen } from "./VehicleOverviewScreen.js";

/**
 * GAP-323: which daily lease "Change driver", "Change the daily lease amount"
 * and "Skip daily lease day" act on, from the screen that opens them.
 *
 * It is 1 Jan 2027 in Colombo and still 31 Dec by UTC.
 */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-31T20:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});
const TODAY = "2027-01-01";

const running = dailyLeaseRow("dl-run", "2026-06-01", null, "Sunil Perera", "d1");
const runningToTheFifth = { ...running, effectiveTo: "2027-01-05" };
const next = dailyLeaseRow("dl-next", "2027-01-06", null, "Nimal Silva", "d2");
const nextToTheTwentieth = { ...next, effectiveTo: "2027-01-20" };
const later = dailyLeaseRow("dl-later", "2027-01-21", null, "Kamal Dias", "d3");
const ended = { ...running, id: "dl-old", effectiveTo: "2026-12-31" };

const driver = (id: string, name: string): DriverResponse => ({
  id,
  name,
  mobile: null,
  driverDayFeeMinor: null,
  driverTripFeeMinor: null,
  licenceExpiry: null,
});
const DRIVERS = [
  driver("d1", "Sunil Perera"),
  driver("d2", "Nimal Silva"),
  driver("d3", "Kamal Dias"),
  driver("d4", "Ruwan Alwis"),
];

type User = ReturnType<typeof userEvent.setup>;
interface SheetCase {
  action: string;
  title: string;
  /** What each daily lease's own request is, with nothing chosen but the level-1 fields. */
  fill: (user: User) => Promise<void>;
  path: string;
  body: (date: string) => object;
  /** The date offered on one that starts on 6 Jan 2027, and on 21 Jan 2027. */
  onNext: string;
  onLater: string;
}
const SHEETS: SheetCase[] = [
  {
    action: "Change daily lease driver",
    title: "Change driver",
    fill: async (user) => {
      await user.click(await screen.findByRole("button", { name: "Choose driver" }));
      await user.click(await screen.findByRole("button", { name: "Ruwan Alwis" }));
    },
    path: "change-driver",
    body: (effectiveFrom) => ({ driverId: "d4", effectiveFrom }),
    onNext: "2027-01-07",
    onLater: "2027-01-22",
  },
  {
    action: "Change the daily lease amount",
    title: "Change the daily lease amount",
    fill: async (user) => {
      await user.click(screen.getByRole("button", { name: "Enter new daily lease amount" }));
      await user.click(screen.getByRole("button", { name: "6" }));
      await user.click(screen.getByRole("button", { name: "Save" }));
    },
    path: "rate",
    body: (effectiveFrom) => ({ dailyLeaseAmountMinor: "6", effectiveFrom }),
    onNext: "2027-01-07",
    onLater: "2027-01-22",
  },
  {
    action: "Skip daily lease day",
    title: "Skip daily lease day",
    fill: () => Promise.resolve(),
    path: "exception",
    body: (exceptionDate) => ({ exceptionDate }),
    onNext: "2027-01-06",
    onLater: "2027-01-21",
  },
];

/** `rows` as the server lists them, last to start first. */
async function open(
  rows: VehicleDailyLeaseHistoryRow[],
  action: string,
  skips: Record<string, object[]> = {},
) {
  const user = userEvent.setup();
  const post = vi.fn().mockResolvedValue({});
  const get = vi.fn((path: string) => {
    if (path === "/api/vehicle/v1") {
      return Promise.resolve({
        id: "v1",
        registration: "CAB-1234",
        vehicleType: "Bus",
        lifecycle: "active",
        serviceIntervalKm: null,
        arrangement: "B",
      });
    }
    if (path === "/api/vehicle/v1/daily-lease") return Promise.resolve(rows);
    if (path === "/api/driver") return Promise.resolve(DRIVERS);
    return Promise.resolve(skips[path] ?? []);
  });
  renderWithProviders(
    <VehicleOverviewScreen
      vehicleId="v1"
      onBack={() => {}}
      onViewCalendar={() => {}}
      onSelectLease={() => {}}
      onSelectIncident={() => {}}
      onStartDailyLease={() => undefined}
      onBookTrip={() => undefined}
    />,
    { get: get as never, post },
  );
  await screen.findByText(/^History · /);
  await chooseAction(user, "Vehicle actions", action);
  return { user, post };
}
const theSheet = (title: string) => screen.findByRole("dialog", { name: title });
const save = (title: string) => screen.getByRole("button", { name: title });
const chooseDailyLease = async (user: User, name: RegExp) => {
  await user.click(screen.getByRole("button", { name: /^(Choose daily lease|Daily lease: )/ }));
  await user.click(await screen.findByRole("button", { name }));
};

describe.each(SHEETS)("GAP-323: $title", ({ action, title, fill, path, body, onNext, onLater }) => {
  test.each([
    [
      "one running",
      [running],
      "Sunil Perera",
      "Running since 1 Jun 2026, no last day agreed",
      "dl-run",
      TODAY,
    ],
    [
      "one running with a last day",
      [runningToTheFifth],
      "Sunil Perera",
      "Running since 1 Jun 2026, last day 5 Jan 2027",
      "dl-run",
      TODAY,
    ],
    [
      "none running and one ahead",
      [next],
      "Nimal Silva",
      "Starts 6 Jan 2027, no last day agreed",
      "dl-next",
      onNext,
    ],
    [
      "one ended yesterday and one ahead",
      [next, ended],
      "Nimal Silva",
      "Starts 6 Jan 2027, no last day agreed",
      "dl-next",
      onNext,
    ],
  ])("%s: it is named, and saved with no extra tap", async (_, rows, who, dates, id, date) => {
    const { user, post } = await open(rows, action);
    const sheet = within(await theSheet(title));
    expect(sheet.getByText(who)).toBeInTheDocument();
    expect(sheet.getByText(dates)).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: "Choose daily lease" })).toBeNull();

    await fill(user);
    await user.click(save(title));
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(post).toHaveBeenCalledWith(`/api/daily-lease/${id}/${path}`, body(date));
  });

  const TWO: [string, VehicleDailyLeaseHistoryRow[], RegExp[], RegExp, string, string, string][] = [
    [
      "one running and one ahead, the one running",
      [next, runningToTheFifth],
      [/^Sunil Perera ?Running since/, /^Nimal Silva ?Starts/],
      /^Sunil Perera ?Running since/,
      "Running since 1 Jun 2026, last day 5 Jan 2027",
      "dl-run",
      TODAY,
    ],
    [
      "one running and one ahead, the one ahead",
      [next, runningToTheFifth],
      [/^Sunil Perera ?Running since/, /^Nimal Silva ?Starts/],
      /^Nimal Silva ?Starts/,
      "Starts 6 Jan 2027, no last day agreed",
      "dl-next",
      onNext,
    ],
    [
      "none running and two ahead, the next to start",
      [later, nextToTheTwentieth],
      [/^Nimal Silva ?Starts/, /^Kamal Dias ?Starts/],
      /^Nimal Silva ?Starts/,
      "Starts 6 Jan 2027, last day 20 Jan 2027",
      "dl-next",
      onNext,
    ],
    [
      "none running and two ahead, the last to start",
      [later, nextToTheTwentieth],
      [/^Nimal Silva ?Starts/, /^Kamal Dias ?Starts/],
      /^Kamal Dias ?Starts/,
      "Starts 21 Jan 2027, no last day agreed",
      "dl-later",
      onLater,
    ],
  ];
  test.each(TWO)(
    "%s: nothing is sent until it is chosen",
    async (_, rows, inOrder, name, dates, id, date) => {
      const { user, post } = await open(rows, action);
      const sheet = await theSheet(title);
      expect(sheet).toHaveTextContent(
        "This vehicle has 2 daily leases running or agreed. Choose which one.",
      );
      await fill(user);
      expect(save(title)).toBeDisabled();
      const form = sheet.querySelector("form");
      if (form === null) throw new Error("no form");
      fireEvent.submit(form);
      expect(post).not.toHaveBeenCalled();

      // First to start first.
      await user.click(screen.getByRole("button", { name: "Choose daily lease" }));
      const listed = within(await theSheet("Daily lease")).getAllByRole("listitem");
      expect(listed).toHaveLength(inOrder.length);
      inOrder.forEach((one, i) => expect(listed[i]).toHaveTextContent(one));
      await user.click(screen.getByRole("button", { name }));

      expect(await within(sheet).findByText(dates)).toBeInTheDocument();
      await user.click(save(title));
      await waitFor(() => expect(post).toHaveBeenCalledOnce());
      expect(post).toHaveBeenCalledWith(`/api/daily-lease/${id}/${path}`, body(date));
    },
  );

  test("a date the person set stays when another daily lease is chosen", async () => {
    const { user, post } = await open([next, runningToTheFifth], action);
    await theSheet(title);
    fireEvent.change(screen.getByLabelText(/opens a date picker$/), {
      target: { value: "2027-01-09" },
    });
    await chooseDailyLease(user, /^Sunil Perera ?Running/);
    await chooseDailyLease(user, /^Nimal Silva ?Starts/);
    await fill(user);
    await user.click(save(title));
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(post).toHaveBeenCalledWith(`/api/daily-lease/dl-next/${path}`, body("2027-01-09"));
  });

  test("closed and opened again, nothing is chosen", async () => {
    const { user } = await open([next, runningToTheFifth], action);
    const sheet = await theSheet(title);
    await chooseDailyLease(user, /^Nimal Silva ?Starts/);
    await user.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await chooseAction(user, "Vehicle actions", action);
    expect(await screen.findByRole("button", { name: "Choose daily lease" })).toBeInTheDocument();
  });
});

describe("GAP-323: the rest of the three sheets", () => {
  test("Change driver does not offer the driver of the daily lease chosen, and lets go of them if picked first", async () => {
    const { user, post } = await open([next, runningToTheFifth], "Change daily lease driver");
    await user.click(await screen.findByRole("button", { name: "Choose driver" }));
    await user.click(await screen.findByRole("button", { name: "Nimal Silva" }));
    await chooseDailyLease(user, /^Nimal Silva ?Starts/);
    expect(save("Change driver")).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Choose driver" }));
    const list = within(await theSheet("Driver"));
    expect(list.queryByRole("button", { name: "Nimal Silva" })).toBeNull();
    expect(list.getByRole("button", { name: "Sunil Perera" })).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();
  });

  test("on one that has not begun, both changes say what the days before the date keep", async () => {
    const { user } = await open([next], "Change daily lease driver");
    expect(await theSheet("Change driver")).toHaveTextContent(
      "Days before this date stay with Nimal Silva.",
    );
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await chooseAction(user, "Vehicle actions", "Change the daily lease amount");
    expect(await theSheet("Change the daily lease amount")).toHaveTextContent(
      "Days before this date keep the daily lease amount already agreed.",
    );
  });

  test("the amount's date starts after the newest amount agreed on one that has not begun", async () => {
    const amounts = [
      { dailyLeaseAmountMinor: "500000", effectiveFrom: "2027-01-06", effectiveTo: "2027-01-11" },
      { dailyLeaseAmountMinor: "600000", effectiveFrom: "2027-01-12", effectiveTo: null },
    ];
    await open([{ ...next, amounts }], "Change the daily lease amount");
    expect(await screen.findByLabelText(/^Effective from/)).toHaveValue("2027-01-13");
  });

  test("a day before the daily lease starts is not saved as a skip, which would skip nothing", async () => {
    const { user, post } = await open([next], "Skip daily lease day");
    fireEvent.change(await screen.findByLabelText(/^Skipped date/), {
      target: { value: "2027-01-05" },
    });
    expect(
      screen.getByText("This daily lease starts on 6 Jan 2027. Choose that day or a later one."),
    ).toBeInTheDocument();
    expect(save("Skip daily lease day")).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Skipped date/), { target: { value: "2027-01-06" } });
    await user.click(save("Skip daily lease day"));
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
  });

  test("with none running and two ahead, End is for the next to start", async () => {
    const { user, post } = await open([later, nextToTheTwentieth], "End daily lease");
    await theSheet("End daily lease");
    await user.click(save("End daily lease"));
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(post.mock.calls[0]?.[0]).toBe("/api/daily-lease/dl-next/end");
  });

  test("a day skipped on the next daily lease is listed and can be undone; one carried to it is listed once", async () => {
    const skip = (id: string, dailyLeaseId: string, exceptionDate: string) => ({
      id,
      dailyLeaseId,
      exceptionDate,
      reason: null,
    });
    const { user, post } = await open([next, runningToTheFifth], "Skip daily lease day", {
      "/api/daily-lease/dl-run/exception": [skip("x1", "dl-run", "2027-01-08")],
      "/api/daily-lease/dl-next/exception": [
        skip("x3", "dl-next", "2027-01-10"),
        skip("x2", "dl-next", "2027-01-08"),
      ],
    });
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("Skipped daily-lease days · 2")).toBeInTheDocument();
    const undo = screen.getAllByRole("button", { name: "Undo skip" });

    for (const [button, path] of [
      [undo[0], "/api/daily-lease/dl-next/exception/x3/void"],
      [undo[1], "/api/daily-lease/dl-run/exception/x1/void"],
    ] as const) {
      if (button === undefined) throw new Error("not listed");
      await user.click(button);
      const sheet = within(await theSheet("Undo skipped day"));
      await user.type(sheet.getByLabelText(/^Reason/), "He can come");
      await user.click(sheet.getByRole("button", { name: "Undo skip" }));
      await waitFor(() => expect(post).toHaveBeenLastCalledWith(path, { reason: "He can come" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }
  });

  const skipSheet = (rows: VehicleDailyLeaseHistoryRow[], isOpen = true) => (
    <BusinessClock.Provider value={() => asBusinessDate(TODAY)}>
      <SkipDailyLeaseDaySheet
        open={isOpen}
        onOpenChange={() => {}}
        vehicleId="v1"
        dailyLeases={rows}
        today={asBusinessDate("2026-12-31")}
      />
    </BusinessClock.Provider>
  );

  test("opened by the first tap after midnight, it names the one of the new day", () => {
    // The screen behind is still on 31 Dec, the last day of the one that has ended.
    const { rerender } = renderWithProviders(skipSheet([next, ended], false), {});
    rerender(skipSheet([next, ended]));
    expect(screen.getByText("Nimal Silva")).toBeInTheDocument();
    expect(screen.queryByText("Sunil Perera")).toBeNull();
  });

  test("a read finishing behind the open sheet does not put another daily lease in it", () => {
    const { rerender } = renderWithProviders(skipSheet([running]), {});
    rerender(skipSheet([next]));
    expect(screen.getByText("Sunil Perera")).toBeInTheDocument();
    expect(screen.queryByText("Nimal Silva")).toBeNull();
  });

  test("with every one ended by the time it opens, it says so and saves nothing", () => {
    renderWithProviders(skipSheet([ended]), {});
    expect(
      screen.getByText("This vehicle has no daily lease running or agreed."),
    ).toBeInTheDocument();
    expect(save("Skip daily lease day")).toBeDisabled();
  });
});
