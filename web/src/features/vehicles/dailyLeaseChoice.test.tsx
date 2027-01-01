import { asBusinessDate } from "@fleetsettle/shared";
import type { DriverResponse, VehicleDailyLeaseHistoryRow } from "@fleetsettle/shared/schemas";
import { onlineManager, QueryClient, QueryClientProvider, type Query } from "@tanstack/react-query";
import {
  act as inAct,
  fireEvent,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { dailyLeaseRow } from "../../test/dailyLeases.js";
import { chooseAction } from "../../test/entityActions.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { BusinessClock } from "../../lib/useBusinessToday.js";
import { READY, useDailyLeaseEntry } from "./dailyLeaseChoice.js";
import { SkipDailyLeaseDaySheet } from "./SkipDailyLeaseDaySheet.js";
import { VehicleOverviewScreen } from "./VehicleOverviewScreen.js";

/**
 * GAP-323: which daily lease "Change driver", "Change the daily lease amount",
 * "Skip daily lease day" and "End daily lease" act on, from the screen that
 * opens them.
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
  /** Not offered on one that has not begun: the person sets it. */
  asksForDate?: true;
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
  {
    action: "End daily lease",
    title: "End daily lease",
    fill: () => Promise.resolve(),
    path: "end",
    body: (effectiveTo) => ({ effectiveTo }),
    onNext: "2027-01-06",
    onLater: "2027-01-21",
    asksForDate: true,
  },
];

/** `rows` as the server lists them, last to start first. */
async function open(
  rows: VehicleDailyLeaseHistoryRow[] | (() => Promise<unknown>),
  action: string,
  skips: Record<string, object[] | Error> = {},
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
    if (path === "/api/vehicle/v1/daily-lease")
      return typeof rows === "function" ? rows() : Promise.resolve(rows);
    if (path === "/api/driver") return Promise.resolve(DRIVERS);
    const skipped = skips[path];
    return skipped instanceof Error ? Promise.reject(skipped) : Promise.resolve(skipped ?? []);
  });
  const { queryClient } = renderWithProviders(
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
  if (action !== "") await chooseAction(user, "Vehicle actions", action);
  return { user, post, get, queryClient };
}
const theSheet = (title: string) => screen.findByRole("dialog", { name: title });
const save = (title: string) => screen.getByRole("button", { name: title });
const chooseDailyLease = async (user: User, name: RegExp) => {
  await user.click(
    screen.getByRole("button", {
      name: /^(Choose daily lease|Daily lease: |Change\. Daily lease: )/,
    }),
  );
  await user.click(await screen.findByRole("button", { name }));
};

const dateField = () => screen.getByLabelText(/opens a date picker$/);

describe.each(SHEETS)("GAP-323: $title", (sheetCase) => {
  const { action, title, fill, path, body, onNext, onLater, asksForDate } = sheetCase;
  /** The date as it is offered, or set by the person where it is asked for. */
  const settleDate = (date: string) => {
    if (asksForDate === undefined || date === TODAY) {
      expect(dateField()).toHaveValue(date);
      return;
    }
    expect(dateField()).toHaveValue("");
    expect(save(title)).toBeDisabled();
    fireEvent.change(dateField(), { target: { value: date } });
  };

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
      "one running and two ahead",
      [later, nextToTheTwentieth, runningToTheFifth],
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
    settleDate(date);
    await user.click(save(title));
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(post).toHaveBeenCalledWith(`/api/daily-lease/${id}/${path}`, body(date));
  });

  const TWO: [string, VehicleDailyLeaseHistoryRow[], RegExp[], RegExp, string, string, string][] = [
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
        "This vehicle has 2 daily leases agreed and none running. Choose which one.",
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
      settleDate(date);
      await user.click(save(title));
      await waitFor(() => expect(post).toHaveBeenCalledOnce());
      expect(post).toHaveBeenCalledWith(`/api/daily-lease/${id}/${path}`, body(date));
    },
  );

  test("one running and one ahead: Change picks the other, and nothing is sent by it", async () => {
    const { user, post } = await open([next, runningToTheFifth], action);
    const sheet = within(await theSheet(title));
    await fill(user);
    await user.click(
      sheet.getByRole("button", {
        name: "Change. Daily lease: Sunil Perera, running since 1 Jun 2026, last day 5 Jan 2027",
      }),
    );
    const listed = within(await theSheet("Daily lease")).getAllByRole("listitem");
    expect(listed[0]).toHaveTextContent(/^Sunil Perera ?Running since/);
    await user.click(screen.getByRole("button", { name: /^Nimal Silva ?Starts/ }));
    expect(await sheet.findByText("Starts 6 Jan 2027, no last day agreed")).toBeInTheDocument();
    expect(sheet.queryByText("Sunil Perera")).toBeNull();
    expect(post).not.toHaveBeenCalled();
    settleDate(onNext);
    await user.click(save(title));
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(post).toHaveBeenCalledWith(`/api/daily-lease/dl-next/${path}`, body(onNext));
  });

  test("a date the person set is kept for another daily lease only where it can be saved", async () => {
    const { user, post } = await open([later, nextToTheTwentieth], action);
    await theSheet(title);
    const date = dateField;
    fireEvent.change(date(), { target: { value: "2027-01-25" } });
    await chooseDailyLease(user, /^Kamal Dias ?Starts/);
    expect(date()).toHaveValue("2027-01-25");
    await chooseDailyLease(user, /^Nimal Silva ?Starts/);
    expect(date()).toHaveValue(asksForDate === undefined ? onNext : "");
    fireEvent.change(date(), { target: { value: "2027-01-09" } });
    await chooseDailyLease(user, /^Kamal Dias ?Starts/);
    await fill(user);
    settleDate(onLater);
    await user.click(save(title));
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(post).toHaveBeenCalledWith(`/api/daily-lease/dl-later/${path}`, body(onLater));
  });

  test("one whose first day is today is running, not about to start", async () => {
    await open([{ ...running, effectiveFrom: TODAY }], action);
    const sheet = within(await theSheet(title));
    expect(sheet.getByText("Running since 1 Jan 2027, no last day agreed")).toBeInTheDocument();
    expect(screen.getByLabelText(/opens a date picker$/)).toHaveValue(TODAY);
  });

  test("a date outside the daily lease's own days is refused in the sheet, on both sides", async () => {
    const { user, post } = await open([nextToTheTwentieth], action);
    const sheet = await theSheet(title);
    await fill(user);
    for (const [value, line] of [
      ["2027-01-05", /(starts on|already agreed from) 6 Jan 2027\. /],
      ["2027-01-21", /This daily lease's last day is (already )?20 Jan 2027\. Choose /],
    ] as const) {
      fireEvent.change(screen.getByLabelText(/opens a date picker$/), { target: { value } });
      expect(sheet).toHaveTextContent(line);
      expect(sheet).not.toHaveTextContent("Days before this date");
      expect(save(title)).toBeDisabled();
      const form = sheet.querySelector("form");
      if (form === null) throw new Error("no form");
      fireEvent.submit(form);
    }
    expect(post).not.toHaveBeenCalled();
  });

  test("with nothing left to act on, it says so and shows no fields", async () => {
    const slow = { resolve: () => {} };
    let reads = 0;
    const { user, queryClient } = await open(() => {
      reads += 1;
      if (reads === 1) return Promise.resolve([running]);
      return new Promise((resolve) => {
        slow.resolve = () => resolve([ended]);
      });
    }, "");
    void queryClient.invalidateQueries({ queryKey: ["vehicle", "v1", "daily-lease"] });
    await chooseAction(user, "Vehicle actions", action);
    const sheet = within(await theSheet(title));
    slow.resolve();
    expect(
      await sheet.findByText("This vehicle has no daily lease running or agreed."),
    ).toBeInTheDocument();
    expect(sheet.queryByLabelText(/opens a date picker$/)).toBeNull();
    expect(sheet.queryByRole("textbox")).toBeNull();
    expect(sheet.queryByText(/^Past days and whatever/)).toBeNull();
    expect(sheet.getAllByRole("button")).toHaveLength(2); // Close, and Save
    expect(save(title)).toBeDisabled();
  });

  test("closed and opened again, it is back to the one running", async () => {
    const { user } = await open([next, runningToTheFifth], action);
    const sheet = await theSheet(title);
    await chooseDailyLease(user, /^Nimal Silva ?Starts/);
    await user.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await chooseAction(user, "Vehicle actions", action);
    expect(await screen.findByText(/^Running since 1 Jun 2026/)).toBeInTheDocument();
  });

  test("opened while the list is read again after a save, it waits for the answer", async () => {
    const lists = [[running], [next]];
    const slow = { resolve: () => {} };
    let reads = 0;
    const { user, queryClient } = await open(() => {
      reads += 1;
      if (reads === 1) return Promise.resolve(lists[0]);
      return new Promise((resolve) => {
        slow.resolve = () => resolve(lists[1]);
      });
    }, "");
    void queryClient.invalidateQueries({ queryKey: ["vehicle", "v1", "daily-lease"] });
    await chooseAction(user, "Vehicle actions", action);
    const sheet = within(await theSheet(title));
    expect(sheet.getByText("Loading…")).toBeInTheDocument();
    expect(sheet.queryByText("Sunil Perera")).toBeNull();
    await fill(user);
    expect(save(title)).toBeDisabled();
    slow.resolve();
    expect(await sheet.findByText("Nimal Silva")).toBeInTheDocument();
    settleDate(onNext);
    expect(save(title)).toBeEnabled();
  });
});

describe("GAP-323: a list read again with no save since is used as it is", () => {
  const key = ["vehicle", "v1", "daily-lease"];
  afterEach(() => {
    onlineManager.setOnline(true);
  });

  test.each(SHEETS)(
    "$title: a failed read, then no connection: it opens, holds the entry and sends it",
    async ({ action, title, fill, path, body }) => {
      let reads = 0;
      const { user, post, queryClient } = await open(() => {
        reads += 1;
        return reads === 1
          ? Promise.resolve([next, runningToTheFifth])
          : Promise.reject(new TypeError("Failed to fetch"));
      }, "");
      await queryClient.refetchQueries({ queryKey: key });
      expect(reads).toBe(2);
      queryClient.setQueryData(["drivers"], DRIVERS);
      onlineManager.setOnline(false);
      await chooseAction(user, "Vehicle actions", action);
      expect(within(await theSheet(title)).getByText("Sunil Perera")).toBeInTheDocument();
      await fill(user);
      await user.click(save(title));
      expect(await screen.findByText(/^Your last entry is waiting/)).toBeInTheDocument();
      expect(post).not.toHaveBeenCalled();
      onlineManager.setOnline(true);
      await waitFor(() => expect(post).toHaveBeenCalledOnce());
      expect(post).toHaveBeenCalledWith(`/api/daily-lease/dl-run/${path}`, body(TODAY));
    },
  );

  test.each(SHEETS)(
    "$title: while it is being read, it opens at once",
    async ({ action, title }) => {
      let reads = 0;
      const { user, queryClient } = await open(() => {
        reads += 1;
        return reads === 1 ? Promise.resolve([running]) : new Promise(() => {});
      }, "");
      void queryClient.refetchQueries({ queryKey: key });
      await waitFor(() => expect(reads).toBe(2));
      await chooseAction(user, "Vehicle actions", action);
      expect(within(await theSheet(title)).getByText("Sunil Perera")).toBeInTheDocument();
    },
  );

  test("a save after a failed read still makes it wait", async () => {
    let reads = 0;
    const { user, queryClient } = await open(() => {
      reads += 1;
      if (reads === 2) return Promise.reject(new TypeError("Failed to fetch"));
      return reads === 1 ? Promise.resolve([running]) : new Promise(() => {});
    }, "");
    await queryClient.refetchQueries({ queryKey: key });
    void queryClient.invalidateQueries({ queryKey: key });
    await chooseAction(user, "Vehicle actions", "End daily lease");
    expect(within(await theSheet("End daily lease")).getByText("Loading…")).toBeInTheDocument();
  });

  test("with no connection after a save, it waits, says so, and asks once", async () => {
    let reads = 0;
    const { user, queryClient } = await open(() => {
      reads += 1;
      return Promise.resolve(reads === 1 ? [running] : [next]);
    }, "");
    onlineManager.setOnline(false);
    const refetch = vi.spyOn(queryClient.getQueryCache().find({ queryKey: key }) as Query, "fetch");
    void queryClient.invalidateQueries({ queryKey: key });
    expect(refetch).toHaveBeenCalledOnce();
    await chooseAction(user, "Vehicle actions", "End daily lease");
    const sheet = within(await theSheet("End daily lease"));
    expect(
      sheet.getByText(
        "There is no connection. This vehicle's daily leases will load when it is back.",
      ),
    ).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(save("End daily lease")).toBeDisabled();
    expect(refetch).toHaveBeenCalledOnce();
    onlineManager.setOnline(true);
    expect(await sheet.findByText("Nimal Silva")).toBeInTheDocument();
    expect(reads).toBe(2);
  });

  test("Try again with no connection says when it will load", async () => {
    let reads = 0;
    const { user, queryClient } = await open(() => {
      reads += 1;
      if (reads === 2) return Promise.reject(new TypeError("Failed to fetch"));
      return Promise.resolve(reads === 1 ? [running] : [next]);
    }, "");
    await queryClient.invalidateQueries({ queryKey: key });
    onlineManager.setOnline(false);
    await chooseAction(user, "Vehicle actions", "End daily lease");
    const sheet = within(await theSheet("End daily lease"));
    await user.click(await sheet.findByRole("button", { name: "Try again" }));
    expect(await sheet.findByText(/will load when it is back\.$/)).toBeInTheDocument();
    onlineManager.setOnline(true);
    expect(await sheet.findByText("Nimal Silva")).toBeInTheDocument();
  });

  test("Skip does not wait for skipped days that cannot be read", async () => {
    const { user } = await open([running], "", {
      "/api/daily-lease/dl-run/exception": new TypeError("Failed to fetch"),
    });
    await screen.findByText(/^Couldn't reach the server/);
    await chooseAction(user, "Vehicle actions", "Skip daily lease day");
    expect(
      within(await theSheet("Skip daily lease day")).getByText("Sunil Perera"),
    ).toBeInTheDocument();
  });
});

describe("GAP-323: the rest of the sheets", () => {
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

  test("with the running one ending today, End is for the next, and names it", async () => {
    const { user, post } = await open(
      [next, { ...running, effectiveTo: TODAY }],
      "End daily lease",
    );
    const sheet = within(await theSheet("End daily lease"));
    expect(sheet.getByText("Nimal Silva")).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: /Daily lease: / })).toBeNull();
    expect(
      sheet.getByText(
        "It has not begun. The earliest it can end is its first day, 6 Jan 2027, and that day stays part of it.",
      ),
    ).toBeInTheDocument();
    // Pressed as if for today's driver, it cuts nothing short.
    expect(sheet.getByText("Choose a day")).toBeInTheDocument();
    expect(save("End daily lease")).toBeDisabled();
    await user.click(save("End daily lease"));
    expect(post).not.toHaveBeenCalled();
    fireEvent.change(dateField(), { target: { value: "2027-01-06" } });
    await user.click(save("End daily lease"));
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    expect(post).toHaveBeenCalledWith("/api/daily-lease/dl-next/end", {
      effectiveTo: "2027-01-06",
    });
  });

  test.each([
    [
      "Change daily lease driver",
      "Change driver",
      "This daily lease lasts one day, 6 Jan 2027, so there is no later day to change the driver from.",
    ],
    [
      "Change the daily lease amount",
      "Change the daily lease amount",
      "The amount for its last day, 6 Jan 2027, is already agreed, so there is no later day to change it from.",
    ],
    [
      "End daily lease",
      "End daily lease",
      "This daily lease lasts one day, 6 Jan 2027. It cannot end sooner.",
    ],
  ])(
    "%s: on one that lasts a single day, it says no date can be saved",
    async (action, title, line) => {
      const { user } = await open([{ ...next, effectiveTo: "2027-01-06" }], action);
      const sheet = await theSheet(title);
      await SHEETS.find((one) => one.action === action)?.fill(user);
      expect(sheet).toHaveTextContent(line);
      expect(screen.queryByLabelText(/opens a date picker$/)).toBeNull();
      expect(sheet).not.toHaveTextContent("Days before this date");
      expect(save(title)).toBeDisabled();
    },
  );

  const skipped = (dailyLeaseId: string, ...dates: string[]) =>
    dates.map((exceptionDate) => ({
      id: `x-${exceptionDate}`,
      dailyLeaseId,
      exceptionDate,
      reason: null,
    }));

  test("Skip offers the first day not yet skipped, and says when a day is", async () => {
    await open([next], "Skip daily lease day", {
      "/api/daily-lease/dl-next/exception": skipped("dl-next", "2027-01-07", "2027-01-06"),
    });
    const date = await screen.findByLabelText(/^Skipped date/);
    expect(date).toHaveValue("2027-01-08");
    fireEvent.change(date, { target: { value: "2027-01-07" } });
    expect(screen.getByText("This day is already skipped. Choose another.")).toBeInTheDocument();
    expect(save("Skip daily lease day")).toBeDisabled();
  });

  test("Skip says so when every day is skipped", async () => {
    await open([{ ...next, effectiveTo: "2027-01-06" }], "Skip daily lease day", {
      "/api/daily-lease/dl-next/exception": skipped("dl-next", "2027-01-06"),
    });
    expect(
      await screen.findByText("Every day of this daily lease is already skipped."),
    ).toBeInTheDocument();
    expect(save("Skip daily lease day")).toBeDisabled();
  });

  test("the picker says the dates of the one chosen, which two of one driver's differ by", async () => {
    const { user } = await open(
      [{ ...later, driverName: "Nimal Silva" }, nextToTheTwentieth],
      "Skip daily lease day",
    );
    await theSheet("Skip daily lease day");
    await chooseDailyLease(user, /^Nimal Silva ?Starts 6 Jan/);
    expect(
      await screen.findByRole("button", {
        name: "Daily lease: Nimal Silva, starts 6 Jan 2027, last day 20 Jan 2027",
      }),
    ).toBeInTheDocument();
  });

  test("a list nobody is reading again after a save is read by the sheet, and a failure can be tried again", async () => {
    let reads = 0;
    const { user, queryClient } = await open(() => {
      reads += 1;
      if (reads === 2) return Promise.reject(new ApiError(500, "INTERNAL_ERROR", "no", "req-1"));
      return Promise.resolve(reads === 1 ? [running] : [next]);
    }, "");
    await queryClient.invalidateQueries({
      queryKey: ["vehicle", "v1", "daily-lease"],
      refetchType: "none",
    });
    await chooseAction(user, "Vehicle actions", "End daily lease");
    const sheet = within(await theSheet("End daily lease"));
    expect(
      await sheet.findByText("Something went wrong loading this vehicle's daily leases."),
    ).toBeInTheDocument();
    expect(save("End daily lease")).toBeDisabled();
    await user.click(sheet.getByRole("button", { name: "Try again" }));
    expect(await sheet.findByText("Nimal Silva")).toBeInTheDocument();
    expect(reads).toBe(3);
  });

  test("a skip undone leaves the list", async () => {
    const skips = { "/api/daily-lease/dl-run/exception": skipped("dl-run", "2027-01-02") };
    const { user, post } = await open([running], "", skips);
    post.mockImplementation(() => {
      skips["/api/daily-lease/dl-run/exception"] = [];
      return Promise.resolve({});
    });
    await user.click(await screen.findByRole("button", { name: "Undo skip" }));
    const sheet = within(await theSheet("Undo skipped day"));
    await user.type(sheet.getByLabelText(/^Reason/), "He can come");
    await user.click(sheet.getByRole("button", { name: "Undo skip" }));
    await waitFor(() => expect(screen.queryByText(/^Skipped daily-lease days/)).toBeNull());
  });

  test("a skip saved joins the list", async () => {
    const skips: Record<string, object[]> = { "/api/daily-lease/dl-run/exception": [] };
    const { user, post } = await open([running], "Skip daily lease day", skips);
    post.mockImplementation(() => {
      skips["/api/daily-lease/dl-run/exception"] = skipped("dl-run", TODAY);
      return Promise.resolve({});
    });
    await theSheet("Skip daily lease day");
    await user.click(save("Skip daily lease day"));
    expect(await screen.findByText("Skipped daily-lease days · 1")).toBeInTheDocument();
  });

  test("when the skipped days of one daily lease cannot be read, the others are still listed", async () => {
    await open([next, runningToTheFifth], "", {
      "/api/daily-lease/dl-run/exception": skipped("dl-run", "2027-01-02"),
      "/api/daily-lease/dl-next/exception": new ApiError(500, "INTERNAL_ERROR", "no", "req-1"),
    });
    expect(await screen.findByText("Skipped daily-lease days · 1")).toBeInTheDocument();
    expect(
      await screen.findByText(
        "Something went wrong loading the skipped days of Nimal Silva's daily lease from 6 Jan 2027.",
      ),
    ).toBeInTheDocument();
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

describe.each(SHEETS)(
  "M-28, GAP-321: $title, the list read again while it is open",
  (sheetCase) => {
    const { action, title, fill, path, body } = sheetCase;
    const endedYesterday = { ...running, effectiveTo: "2026-12-31" };
    const endsSoon = { ...running, effectiveTo: "2027-01-04" };
    const newer = dailyLeaseRow("dl-new", TODAY, null, "Ruwan Alwis", "d4");

    /** The sheet on `first`, filled in, and then the list read again. */
    async function readAgain(first: VehicleDailyLeaseHistoryRow[]) {
      const server = { rows: first };
      const opened = await open(() => Promise.resolve(server.rows), action);
      const sheet = await theSheet(title);
      await fill(opened.user);
      const reread = async (rows: VehicleDailyLeaseHistoryRow[]) => {
        server.rows = rows;
        await inAct(() => opened.queryClient.refetchQueries({ queryKey: ["vehicle", "v1"] }));
        await inAct(() => new Promise((resolve) => setTimeout(resolve, 20)));
      };
      return { ...opened, sheet, reread };
    }

    test("no change: not a word", async () => {
      const { sheet, reread } = await readAgain([running]);
      await reread([{ ...running }]);
      expect(sheet).not.toHaveTextContent(/since you opened this|any more/);
      expect(save(title)).toBeEnabled();
    });

    test("ended yesterday, and another driver's from today: its dates as they are now, whose the day is, and no Save", async () => {
      const { sheet, reread, post } = await readAgain([running]);
      await reread([newer, endedYesterday]);
      expect(sheet).toHaveTextContent("Ran from 1 Jun 2026, last day 31 Dec 2026");
      expect(sheet).toHaveTextContent(
        "Changed since you opened this: was running since 1 Jun 2026, no last day agreed.",
      );
      expect(sheet).toHaveTextContent(
        "On 1 Jan 2027 the vehicle is on Ruwan Alwis's daily lease. To change that one, close this and open it again.",
      );
      expect(sheet).toHaveTextContent(/This daily lease's last day is (already )?31 Dec 2026/);
      // The choice has not moved.
      expect(within(sheet).getByText("Sunil Perera")).toBeInTheDocument();
      expect(dateField()).toHaveValue(TODAY);
      expect(save(title)).toBeDisabled();
      const form = sheet.querySelector("form");
      if (form === null) throw new Error("no form");
      fireEvent.submit(form);
      expect(post).not.toHaveBeenCalled();
    });

    test("a last day agreed meanwhile that is still to come: said, and it can be saved", async () => {
      const { sheet, reread, post, user } = await readAgain([running]);
      await reread([endsSoon]);
      expect(sheet).toHaveTextContent("Running since 1 Jun 2026, last day 4 Jan 2027");
      expect(sheet).toHaveTextContent("was running since 1 Jun 2026, no last day agreed.");
      await user.click(save(title));
      await waitFor(() => expect(post).toHaveBeenCalledOnce());
      expect(post).toHaveBeenCalledWith(`/api/daily-lease/dl-run/${path}`, body(TODAY));
    });

    test("not on the vehicle any more: said, and no Save", async () => {
      const { sheet, reread } = await readAgain([running]);
      await reread([newer]);
      expect(sheet).toHaveTextContent(
        "This daily lease is not on the vehicle any more, so nothing can be saved for it.",
      );
      expect(sheet).toHaveTextContent("On 1 Jan 2027 the vehicle is on Ruwan Alwis's daily lease.");
      expect(save(title)).toBeDisabled();
    });

    test("another amount agreed, or another driver: said", async () => {
      const { sheet, reread } = await readAgain([running]);
      await reread([
        {
          ...running,
          driverName: "Nimal Silva",
          amounts: [
            { dailyLeaseAmountMinor: "600000", effectiveFrom: "2027-01-01", effectiveTo: null },
            {
              dailyLeaseAmountMinor: "500000",
              effectiveFrom: "2026-06-01",
              effectiveTo: "2026-12-31",
            },
          ],
        },
      ]);
      expect(sheet).toHaveTextContent(
        "The daily lease amount has changed since you opened this. The newest is Rs 6,000, from 1 Jan 2027.",
      );
      expect(sheet).toHaveTextContent("Changed since you opened this: was Sunil Perera.");
      expect(within(sheet).getByText("Nimal Silva")).toBeInTheDocument();
    });

    test("the person's own save, on its way: the sheet stays as it was", async () => {
      const { sheet, reread, post, user } = await readAgain([running]);
      let answer: () => void = () => undefined;
      post.mockImplementation(
        () =>
          new Promise((resolve) => {
            answer = () => resolve({});
          }),
      );
      await user.click(save(title));
      await waitFor(() => expect(post).toHaveBeenCalledOnce());
      await reread([newer, endedYesterday]);
      expect(sheet).toHaveTextContent("Running since 1 Jun 2026, no last day agreed");
      expect(sheet).not.toHaveTextContent(/Changed since|the vehicle is on/);
      answer();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });
  },
);

test.each([
  [running, TODAY],
  [next, "2027-01-06"],
])(
  "M-28: a day skipped elsewhere while the sheet is open is said, and the date does not move",
  async (row, day) => {
    const skips: Record<string, object[]> = {};
    const { queryClient } = await open([row], "Skip daily lease day", skips);
    await theSheet("Skip daily lease day");
    skips[`/api/daily-lease/${row.id}/exception`] = [
      { id: "x1", dailyLeaseId: row.id, exceptionDate: day, reason: null },
    ];
    await inAct(() => queryClient.refetchQueries());
    expect(await screen.findByText("This day is already skipped. Choose another.")).toBeVisible();
    expect(dateField()).toHaveValue(day);
    expect(save("Skip daily lease day")).toBeDisabled();
  },
);

test("M-28: one not begun that is put off while the sheet is open: said, and the date offered does not move", async () => {
  const server = { rows: [next] };
  const { queryClient } = await open(() => Promise.resolve(server.rows), "Skip daily lease day");
  const sheet = await theSheet("Skip daily lease day");
  expect(dateField()).toHaveValue("2027-01-06");
  server.rows = [{ ...next, effectiveFrom: "2027-01-10" }];
  await inAct(() => queryClient.refetchQueries());
  expect(await within(sheet).findByText("Starts 10 Jan 2027, no last day agreed")).toBeVisible();
  expect(sheet).toHaveTextContent("was to start 6 Jan 2027, no last day agreed");
  expect(dateField()).toHaveValue("2027-01-06");
  expect(sheet).toHaveTextContent("This daily lease starts on 10 Jan 2027.");
  expect(save("Skip daily lease day")).toBeDisabled();
});

test.each(SHEETS.filter(({ path }) => path !== "exception"))(
  "M-28: with a skip not answered yet, $title opened after it says what the newest list says",
  async ({ action, title }) => {
    const server = { rows: [running] };
    const { user, post, queryClient } = await open(
      () => Promise.resolve(server.rows),
      "Skip daily lease day",
    );
    post.mockImplementation(() => new Promise(() => undefined));
    await user.click(save("Skip daily lease day"));
    await waitFor(() => expect(post).toHaveBeenCalledOnce());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await chooseAction(user, "Vehicle actions", action);
    const sheet = await theSheet(title);
    server.rows = [{ ...running, effectiveTo: "2026-12-31" }];
    await inAct(() => queryClient.refetchQueries({ queryKey: ["vehicle", "v1"] }));
    expect(
      await within(sheet).findByText("Ran from 1 Jun 2026, last day 31 Dec 2026"),
    ).toBeVisible();
    expect(save(title)).toBeDisabled();
  },
);

test("M-28: while the sheet slides away, what it says stays as it was", () => {
  const client = new QueryClient();
  const { result, rerender } = renderHook(
    ({ isOpen, rows }: { isOpen: boolean; rows: VehicleDailyLeaseHistoryRow[] }) =>
      useDailyLeaseEntry(isOpen, asBusinessDate(TODAY), { dailyLeases: rows }, READY, () => ({
        first: asBusinessDate("2026-06-01"),
        last: null,
        taken: [],
      })),
    {
      initialProps: { isOpen: true, rows: [running] },
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  rerender({ isOpen: false, rows: [running] });
  rerender({ isOpen: false, rows: [runningToTheFifth] });
  expect(result.current.dailyLease).toMatchObject({ effectiveTo: null });
  expect(result.current.changed).toBeNull();
});
