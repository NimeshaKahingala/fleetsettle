import { addDays, businessToday } from "@fleetsettle/shared";
import type {
  ActiveDailyLeaseRow,
  DayRecordResponse,
  UnconfirmedDayRecordRow,
} from "@fleetsettle/shared/schemas";
import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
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
  const record = (lease: string, date: string): DayRecordResponse => {
    const day = recordOf(lease, date);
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
      const { dailyLeaseId, businessDate } = body as DayRecordResponse;
      return Promise.resolve(record(dailyLeaseId, businessDate));
    }
    const lease = path.split("/")[3] ?? "";
    const confirmed = state.waiting
      .filter((row) => row.dailyLeaseId === lease)
      .map((row) => record(lease, row.businessDate));
    return Promise.resolve({
      confirmed,
      totalReceivedMinor: (500000 * confirmed.length).toString(),
    });
  });
  return { state, get, post };
}

function openHome({ get, post }: ReturnType<typeof server>) {
  return renderWithProviders(
    <HomeScreen
      onSelectVehicle={vi.fn()}
      onSelectTrip={vi.fn()}
      onSelectParty={vi.fn()}
      onOpenDepositReleases={vi.fn()}
    />,
    { get, post },
  );
}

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
  await screen.findByText("Expected from Driver B");
  await user.click(screen.getAllByRole("button", { name: "Paid in full" })[0] as HTMLElement);

  expect(await screen.findByText("Earlier days · 1")).toBeInTheDocument();
  await refetch(queryClient);
  expect(cards()).toHaveLength(2);
  expect(cards()[0]).toMatch(/^CAB-A.*Driver AConfirmedEarnedRs 5,000$/);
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
    /^CAB-A · Driver A2 days recordedRs 10,000Paid in full · \d+ \w+, \d+ \w+$/,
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

test.each([
  { what: "a single day", days: [waiting("A", 2)], button: "Paid in full" },
  { what: '"Confirm all"', days: [waiting("A", 3), waiting("A", 2)], button: /^Confirm all 2/ },
])(
  "$what failed, then another day arrives: the list decides what is on the card",
  async ({ days, button }) => {
    const user = userEvent.setup();
    const worker = server(days);
    worker.post.mockRejectedValueOnce(new ApiError(500, "INTERNAL_ERROR", "Not saved.", "req-1"));
    const { queryClient } = openHome(worker);
    await user.click(await screen.findByRole("button", { name: button }));
    await screen.findByRole("alert");

    worker.state.waiting = [...days, waiting("A", 1)];
    await refetch(queryClient);
    const all = `Confirm all ${(days.length + 1).toString()} at expected amount`;
    expect(await screen.findByRole("button", { name: all })).toBeInTheDocument();
    expect(cards()).toHaveLength(1);
  },
);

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

test("a list read before the write but answered after it does not put the day back", async () => {
  const user = userEvent.setup();
  const worker = server([waiting("A", 1), waiting("B", 1)]);
  const { queryClient } = openHome(worker);
  await screen.findByText("Expected from Driver B");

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
    await screen.findByText("Expected from Driver B");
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
