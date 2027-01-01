import type { SessionResponse, VehicleResponse } from "@fleetsettle/shared/schemas";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { ApiError, MAY_HAVE_BEEN_SAVED, NoAnswerError } from "../lib/api.js";
import { leaveScreen, watchEntryFields } from "../lib/entryOnScreen.js";
import { createAppQueryClient } from "../lib/queryClient.js";
import { renderWithRouter } from "../test/renderWithRouter.js";

/**
 * GAP-343 and GAP-321: the whole app, with its own query client, on returning
 * to a tab whose reads now fail.
 */
const session: SessionResponse = {
  userId: "u1",
  isPlatformAdmin: false,
  businesses: [{ businessId: "b1", name: "Test Fleet", role: "owner_manager" }],
  pendingRequest: null,
  hadMembership: true,
};
const vehicle: VehicleResponse = {
  id: "v1",
  registration: "NB-1234",
  vehicleType: "Bus",
  lifecycle: "active",
  serviceIntervalKm: null,
  arrangement: "B",
};
const DRIVER = { id: "d1", name: "Sunil", mobile: null };

const signedOut = () => new ApiError(401, "INVALID_TOKEN", "Invalid token", "r");
const connectionDead = () => new TypeError("Failed to fetch");
const ENDS = [
  ["signed out", signedOut, /You've been signed out\. What is shown was read on/],
  ["the connection dead", connectionDead, /Couldn't refresh\. What is shown was read on/],
] as const;

function openApp(address: string, leases: unknown[] = []) {
  const line: {
    fault: (() => Error) | null;
    hangs: string | null;
    reads: string[];
    leases: unknown[];
  } = {
    fault: null,
    hangs: null,
    reads: [],
    leases,
  };
  const get = (path: string): Promise<unknown> => {
    line.reads.push(path);
    if (line.fault !== null) return Promise.reject(line.fault());
    if (path === line.hangs) return new Promise(() => undefined);
    if (path === "/api/daily-lease") return Promise.resolve(line.leases);
    if (path.startsWith("/api/daily-lease/")) return Promise.resolve(line.leases[0]);
    if (path.startsWith("/api/day-record/")) {
      return Promise.reject(new ApiError(404, "NOT_FOUND", "not recorded", "r"));
    }
    if (path === "/api/session") return Promise.resolve(session);
    if (path === "/api/vehicle/v1") return Promise.resolve(vehicle);
    if (path === "/api/vehicle") return Promise.resolve([vehicle]);
    if (path === "/api/driver") return Promise.resolve([DRIVER]);
    return Promise.resolve([]);
  };
  const post = vi.fn(() => Promise.reject(new NoAnswerError(connectionDead())));
  const client = createAppQueryClient(() => get("/api/session"));
  renderWithRouter(address, { get: get as never, post }, client);
  return { line, post };
}

/** What the browser says when the person is back on the tab. */
const comeBack = () => {
  act(() => {
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
};
const user = userEvent.setup();

async function fillIn() {
  await user.click(await screen.findByRole("button", { name: "Choose driver" }));
  await user.click(await screen.findByText("Sunil"));
  await user.click(screen.getByRole("button", { name: "Enter daily lease amount" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
}
const formIsThere = () => {
  expect(screen.getByRole("button", { name: /Sunil/ }).closest(".covered")).toBeNull();
  expect(screen.getByRole("button", { name: "Rs 0.05" })).toBeInTheDocument();
};

beforeAll(watchEntryFields);
afterEach(() => {
  leaveScreen();
  vi.restoreAllMocks();
});

test.each(ENDS)(
  "GAP-343: Start daily lease saved with no answer, then back to the tab with %s: the entry and the sentence stay, and again once the server is back",
  async (_, fault, words) => {
    const { line, post } = openApp("/vehicles/v1/daily-lease/new");
    await fillIn();
    line.fault = fault;
    line.reads = [];
    await user.click(screen.getByRole("button", { name: "Start daily lease" }));
    expect(await screen.findByText(MAY_HAVE_BEEN_SAVED)).toBeInTheDocument();

    comeBack();
    expect(await screen.findByText(words)).toBeInTheDocument();
    formIsThere();
    expect(screen.getByText(MAY_HAVE_BEEN_SAVED)).toBeInTheDocument();
    // The one small question, and nothing the screen shows.
    expect(new Set(line.reads)).toEqual(new Set(["/api/session"]));

    line.fault = null;
    comeBack();
    await waitFor(() => expect(line.reads).toContain("/api/vehicle/v1"));
    await waitFor(() => expect(screen.queryByText(words)).toBeNull(), { timeout: 3_000 });
    formIsThere();
    expect(screen.getByText(MAY_HAVE_BEEN_SAVED)).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
  },
);

test("GAP-343: the fuel sheet keeps its entry and the sentence, and nothing is read behind it", async () => {
  const { line } = openApp("/");
  await user.click(await screen.findByRole("button", { name: "Add" }));
  await user.click(await screen.findByRole("button", { name: /^Fuel/ }));
  const sheet = await screen.findByRole("dialog", { name: "Log a fuel fill" });
  if (within(sheet).queryByRole("button", { name: /Choose vehicle/ }) !== null) {
    await user.click(within(sheet).getByRole("button", { name: /Choose vehicle/ }));
    await user.click(await screen.findByText("NB-1234"));
  }
  await user.click(within(sheet).getByRole("button", { name: "Enter amount" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  line.fault = signedOut;
  line.reads = [];
  await user.click(
    within(sheet).getByRole("button", { name: /Save fuel|Record fuel|Log fuel|Save/ }),
  );
  expect(await within(sheet).findByText(MAY_HAVE_BEEN_SAVED)).toBeInTheDocument();
  comeBack();
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(line.reads).toEqual([]);
  line.fault = null;
  comeBack();
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(line.reads).toEqual([]);
  expect(within(sheet).getByRole("button", { name: "Rs 0.05" })).toBeInTheDocument();
  expect(within(sheet).getByText(MAY_HAVE_BEEN_SAVED)).toBeInTheDocument();
});

test("GAP-321: with no save at all, signed out on coming back leaves the filled-in form", async () => {
  const { line } = openApp("/vehicles/v1/daily-lease/new");
  await fillIn();
  line.fault = signedOut;
  line.reads = [];
  comeBack();
  expect(await screen.findByText(ENDS[0][2])).toBeInTheDocument();
  expect(line.reads).toContain("/api/vehicle/v1");
  expect(screen.queryByRole("alert")).toBeNull();
  formIsThere();
});

test("a read that never comes is called old after ten seconds, and asked for anew by Try again after thirty", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { line } = openApp("/vehicles/v1/daily-lease/new");
  await screen.findByRole("button", { name: "Choose driver" });
  line.hangs = "/api/vehicle/v1";
  comeBack();
  await act(() => vi.advanceTimersByTimeAsync(8_000));
  expect(screen.queryByText(/may have changed/)).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(
    await screen.findByText(/^Checking the latest figure… What is shown was read on/),
  ).toBeVisible();
  // Not started over while it may still come: only once it has had its time.
  line.reads = [];
  act(() => screen.getByRole("button", { name: "Try again" }).click());
  expect(line.reads).toEqual([]);
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  expect(await screen.findByText(/^Couldn't refresh\. What is shown was read on/)).toBeVisible();
  line.hangs = null;
  line.reads = [];
  act(() => screen.getByRole("button", { name: "Try again" }).click());
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(line.reads).toContain("/api/vehicle/v1");
  expect(screen.queryByText(/may have changed/)).toBeNull();
  vi.useRealTimers();
});

test("Home past midnight, while the new day's list never comes: yesterday's cards say when they were read", async () => {
  // 23:59 in Colombo.
  vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-30T18:29:00Z") });
  window.history.pushState(null, "", "/");
  const { line } = openApp("/", [
    {
      id: "dl1",
      vehicleId: "v1",
      vehicleRegistration: "NB-1234",
      vehicleType: "Bus",
      driverId: "d1",
      driverName: "Sunil",
      dailyLeaseAmountMinor: "500000",
    },
  ]);
  expect(await screen.findByRole("button", { name: "Paid in full" })).toBeInTheDocument();
  line.hangs = "/api/daily-lease";
  vi.setSystemTime(new Date("2026-12-30T18:31:00Z"));
  comeBack();
  await act(() => vi.advanceTimersByTimeAsync(12_000));
  expect(screen.getByRole("button", { name: "Paid in full" })).toBeInTheDocument();
  expect(await screen.findByText(/read on 30 Dec 2026, 23:59 and may have changed/)).toBeVisible();
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  // Asked anew, not left waiting for the one that never comes.
  line.hangs = null;
  act(() => screen.getByRole("button", { name: "Try again" }).click());
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(screen.queryByText(/may have changed/)).toBeNull();
  expect(screen.getByRole("button", { name: "Paid in full" })).toBeInTheDocument();
  vi.useRealTimers();
});
