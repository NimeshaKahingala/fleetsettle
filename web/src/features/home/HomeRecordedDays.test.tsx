import { addDays, asBusinessDate, businessToday } from "@fleetsettle/shared";
import type {
  ActiveDailyLeaseRow,
  ConfirmDaysBulkRequest,
  DayRecordResponse,
  UnconfirmedDayRecordRow,
} from "@fleetsettle/shared/schemas";
import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError, NoAnswerError } from "../../lib/api.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { HomeScreen } from "./HomeScreen.js";

/** M-50 (GAP-253): a recorded card keeps its place, and never hides work the server still has. */

const today = businessToday();
const LIST = "/api/day-record";
const CONFIRM_ONE = "/api/day-record/confirm";

const waiting = (lease: string, daysAgo: number): UnconfirmedDayRecordRow => ({
  id: `${lease}-${daysAgo.toString()}`,
  dailyLeaseId: lease,
  vehicleId: `v-${lease}`,
  vehicleRegistration: `CAB-${lease}`,
  driverId: `d-${lease}`,
  driverName: `Driver ${lease}`,
  businessDate: addDays(today, -daysAgo),
  expectedMinor: "500000",
});
const recordOf = (lease: string, businessDate: string): DayRecordResponse => ({
  id: `${lease}-${businessDate}`,
  dailyLeaseId: lease,
  vehicleId: "v",
  driverId: "d",
  businessDate,
  state: "ran_paid_full",
  earnedMinor: "500000",
  expectedMinor: "500000",
  receivedMinor: "500000",
  lostReason: null,
  note: null,
});

/** A Worker small enough to read: a list of waiting days, and the days recorded so far. */
function server(rows: UnconfirmedDayRecordRow[], leases: ActiveDailyLeaseRow[] = []) {
  const state = { waiting: rows, recorded: new Map<string, DayRecordResponse>() };
  const record = (lease: string, date: string, ran = true): DayRecordResponse => {
    const day: DayRecordResponse = ran
      ? recordOf(lease, date)
      : { ...recordOf(lease, date), state: "did_not_run", earnedMinor: "0", receivedMinor: "0" };
    state.recorded.set(`${lease}/${date}`, day);
    state.waiting = state.waiting.filter(
      (row) => row.dailyLeaseId !== lease || row.businessDate !== date,
    );
    return day;
  };
  const get = vi.fn().mockImplementation((path: string): Promise<unknown> => {
    if (path === LIST) return Promise.resolve(state.waiting);
    if (path === "/api/daily-lease") return Promise.resolve(leases);
    if (path.startsWith("/api/day-record/")) {
      const day = state.recorded.get(path.slice("/api/day-record/".length));
      return day
        ? Promise.resolve(day)
        : Promise.reject(new ApiError(404, "NOT_FOUND", "not yet confirmed", "req-1"));
    }
    if (path.startsWith("/api/daily-lease/")) {
      return Promise.resolve({ id: "dl", dailyLeaseAmountMinor: "500000" });
    }
    return Promise.resolve([]);
  });
  const post = vi.fn().mockImplementation((path: string, body: unknown): Promise<unknown> => {
    if (path === CONFIRM_ONE) {
      const { dailyLeaseId, businessDate, action } = body as DayRecordResponse & { action: string };
      return Promise.resolve(record(dailyLeaseId, businessDate, action !== "did_not_run"));
    }
    const lease = path.split("/")[3] ?? "";
    const { dates } = body as ConfirmDaysBulkRequest;
    const confirmed = state.waiting
      .filter(
        (row) => row.dailyLeaseId === lease && dates.includes(asBusinessDate(row.businessDate)),
      )
      .map((row) => record(lease, row.businessDate));
    return Promise.resolve({
      confirmed,
      totalReceivedMinor: (500000 * confirmed.length).toString(),
    });
  });
  return { state, get, post };
}

function openHome({ get, post }: ReturnType<typeof server>) {
  return renderWithProviders(home(), { get, post });
}

const home = () => (
  <HomeScreen
    onSelectVehicle={vi.fn()}
    onSelectTrip={vi.fn()}
    onSelectParty={vi.fn()}
    onOpenDepositReleases={vi.fn()}
  />
);

/** Another screen, then Home again, with the same query client: what the router does. */
function leaveAndReturn(rerender: ReturnType<typeof openHome>["rerender"]) {
  rerender(<p>Vehicles</p>);
  rerender(home());
}

/** Every card with a day to record. A day's comes once it is read, so that the last is there does not mean the first is. */
const allShown = (count: number) =>
  waitFor(() => {
    expect(screen.getAllByRole("button", { name: /^Paid in full|^Confirm all/ })).toHaveLength(
      count,
    );
  });

/** What each card under "Earlier days" says, in order. */
const cards = () => {
  const section = screen.getByRole("heading", { name: /^Earlier days/ }).closest("section");
  return [...(section?.querySelectorAll(".rounded-md.border") ?? [])].map(
    (card) => card.textContent ?? "",
  );
};
const refetch = (queryClient: ReturnType<typeof openHome>["queryClient"]) =>
  act(() => queryClient.refetchQueries({ queryKey: ["day-record"] }));

afterEach(() => {
  onlineManager.setOnline(true);
});

test("one day of two drivers: the recorded card stays first after a refetch, with no button on it", async () => {
  const user = userEvent.setup();
  const { queryClient } = openHome(server([waiting("A", 2), waiting("B", 1)]));
  await allShown(2);
  await user.click(screen.getAllByRole("button", { name: "Paid in full" })[0] as HTMLElement);

  expect(await screen.findByText("Earlier days · 1")).toBeInTheDocument();
  await refetch(queryClient);
  expect(cards()).toHaveLength(2);
  expect(cards()[0]).toMatch(/^CAB-A.*Driver AConfirmedEarnedRs 5,000Received Rs 5,000$/);
  expect(cards()[1]).toContain("Expected from Driver B");
  expect(screen.getAllByRole("button", { name: "Paid in full" })).toHaveLength(1);
});

test('"Confirm all" of two drivers: the recorded card says who, which days and how much, from the server', async () => {
  const user = userEvent.setup();
  const worker = server([waiting("A", 4), waiting("A", 2), waiting("B", 2), waiting("B", 1)]);
  const { queryClient } = openHome(worker);
  const [first] = await screen.findAllByRole("button", {
    name: "Confirm all 2 at expected amount",
  });
  await user.click(first as HTMLElement);

  expect(await screen.findByText("Earlier days · 2")).toBeInTheDocument();
  await refetch(queryClient);
  expect(cards()[0]).toMatch(
    /^CAB-A · Driver A2 days recordedReceived Rs 10,000Paid in full · \d+ \w+, \d+ \w+$/,
  );
  expect(cards()[1]).toContain("Confirm all 2");
  expect(screen.getAllByRole("button", { name: /^Confirm all/ })).toHaveLength(1);
});

test("the last day recorded: the count and the bell reach nothing, and no message moves the page", async () => {
  const user = userEvent.setup();
  openHome(server([waiting("A", 1)]));
  await user.click(await screen.findByRole("button", { name: "Paid in full" }));

  expect(await screen.findByText("Earlier days · 0")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "What needs attention" })).toBeInTheDocument();
  expect(screen.queryByText("Nothing needs you today")).not.toBeInTheDocument();
});

test.each([
  { what: "a single day", days: [waiting("A", 1)], button: "Paid in full" },
  { what: '"Confirm all"', days: [waiting("A", 2), waiting("A", 1)], button: /^Confirm all 2/ },
])("$what is waiting again on the server: the card is work again", async ({ days, button }) => {
  const user = userEvent.setup();
  const worker = server(days);
  const { queryClient } = openHome(worker);
  await user.click(await screen.findByRole("button", { name: button }));
  await screen.findByText("Earlier days · 0");

  worker.state.waiting = days;
  worker.state.recorded.clear();
  await act(() => queryClient.refetchQueries({ queryKey: ["day-record", "unconfirmed"] }));

  expect(await screen.findByRole("button", { name: button })).toBeInTheDocument();
  expect(screen.getByText(`Earlier days · ${days.length.toString()}`)).toBeInTheDocument();
  expect(cards()).toHaveLength(1);
});

test("a day waiting again whose own read cannot be made is not left showing as recorded", async () => {
  const user = userEvent.setup();
  const worker = server([waiting("A", 1)]);
  const { queryClient } = openHome(worker);
  await user.click(await screen.findByRole("button", { name: "Paid in full" }));
  await screen.findByText("Earlier days · 0");

  worker.state.waiting = [waiting("A", 1)];
  const answer = worker.get.getMockImplementation();
  worker.get.mockImplementation((path: string) =>
    path.startsWith("/api/day-record/")
      ? Promise.reject(new ApiError(500, "INTERNAL_ERROR", "boom", "req-1"))
      : (answer?.(path) as Promise<unknown>),
  );
  await refetch(queryClient);
  // As the list has it (GAP-321), not an error in place of the work.
  expect(await screen.findByRole("button", { name: "Paid in full" })).toBeInTheDocument();
  expect(screen.getByText("Earlier days · 1")).toBeInTheDocument();
  expect(screen.queryByText("Confirmed")).not.toBeInTheDocument();
});

test.each([
  { what: "a single day", days: [waiting("A", 1)], button: "Paid in full" },
  { what: '"Confirm all"', days: [waiting("A", 2), waiting("A", 1)], button: /^Confirm all 2/ },
])("$what fails to save: still actionable, says why, still counted", async ({ days, button }) => {
  const user = userEvent.setup();
  const worker = server(days);
  worker.post.mockRejectedValueOnce(
    new ApiError(409, "PERIOD_CLOSED", "That month is already closed.", "req-1"),
  );
  openHome(worker);
  await user.click(await screen.findByRole("button", { name: button }));

  expect(await screen.findByRole("alert")).toHaveTextContent("That month is already closed.");
  expect(screen.getByText(`Earlier days · ${days.length.toString()}`)).toBeInTheDocument();
  expect(screen.queryByText(/recorded$|^Confirmed/)).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: button }));
  expect(await screen.findByText("Earlier days · 0")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test('"Confirm all" failed, then another day arrives: the list decides what is on the card', async () => {
  const user = userEvent.setup();
  const days = [waiting("A", 3), waiting("A", 2)];
  const worker = server(days);
  worker.post.mockRejectedValueOnce(new ApiError(500, "INTERNAL_ERROR", "Not saved.", "req-1"));
  const { queryClient } = openHome(worker);
  await user.click(await screen.findByRole("button", { name: /^Confirm all 2/ }));
  await screen.findByRole("alert");

  worker.state.waiting = [...days, waiting("A", 1)];
  await refetch(queryClient);
  expect(await screen.findByRole("button", { name: /^Confirm all 3/ })).toBeInTheDocument();
  expect(cards()).toHaveLength(1);
});

test('a single day failed, then others arrive: it keeps its card and its reason, and holds back "Confirm all"', async () => {
  const user = userEvent.setup();
  const worker = server([waiting("A", 3)]);
  worker.post.mockRejectedValueOnce(new ApiError(500, "INTERNAL_ERROR", "Not saved.", "req-1"));
  const { queryClient } = openHome(worker);
  await user.click(await screen.findByRole("button", { name: "Paid in full" }));
  await screen.findByRole("alert");

  worker.state.waiting = [waiting("A", 3), waiting("A", 2), waiting("A", 1)];
  await refetch(queryClient);
  expect(await screen.findByText(/has to be saved first$/)).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("Not saved.");
  expect(cards()).toHaveLength(2);
  expect(screen.queryByRole("button", { name: /^Confirm all/ })).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Paid in full" }));
  expect(await screen.findByRole("button", { name: /^Confirm all 2/ })).toBeInTheDocument();
});

test('"Confirm all" was saved but its answer was lost: no longer waiting, and nothing claimed', async () => {
  const user = userEvent.setup();
  const worker = server([waiting("A", 2), waiting("A", 1)]);
  worker.post.mockRejectedValueOnce(new Error("Failed to fetch"));
  const { queryClient } = openHome(worker);
  await user.click(await screen.findByRole("button", { name: /^Confirm all 2/ }));
  await screen.findByRole("alert");

  worker.state.waiting = [];
  await refetch(queryClient);
  expect(await screen.findByText("No longer waiting")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Confirm all/ })).not.toBeInTheDocument();
});

test('"Confirm all" while offline: "Not yet saved", no button, still counted; recorded once back', async () => {
  const user = userEvent.setup();
  openHome(server([waiting("A", 2), waiting("A", 1)]));
  const button = await screen.findByRole("button", { name: /^Confirm all 2/ });
  onlineManager.setOnline(false);
  await user.click(button);

  expect(await screen.findByText("Not yet saved")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Confirm all/ })).not.toBeInTheDocument();
  expect(screen.getByText("Earlier days · 2")).toBeInTheDocument();
  expect(screen.queryByText("2 days recorded")).not.toBeInTheDocument();

  act(() => {
    onlineManager.setOnline(true);
  });
  expect(await screen.findByText("2 days recorded")).toBeInTheDocument();
  expect(screen.queryByText("Not yet saved")).not.toBeInTheDocument();
});

test('GAP-262: "Confirm all" queued offline across midnight sends the days tapped, and the new day is still work', async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T18:28:00Z") });
  try {
    const user = userEvent.setup();
    const on = (date: string) => ({ ...waiting("A", 0), id: `A-${date}`, businessDate: date });
    const worker = server([on("2026-12-23"), on("2026-12-24")]);
    const { queryClient } = openHome(worker);
    const button = await screen.findByRole("button", { name: /^Confirm all 2/ });
    onlineManager.setOnline(false);
    await user.click(button);
    await screen.findByText("Not yet saved");

    // Past midnight: the 25th is now an earlier day, and Home has drawn the new list.
    vi.setSystemTime(new Date("2026-12-25T18:31:00Z"));
    worker.state.waiting = [...worker.state.waiting, on("2026-12-25")];
    act(() => {
      queryClient.setQueryData(["day-record", "unconfirmed"], worker.state.waiting);
    });
    expect(await screen.findByText("Earlier days · 3")).toBeInTheDocument();
    // The list cannot be read again once back, so only the answer decides what is still work.
    const answerGet = worker.get.getMockImplementation();
    worker.get.mockImplementation((path: string) =>
      path === LIST ? new Promise(() => {}) : (answerGet?.(path) as Promise<unknown>),
    );
    act(() => {
      onlineManager.setOnline(true);
    });

    expect(await screen.findByText("2 days recorded")).toBeInTheDocument();
    expect(worker.post).toHaveBeenCalledOnce();
    expect(worker.post).toHaveBeenCalledWith("/api/day-record/A/confirm-week", {
      dates: ["2026-12-23", "2026-12-24"],
    });
    expect(screen.getByText("Earlier days · 1")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Paid in full" })).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

test("a list read before the write but answered after it does not put the day back", async () => {
  const user = userEvent.setup();
  const worker = server([waiting("A", 1), waiting("B", 1)]);
  const { queryClient } = openHome(worker);
  await allShown(2);

  const before = worker.state.waiting;
  let answer: (rows: UnconfirmedDayRecordRow[]) => void = () => {};
  worker.get.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  );
  const late = queryClient.refetchQueries({ queryKey: ["day-record", "unconfirmed"] });
  await user.click(screen.getAllByRole("button", { name: "Paid in full" })[0] as HTMLElement);
  await screen.findByText("Earlier days · 1");
  await act(async () => {
    answer(before);
    await late;
    // Query tells its observers on a timer; without this the check below runs first.
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  expect(screen.getByText("Earlier days · 1")).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: "Paid in full" })).toHaveLength(1);
});

test("nobody else's write is claimed: a lease with nothing left waiting says so", async () => {
  const user = userEvent.setup();
  const worker = server([waiting("A", 2), waiting("A", 1)]);
  openHome(worker);
  const button = await screen.findByRole("button", { name: /^Confirm all 2/ });
  worker.state.waiting = [];
  await user.click(button);

  expect(await screen.findByText("No longer waiting")).toBeInTheDocument();
  expect(screen.queryByText(/days recorded/)).not.toBeInTheDocument();
  // A trip or a change of driver takes a day off the list too, so nothing here may say "recorded".
  expect(screen.getByText("There is nothing left to record here.")).toBeInTheDocument();
});

test("the recorded card is the server's answer, not the request: fewer days, other amounts", async () => {
  const user = userEvent.setup();
  const worker = server([waiting("A", 3), waiting("A", 2), waiting("A", 1)]);
  worker.post.mockImplementationOnce(() => {
    worker.state.waiting = [];
    return Promise.resolve({
      confirmed: [
        { ...recordOf("A", addDays(today, -3)), earnedMinor: "450050", receivedMinor: "450050" },
        { ...recordOf("A", addDays(today, -2)), earnedMinor: "300000", receivedMinor: "300000" },
      ],
      totalReceivedMinor: "750050",
    });
  });
  openHome(worker);
  await user.click(await screen.findByRole("button", { name: /^Confirm all 3/ }));

  expect(await screen.findByText("2 days recorded")).toBeInTheDocument();
  expect(cards()[0]).toContain("Received Rs 7,500.50");
  expect(cards()[0]).not.toContain("15,000");
});

test("a day the server had paused for a trip is not counted as recorded", async () => {
  const user = userEvent.setup();
  const worker = server([waiting("A", 2), waiting("A", 1)]);
  worker.post.mockImplementationOnce(() => {
    worker.state.waiting = [];
    return Promise.resolve({
      confirmed: [
        recordOf("A", addDays(today, -2)),
        {
          ...recordOf("A", addDays(today, -1)),
          state: "paused_for_trip",
          earnedMinor: "0",
          receivedMinor: "0",
        },
      ],
      totalReceivedMinor: "500000",
    });
  });
  openHome(worker);
  await user.click(await screen.findByRole("button", { name: /^Confirm all 2/ }));

  expect(await screen.findByText("1 day recorded")).toBeInTheDocument();
  expect(screen.getByText("Paid in full: 1 · Excused for trip: 1")).toBeInTheDocument();
});

const LEAVE = [
  { what: "a single day", days: [waiting("A", 2)], button: "Paid in full" },
  { what: '"Confirm all"', days: [waiting("A", 4), waiting("A", 3)], button: /^Confirm all 2/ },
];

test.each(LEAVE)(
  "$what, left and returned to before the answer: still sending, then settles in its place",
  async ({ days, button }) => {
    const user = userEvent.setup();
    const worker = server([...days, waiting("B", 1)]);
    const answerNow = worker.post.getMockImplementation();
    let answer: () => void = () => {};
    worker.post.mockImplementationOnce(
      (path: string, body: unknown) =>
        new Promise((resolve) => {
          answer = () => {
            resolve(answerNow?.(path, body));
          };
        }),
    );
    const { rerender, queryClient } = openHome(worker);
    await allShown(2);
    await user.click(screen.getAllByRole("button", { name: button })[0] as HTMLElement);
    await screen.findByText("Not yet saved");

    leaveAndReturn(rerender);
    await screen.findByText("Expected from Driver B");
    expect(screen.getByText("Not yet saved")).toBeInTheDocument();
    // Driver B's three buttons and no others.
    expect(screen.getAllByRole("button", { name: /^Paid in full|^Confirm all/ })).toHaveLength(1);
    expect(screen.getByText(`Earlier days · ${(days.length + 1).toString()}`)).toBeInTheDocument();

    act(() => {
      answer();
    });
    expect(await screen.findByText("Earlier days · 1")).toBeInTheDocument();
    await refetch(queryClient);
    expect(cards()).toHaveLength(2);
    expect(cards()[0]).toMatch(/^CAB-A.*Received Rs/);
    expect(screen.queryByText("Not yet saved")).not.toBeInTheDocument();
    expect(worker.post).toHaveBeenCalledOnce();
  },
);

test.each(LEAVE)(
  "$what, left and returned to, then refused: actionable again, and says why",
  async ({ days, button }) => {
    const user = userEvent.setup();
    const worker = server(days);
    let refuse: (error: Error) => void = () => {};
    worker.post.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          refuse = reject;
        }),
    );
    const { rerender } = openHome(worker);
    await user.click(await screen.findByRole("button", { name: button }));
    await screen.findByText("Not yet saved");
    leaveAndReturn(rerender);
    await screen.findByText("Not yet saved");

    act(() => {
      refuse(new ApiError(409, "PERIOD_CLOSED", "That month is already closed.", "req-1"));
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("That month is already closed.");
    await user.click(screen.getByRole("button", { name: button }));
    expect(await screen.findByText("Earlier days · 0")).toBeInTheDocument();
    expect(cards()).toHaveLength(1);
  },
);

test("recorded cards take up none of the three places for work still to do", async () => {
  const user = userEvent.setup();
  openHome(server(["A", "B", "C", "D", "E"].map((lease, i) => waiting(lease, 5 - i))));
  for (const left of [4, 3, 2]) {
    await user.click((await screen.findAllByRole("button", { name: "Paid in full" }))[0] as never);
    await screen.findByText(`Earlier days · ${left.toString()}`);
  }
  expect(cards()).toHaveLength(5);
  expect(await screen.findAllByRole("button", { name: "Paid in full" })).toHaveLength(2);
  expect(cards().map((card) => card.slice(0, 5))).toEqual([
    "CAB-A",
    "CAB-B",
    "CAB-C",
    "CAB-D",
    "CAB-E",
  ]);
});

test("the first tap after midnight, on a Home left open since before it, keeps its card", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T18:00:00Z") });
  try {
    const user = userEvent.setup();
    openHome(
      server([
        { ...waiting("A", 1), businessDate: "2026-12-23" },
        { ...waiting("B", 1), businessDate: "2026-12-24" },
        { ...waiting("C", 1), businessDate: "2026-12-24" },
      ]),
    );
    await allShown(3);
    await user.click(screen.getAllByRole("button", { name: "Paid in full" })[0] as HTMLElement);
    await screen.findByText("Earlier days · 2");

    // Past midnight in Colombo. Nothing has drawn Home again yet: the tap does.
    vi.setSystemTime(new Date("2026-12-25T18:45:00Z"));
    await user.click(screen.getAllByRole("button", { name: "Paid in full" })[0] as HTMLElement);
    await screen.findByText("Earlier days · 1");
    expect(cards().map((card) => card.slice(0, 5))).toEqual(["CAB-A", "CAB-B", "CAB-C"]);
  } finally {
    vi.useRealTimers();
  }
});

test("a new business date ends it", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T18:00:00Z") });
  try {
    const user = userEvent.setup();
    const worker = server([
      { ...waiting("A", 1), businessDate: "2026-12-24" },
      { ...waiting("B", 1), businessDate: "2026-12-24" },
    ]);
    const { queryClient } = openHome(worker);
    await allShown(2);
    await user.click(screen.getAllByRole("button", { name: "Paid in full" })[0] as HTMLElement);
    await screen.findByText("Earlier days · 1");
    expect(cards()).toHaveLength(2);

    // 23:30 on the 25th in Colombo was 18:00Z; this is past midnight there.
    vi.setSystemTime(new Date("2026-12-25T18:45:00Z"));
    worker.state.waiting = [
      ...worker.state.waiting,
      { ...waiting("C", 1), businessDate: "2026-12-25" },
    ];
    await refetch(queryClient);
    await waitFor(() => expect(cards()).toHaveLength(2));
    expect(within(document.body).queryByText(/CAB-A/)).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

const leaseA: ActiveDailyLeaseRow = {
  id: "A",
  vehicleId: "v-A",
  vehicleRegistration: "CAB-A",
  vehicleType: "Bus",
  driverId: "d-A",
  driverName: "Driver A",
  dailyLeaseAmountMinor: "500000",
};

test.each([
  {
    what: "an earlier day",
    leases: [],
    before: ["2026-12-24"],
    after: ["2026-12-24", "2026-12-25"],
    sent: "2026-12-24",
    listed: 2,
    left: 1,
  },
  {
    what: "today's card",
    leases: [leaseA],
    before: ["2026-12-22", "2026-12-23"],
    after: ["2026-12-22", "2026-12-23", "2026-12-25"],
    sent: "2026-12-25",
    listed: 2,
    left: 2,
  },
])(
  "$what unanswered across midnight: no second action can be sent for it, and it settles",
  async ({ leases, before, after, sent, listed, left }) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T18:28:00Z") });
    try {
      const user = userEvent.setup();
      const on = (date: string) => ({ ...waiting("A", 0), id: `A-${date}`, businessDate: date });
      const worker = server(before.map(on), leases);
      const answerNow = worker.post.getMockImplementation();
      let answer: () => void = () => {};
      worker.post.mockImplementationOnce(
        (path: string, body: unknown) =>
          new Promise((resolve) => {
            answer = () => {
              resolve(answerNow?.(path, body));
            };
          }),
      );
      const { queryClient } = openHome(worker);
      await user.click(await screen.findByRole("button", { name: "Didn't run" }));
      await user.click(await screen.findByRole("button", { name: "Breakdown" }));
      await screen.findByText("Not yet saved");

      vi.setSystemTime(new Date("2026-12-25T18:31:00Z"));
      worker.state.waiting = after.map(on);
      await refetch(queryClient);
      expect(await screen.findByText(`Earlier days · ${listed.toString()}`)).toBeInTheDocument();
      expect(screen.getByText("Not yet saved")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Confirm all/ })).not.toBeInTheDocument();

      act(() => {
        answer();
      });
      expect(await screen.findByText(`Earlier days · ${left.toString()}`)).toBeInTheDocument();
      await refetch(queryClient);
      expect(screen.queryByText("Not yet saved")).not.toBeInTheDocument();
      // The recorded card is still there, dated the day it was sent for.
      expect(screen.getByText(new RegExp(`CAB-A · .*${sent.slice(-2)} Dec$`))).toBeInTheDocument();
      expect(worker.post).toHaveBeenCalledOnce();
      expect(worker.post).toHaveBeenCalledWith(
        CONFIRM_ONE,
        expect.objectContaining({ businessDate: sent, action: "did_not_run" }),
      );
    } finally {
      vi.useRealTimers();
    }
  },
);

test("today's card tapped while the list is still being read: the list still arrives", async () => {
  const user = userEvent.setup();
  const worker = server([waiting("B", 1)], [leaseA]);
  const answerGet = worker.get.getMockImplementation();
  let list: () => void = () => {};
  worker.get.mockImplementation((path: string) =>
    path === LIST
      ? new Promise((resolve) => {
          list = () => {
            resolve([waiting("B", 1)]);
          };
        })
      : (answerGet?.(path) as Promise<unknown>),
  );
  openHome(worker);
  await user.click(await screen.findByRole("button", { name: "Paid in full" }));
  await screen.findByText("Confirmed");
  act(() => {
    list();
  });
  expect(await screen.findByText("Earlier days · 1")).toBeInTheDocument();
});

test("today's card unanswered, Home left before midnight and opened after it: still one card, still sending", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T18:28:00Z") });
  try {
    const user = userEvent.setup();
    const worker = server([], [leaseA]);
    const answerNow = worker.post.getMockImplementation();
    let answer: () => void = () => {};
    worker.post.mockImplementationOnce(
      (path: string, body: unknown) =>
        new Promise((resolve) => {
          answer = () => {
            resolve(answerNow?.(path, body));
          };
        }),
    );
    const { rerender, queryClient } = openHome(worker);
    await user.click(await screen.findByRole("button", { name: "Paid in full" }));
    await screen.findByText("Not yet saved");
    rerender(<p>Vehicles</p>);

    vi.setSystemTime(new Date("2026-12-25T18:31:00Z"));
    const on = (date: string) => ({ ...waiting("A", 0), id: `A-${date}`, businessDate: date });
    worker.state.waiting = [on("2026-12-24"), on("2026-12-25")];
    rerender(home());
    await refetch(queryClient);
    expect(await screen.findByText("Earlier days · 2")).toBeInTheDocument();
    expect(screen.getAllByText("Not yet saved")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /^Confirm all/ })).not.toBeInTheDocument();

    act(() => {
      answer();
    });
    expect(await screen.findByText("Earlier days · 1")).toBeInTheDocument();
    expect(cards()).toHaveLength(2);
    expect(worker.post).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

test("GAP-349: recording a day after midnight has the new day's list read, and the old one stays until it lands", async () => {
  const midnight = Date.parse(`${today}T18:30:00Z`);
  vi.useFakeTimers({ toFake: ["Date"], now: midnight - 60_000 });
  const user = userEvent.setup();
  const bus = (n: string): ActiveDailyLeaseRow => ({
    id: n,
    vehicleId: `v-${n}`,
    vehicleRegistration: `CAB-${n}`,
    vehicleType: "Bus",
    driverId: `d-${n}`,
    driverName: `Driver ${n}`,
    dailyLeaseAmountMinor: "500000",
  });
  const { get, post } = server([]);
  let answer: (rows: ActiveDailyLeaseRow[]) => void = () => undefined;
  const lists: (() => Promise<ActiveDailyLeaseRow[]>)[] = [
    () => Promise.resolve([bus("a"), bus("c")]),
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  ];
  let asked = 0;
  const read = vi.fn((path: string): Promise<unknown> => {
    if (path !== "/api/daily-lease") return get(path) as Promise<unknown>;
    asked += 1;
    return lists[asked - 1]?.() ?? Promise.resolve([]);
  });
  renderWithProviders(home(), { get: read as never, post });
  await waitFor(() =>
    expect(screen.getAllByRole("button", { name: "Paid in full" })).toHaveLength(2),
  );
  const [paid] = screen.getAllByRole("button", { name: "Paid in full" });
  expect(asked).toBe(1);

  vi.setSystemTime(midnight + 60_000);
  await user.click(paid as HTMLElement);
  await waitFor(() => expect(asked).toBe(2));
  expect(post.mock.calls[0]?.[1]).toMatchObject({ businessDate: today });
  expect(screen.getAllByText(/CAB-a/).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/CAB-c/).length).toBeGreaterThan(0);
  // Off yesterday, running today.
  await act(async () => {
    answer([bus("b")]);
    await Promise.resolve();
  });
  expect((await screen.findAllByText(/CAB-b/)).length).toBeGreaterThan(0);
  expect(screen.queryByText(/CAB-c/)).not.toBeInTheDocument();
  vi.useRealTimers();
});

/** GAP-398: one of several waiting days, answered by itself from the group's card. */
const OPEN = "Record a day by itself";
const sheet = () => screen.getByRole("dialog", { name: OPEN });
const rowsOfSheet = () =>
  within(within(sheet()).getByRole("list", { name: "Days" })).getAllByRole("button");
const dayRow = (nth: number) => rowsOfSheet()[nth] as HTMLElement;
const dateOf = (daysAgo: number) => addDays(today, -daysAgo);
const closeSheet = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(within(sheet()).getByRole("button", { name: "Close" }));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
};
const threeDays = () => [waiting("A", 3), waiting("A", 2), waiting("A", 1)];

test("GAP-398: the days are listed by date and driver with their amounts, and no day's buttons show until one is chosen", async () => {
  const user = userEvent.setup();
  openHome(server(threeDays()));
  await user.click(await screen.findByRole("button", { name: OPEN }));
  expect(rowsOfSheet()).toHaveLength(3);
  for (const row of rowsOfSheet()) {
    expect(row).toHaveAccessibleName(/\d.*, Driver A,?\s?Rs 5,000$/);
    expect(row).toHaveAttribute("aria-pressed", "false");
  }
  expect(within(sheet()).queryByRole("button", { name: "Paid in full" })).not.toBeInTheDocument();
  // Room for the card of every day, not of the first only.
  expect(within(sheet()).getAllByText("Expected from Driver A")).toHaveLength(3);

  await user.click(dayRow(1));
  expect(dayRow(1)).toHaveAttribute("aria-pressed", "true");
  expect(
    await within(sheet()).findByRole("button", { name: "Paid in full" }),
  ).toHaveAccessibleDescription(/^CAB-A · .*Expected from Driver A$/);
});

test('GAP-398: one day of three "Didn\'t run": it leaves the count, the total and the request, and the sheet stays', async () => {
  const user = userEvent.setup();
  const worker = server([...threeDays(), waiting("B", 1)]);
  openHome(worker);
  await user.click(await screen.findByRole("button", { name: OPEN }));
  await user.click(dayRow(1));
  await user.click(await within(sheet()).findByRole("button", { name: "Didn't run" }));
  await user.click(await screen.findByRole("button", { name: "Breakdown" }));
  await waitFor(() => {
    expect(dayRow(1)).toHaveTextContent("Didn't run");
  });
  expect(within(sheet()).queryByRole("button", { name: "Paid in full" })).not.toBeInTheDocument();
  await closeSheet(user);

  expect(screen.getByText("Earlier days · 3")).toBeInTheDocument();
  expect(cards()).toHaveLength(2);
  expect(cards()[0]).toMatch(/^CAB-A · Driver A2 days waiting.*Rs 10,000Confirm all 2/);
  await user.click(screen.getByRole("button", { name: /^Confirm all 2/ }));
  expect(await screen.findByText("3 days recorded")).toBeInTheDocument();
  expect(worker.post).toHaveBeenLastCalledWith("/api/day-record/A/confirm-week", {
    dates: [dateOf(3), dateOf(1)],
  });
  // One card for the three, saying what the server recorded of each.
  expect(cards()).toHaveLength(2);
  expect(cards()[0]).toMatch(/Received Rs 10,000.*Didn't run: 1 · Paid in full: 2$/);
});

test('GAP-398: offline, a day is answered with nothing read for it, "Confirm all" waits, and both go through once back', async () => {
  const user = userEvent.setup();
  const worker = server(threeDays());
  openHome(worker);
  const open = await screen.findByRole("button", { name: OPEN });
  onlineManager.setOnline(false);
  await user.click(open);
  await user.click(dayRow(0));
  await user.click(await within(sheet()).findByRole("button", { name: "Paid in full" }));
  await waitFor(() => {
    expect(dayRow(0)).toHaveTextContent("Not yet saved");
  });
  expect(within(sheet()).queryByRole("button", { name: "Paid in full" })).not.toBeInTheDocument();
  // Another day can be answered meanwhile.
  await user.click(dayRow(2));
  expect(await within(sheet()).findByRole("button", { name: "Paid in full" })).toBeInTheDocument();
  await closeSheet(user);
  expect(screen.getByText(/has to be saved first$/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Confirm/ })).not.toBeInTheDocument();
  // Its words stay, unseen, for the height they took.
  expect(screen.getByText(/^Confirm all 2 at/)).toHaveAttribute("aria-hidden", "true");
  expect(screen.getByText("Earlier days · 3")).toBeInTheDocument();
  expect(worker.post).not.toHaveBeenCalled();

  act(() => {
    onlineManager.setOnline(true);
  });
  expect(await screen.findByRole("button", { name: /^Confirm all 2/ })).toBeInTheDocument();
  expect(worker.post).toHaveBeenCalledOnce();
});

test("GAP-398: refused after the sheet was closed: Home says which day, the sheet says why, and a second try settles it", async () => {
  const user = userEvent.setup();
  const worker = server(threeDays());
  let refuse = () => {};
  worker.post.mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      refuse = () => {
        reject(new ApiError(409, "PERIOD_CLOSED", "That month is already closed.", "req-1"));
      };
    }),
  );
  openHome(worker);
  await user.click(await screen.findByRole("button", { name: OPEN }));
  await user.click(dayRow(2));
  await user.click(await within(sheet()).findByRole("button", { name: "Paid in full" }));
  await closeSheet(user);
  refuse();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /^\d+ \w+ was not saved\. Open it to see why\.$/,
  );
  expect(screen.queryByRole("button", { name: /^Confirm/ })).not.toBeInTheDocument();
  expect(screen.getByText("2 days waiting", { exact: false })).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: OPEN }));
  expect(dayRow(2)).toHaveTextContent("Not saved");
  await user.click(dayRow(2));
  expect(await within(sheet()).findByRole("alert")).toHaveTextContent(
    "That month is already closed.",
  );
  // Under that day, by its date, whichever is chosen: if it went, the days below would move.
  await user.click(dayRow(1));
  expect(await within(sheet()).findByRole("button", { name: "Paid in full" })).toBeInTheDocument();
  const day = dayRow(2).closest("li") as HTMLElement;
  expect(within(day).getByRole("alert")).toHaveTextContent(/^\w+,? \d+ \w+: That month is/);
  await user.click(dayRow(2));
  await user.click(within(sheet()).getByRole("button", { name: "Paid in full" }));
  await waitFor(() => {
    expect(dayRow(2)).toHaveTextContent("Paid in full");
  });
  await closeSheet(user);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Confirm all 2/ })).toBeInTheDocument();
});

test("GAP-398: the last day of the group is confirmed from the same button, by its date", async () => {
  const user = userEvent.setup();
  const worker = server([waiting("A", 2), waiting("A", 1)]);
  openHome(worker);
  await user.click(await screen.findByRole("button", { name: OPEN }));
  await user.click(dayRow(0));
  await user.click(await within(sheet()).findByRole("button", { name: "Paid in full" }));
  await waitFor(() => {
    expect(dayRow(0)).toHaveTextContent("Paid in full");
  });
  await closeSheet(user);
  // Not another day card, whose "Paid in full" would land on this one's buttons.
  expect(screen.queryByRole("button", { name: "Paid in full" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: /^Confirm \d+ \w+ at expected amount$/ }));
  expect(await screen.findByText("2 days recorded")).toBeInTheDocument();
  expect(worker.post).toHaveBeenLastCalledWith("/api/day-record/A/confirm-week", {
    dates: [dateOf(1)],
  });
});

test("GAP-398: every day answered by itself: the sheet stays open over it, and the card then says what was recorded", async () => {
  const user = userEvent.setup();
  const { queryClient } = openHome(server([waiting("A", 2), waiting("A", 1)]));
  await user.click(await screen.findByRole("button", { name: OPEN }));
  for (const nth of [0, 1]) {
    await user.click(dayRow(nth));
    await user.click(await within(sheet()).findByRole("button", { name: "Paid in full" }));
    await waitFor(() => {
      expect(dayRow(nth)).toHaveTextContent("Paid in full");
    });
  }
  await refetch(queryClient);
  expect(rowsOfSheet()).toHaveLength(2);
  await closeSheet(user);
  expect(screen.getByText("Earlier days · 0")).toBeInTheDocument();
  expect(cards()).toHaveLength(1);
  expect(cards()[0]).toMatch(/2 days recorded.*Received Rs 10,000/);
  expect(screen.queryByRole("button", { name: OPEN })).not.toBeInTheDocument();
});

test("GAP-398: Home left and opened again before the answer: still the group's card, still waiting, and it settles", async () => {
  const user = userEvent.setup();
  const worker = server([waiting("A", 2), waiting("A", 1)]);
  const { rerender } = openHome(worker);
  const open = await screen.findByRole("button", { name: OPEN });
  onlineManager.setOnline(false);
  await user.click(open);
  await user.click(dayRow(0));
  await user.click(await within(sheet()).findByRole("button", { name: "Paid in full" }));
  await closeSheet(user);
  leaveAndReturn(rerender);

  expect(await screen.findByText(/has to be saved first$/)).toBeInTheDocument();
  expect(cards()).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Paid in full" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: OPEN }));
  await user.click(dayRow(0));
  expect(within(sheet()).queryByRole("button", { name: "Paid in full" })).not.toBeInTheDocument();
  await closeSheet(user);
  act(() => {
    onlineManager.setOnline(true);
  });
  expect(
    await screen.findByRole("button", { name: /^Confirm \d+ \w+ at expected amount$/ }),
  ).toBeInTheDocument();
  expect(worker.post).toHaveBeenCalledOnce();
});

test("GAP-398: the other days go while the sheet is open: it stays, with the day being answered", async () => {
  const user = userEvent.setup();
  const worker = server([waiting("A", 2), waiting("A", 1)]);
  const { queryClient } = openHome(worker);
  await user.click(await screen.findByRole("button", { name: OPEN }));
  await user.click(dayRow(1));
  await user.click(await within(sheet()).findByRole("button", { name: "Something else" }));
  worker.state.waiting = [waiting("A", 1)];
  await refetch(queryClient);
  expect(screen.getByRole("dialog", { name: "Something else" })).toBeInTheDocument();
  worker.state.waiting = [];
  await refetch(queryClient);
  expect(screen.getByRole("dialog", { name: "Something else" })).toBeInTheDocument();
});

test("GAP-398: midnight passes with the sheet open and a day answered: nothing goes from under it", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T18:28:00Z") });
  try {
    const user = userEvent.setup();
    const on = (date: string) => ({ ...waiting("A", 0), id: `A-${date}`, businessDate: date });
    const worker = server([on("2026-12-23"), on("2026-12-24")]);
    const { queryClient } = openHome(worker);
    await user.click(await screen.findByRole("button", { name: OPEN }));
    await user.click(dayRow(0));
    await user.click(await within(sheet()).findByRole("button", { name: "Didn't run" }));
    await user.click(await screen.findByRole("button", { name: "Breakdown" }));
    await waitFor(() => {
      expect(dayRow(0)).toHaveTextContent("Didn't run");
    });

    vi.setSystemTime(new Date("2026-12-25T18:32:00Z"));
    worker.state.waiting = [...worker.state.waiting, on("2026-12-25")];
    await refetch(queryClient);
    await waitFor(() => {
      expect(rowsOfSheet().map((row) => row.textContent)).toEqual([
        expect.stringMatching(/23 Dec.*Didn't run$/),
        expect.stringMatching(/24 Dec.*Rs 5,000$/),
        expect.stringMatching(/25 Dec.*Rs 5,000$/),
      ]);
    });
    await closeSheet(user);
    // Closing is not what lets go of the day answered before midnight.
    await user.click(screen.getByRole("button", { name: /^Confirm all 2/ }));
    expect(await screen.findByText("3 days recorded")).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

test('GAP-398: "Confirm all" refused, then each day answered by itself: one card, not a second for the days it named', async () => {
  const user = userEvent.setup();
  const worker = server([waiting("A", 2), waiting("A", 1)]);
  worker.post.mockRejectedValueOnce(new ApiError(500, "INTERNAL_ERROR", "Not saved.", "req-1"));
  openHome(worker);
  await user.click(await screen.findByRole("button", { name: /^Confirm all 2/ }));
  await screen.findByRole("alert");
  await user.click(screen.getByRole("button", { name: OPEN }));
  for (const nth of [0, 1]) {
    await user.click(dayRow(nth));
    await user.click(await within(sheet()).findByRole("button", { name: "Paid in full" }));
    await waitFor(() => {
      expect(dayRow(nth)).toHaveTextContent("Paid in full");
    });
  }
  await closeSheet(user);
  expect(cards()).toHaveLength(1);
  expect(cards()[0]).toMatch(/2 days recorded/);
});

test("GAP-398: a day whose answer was lost may have been saved, on its row, on Home and in the sheet alike", async () => {
  const user = userEvent.setup();
  const worker = server(threeDays());
  worker.post.mockRejectedValueOnce(new NoAnswerError(new TypeError("Failed to fetch")));
  openHome(worker);
  await user.click(await screen.findByRole("button", { name: OPEN }));
  await user.click(dayRow(0));
  await user.click(await within(sheet()).findByRole("button", { name: "Paid in full" }));
  expect(await within(sheet()).findByRole("alert")).toHaveTextContent(/may have been saved/);
  expect(dayRow(0)).toHaveTextContent("May have been saved");
  expect(dayRow(0)).not.toHaveTextContent("Not saved");
  await closeSheet(user);
  expect(screen.getByRole("alert")).toHaveTextContent(
    /^\d+ \w+ may have been saved\. Open it to check\.$/,
  );
});

test("GAP-398: a day on its way does not show on the card of the next one chosen", async () => {
  const user = userEvent.setup();
  const worker = server(threeDays());
  worker.post.mockReturnValueOnce(new Promise(() => undefined));
  openHome(worker);
  await user.click(await screen.findByRole("button", { name: OPEN }));
  await user.click(dayRow(0));
  await user.click(await within(sheet()).findByRole("button", { name: "Paid in full" }));
  await user.click(dayRow(1));
  await user.click(await within(sheet()).findByRole("button", { name: "Paid in full" }));
  expect(worker.post).toHaveBeenCalledTimes(2);
  expect(worker.post).toHaveBeenLastCalledWith(
    CONFIRM_ONE,
    expect.objectContaining({ businessDate: dateOf(2) }),
  );
});

test("GAP-398: both buttons of a group's card say whose days they are for", async () => {
  openHome(server([...threeDays(), waiting("B", 2), waiting("B", 1)]));
  await screen.findAllByRole("button", { name: OPEN });
  for (const name of [OPEN, /^Confirm all/]) {
    const [first, second] = screen.getAllByRole("button", { name });
    expect(first).toHaveAccessibleDescription("CAB-A · Driver A");
    expect(second).toHaveAccessibleDescription("CAB-B · Driver B");
  }
});

test("GAP-398: once on screen as a group, a refresh that leaves one day does not make it a day card, until Home is left", async () => {
  const worker = server([waiting("A", 2), waiting("A", 1)]);
  const { queryClient, rerender } = openHome(worker);
  await screen.findByRole("button", { name: /^Confirm all 2/ });
  worker.state.waiting = [waiting("A", 1)];
  await refetch(queryClient);
  expect(await screen.findByText("Earlier days · 1")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: OPEN })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Confirm \d+ \w+ at/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Paid in full" })).not.toBeInTheDocument();

  rerender(<p>Vehicles</p>);
  rerender(home());
  expect(await screen.findByRole("button", { name: "Paid in full" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: OPEN })).not.toBeInTheDocument();
});

test('GAP-398: an older day arriving takes neither the open sheet nor its card, and "Show all" opens nothing', async () => {
  const user = userEvent.setup();
  const two = (n: string) => [waiting(n, 3), waiting(n, 2)];
  const worker = server([...two("A"), ...two("B"), ...two("C")]);
  const { queryClient } = openHome(worker);
  await user.click((await screen.findAllByRole("button", { name: OPEN }))[2] as HTMLElement);
  await user.click(dayRow(0));
  worker.state.waiting = [waiting("D", 9), ...worker.state.waiting];
  await refetch(queryClient);
  expect(within(sheet()).getByText("CAB-C · Driver C")).toBeInTheDocument();
  expect(dayRow(0)).toHaveAttribute("aria-pressed", "true");
  await closeSheet(user);
  expect(cards()).toHaveLength(3);
  expect(cards()[2]).toMatch(/^CAB-C/);
  await user.click(screen.getByRole("button", { name: /^Show all/ }));
  expect(cards()).toHaveLength(4);
  expect(cards()[3]).toMatch(/^CAB-D/);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("GAP-398: the sheet of a fourth card stays when a recorded day waits again and leaves room for three", async () => {
  const user = userEvent.setup();
  const two = (n: string) => [waiting(n, 3), waiting(n, 2)];
  const all = [waiting("A", 4), ...two("B"), ...two("C"), ...two("D")];
  const worker = server(all);
  const { queryClient } = openHome(worker);
  await user.click(await screen.findByRole("button", { name: "Paid in full" }));
  await waitFor(() => {
    expect(cards()).toHaveLength(4);
  });
  await user.click(screen.getAllByRole("button", { name: OPEN })[2] as HTMLElement);
  worker.state.waiting = all;
  await refetch(queryClient);
  expect(await screen.findByText("Earlier days · 7")).toBeInTheDocument();
  expect(within(sheet()).getByText("CAB-D · Driver D")).toBeInTheDocument();
});

test("GAP-398: a group with every day answered keeps its place when the next card is recorded", async () => {
  const user = userEvent.setup();
  openHome(server([waiting("A", 3), waiting("A", 2), waiting("B", 1)]));
  await user.click(await screen.findByRole("button", { name: OPEN }));
  for (const nth of [0, 1]) {
    await user.click(dayRow(nth));
    await user.click(await within(sheet()).findByRole("button", { name: "Paid in full" }));
    await waitFor(() => {
      expect(dayRow(nth)).toHaveTextContent("Paid in full");
    });
  }
  await closeSheet(user);
  await user.click(screen.getByRole("button", { name: "Paid in full" }));
  expect(await screen.findByText("Earlier days · 0")).toBeInTheDocument();
  expect(cards()[0]).toMatch(/^CAB-A/);
  expect(cards()[1]).toMatch(/^CAB-B/);
});
