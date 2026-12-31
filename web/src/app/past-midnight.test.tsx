import type {
  SessionResponse,
  VehicleDailyLeaseHistoryRow,
  VehicleResponse,
} from "@fleetsettle/shared/schemas";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiError } from "../lib/api.js";
import { renderWithRouter } from "../test/renderWithRouter.js";

/**
 * GAP-271. The app is opened at 23:58 on New Year's Eve in Colombo, which is
 * 18:28 UTC, and left open. Three minutes later it is a new day, month and
 * year there, and still the old one in UTC for five and a half hours.
 */
const BEFORE = new Date("2026-12-31T18:28:00Z");
const AFTER = new Date("2026-12-31T18:31:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: BEFORE });
});
afterEach(() => {
  vi.useRealTimers();
});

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

function open(address: string, reads: Record<string, unknown> = {}) {
  const get = vi.fn((path: string) => {
    if (path in reads) return Promise.resolve(reads[path]);
    if (path === "/api/session") return Promise.resolve(session);
    if (path === "/api/vehicle") return Promise.resolve([vehicle]);
    if (path.startsWith("/api/home/") || path === "/api/trip" || path === "/api/daily-lease") {
      return Promise.resolve([]);
    }
    if (path === "/api/day-record" || path === "/api/reports/receivables") {
      return Promise.resolve([]);
    }
    return Promise.reject(new ApiError(404, "NOT_FOUND", "Not found", "r"));
  });
  const post = vi.fn((_path: string, _body: unknown) => new Promise<never>(() => undefined));
  return { ...renderWithRouter(address, { get: get as never, post: post }), get, post };
}

const user = userEvent.setup();
const comeBack = () => {
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
};
const asked = (get: ReturnType<typeof vi.fn>, report: string) =>
  get.mock.calls.map(([path]) => String(path)).filter((path) => path.includes(report));

test.each([
  ["utilisation?vehicleId=v1", "from=2026-10-02&to=2026-12-31", "from=2026-10-03&to=2027-01-01"],
  // The month-end and year-end screens: a new month, and a new year, from their first day.
  ["lost-days", "from=2026-12-01&to=2026-12-31", "from=2027-01-01&to=2027-01-01"],
  ["goodwill", "from=2026-01-01&to=2026-12-31", "from=2027-01-01&to=2027-01-01"],
])("the %s report left open ends on the new day", async (report, before, after) => {
  const { get } = open(`/reports/${report}`);
  const name = report.split("?")[0] ?? "";
  await waitFor(() => expect(asked(get, name).join()).toContain(before));
  vi.setSystemTime(AFTER);
  comeBack();
  await waitFor(() => expect(asked(get, name).join()).toContain(after));
});

test("a report opened after midnight in a tab from before it ends on the new day", async () => {
  const { get, router } = open("/reports");
  await screen.findByRole("heading", { name: "Reports", level: 1 });
  vi.setSystemTime(AFTER);
  await act(() => router.navigate({ to: "/reports/lost-days" }));
  await waitFor(() => expect(asked(get, "lost-days")).not.toEqual([]));
  expect(asked(get, "lost-days").join()).not.toContain("2026");
});

test("dates chosen for a report are left as they were chosen", async () => {
  const { get } = open("/reports/lost-days?from=2026-12-01&to=2026-12-31");
  await waitFor(() => expect(asked(get, "lost-days")).not.toEqual([]));
  vi.setSystemTime(AFTER);
  comeBack();
  expect(asked(get, "lost-days").join()).not.toContain("2027");
});

test("Deposits to release, left open, has the one due on the new day as due", async () => {
  const row = {
    depositId: "dep1",
    partyType: "customer",
    partyId: "c1",
    partyName: "Perera Tours",
    holdReleaseDate: "2027-01-01",
    heldMinor: "20000",
  };
  open("/deposits-to-release", { "/api/home/deposit-releases?include=upcoming": [row] });
  expect(await screen.findByText("Due back 1 Jan")).toBeInTheDocument();
  vi.setSystemTime(AFTER);
  comeBack();
  expect(await screen.findByText("Due back since 1 Jan")).toBeInTheDocument();
});

const agreed = (
  dailyLeaseAmountMinor: string,
  effectiveFrom: string,
  effectiveTo: string | null = null,
) => ({ dailyLeaseAmountMinor, effectiveFrom, effectiveTo });

/** The vehicle's screen, with one daily lease that has run since June. */
function openVehicle(over: Partial<VehicleDailyLeaseHistoryRow>) {
  const lease: VehicleDailyLeaseHistoryRow = {
    id: "dl1",
    effectiveFrom: "2026-06-01",
    effectiveTo: null,
    dailyLeaseAmountMinor: "500000",
    amounts: [agreed("500000", "2026-06-01")],
    driverId: "d1",
    driverName: "Sunil",
    ...over,
  };
  return open("/vehicles/v1", {
    "/api/vehicle/v1": vehicle,
    "/api/vehicle/v1/daily-lease": [lease],
    ...Object.fromEntries(
      ["document", "expense", "lease", "incident"].map((of) => [`/api/vehicle/v1/${of}`, []]),
    ),
  });
}

// GAP-315. The row still says what it said when it was read: the 31st's amount.
test("a vehicle left open is at the daily lease amount that began on the new day", async () => {
  openVehicle({
    amounts: [agreed("500000", "2026-06-01", "2026-12-31"), agreed("600000", "2027-01-01")],
  });
  expect(
    await screen.findByText("Daily lease · Rs 5,000/day, then Rs 6,000/day from 1 Jan 2027"),
  ).toBeInTheDocument();
  vi.setSystemTime(AFTER);
  comeBack();
  expect(await screen.findByText("Daily lease · Rs 6,000/day")).toBeInTheDocument();
});

test("a vehicle left open no longer offers to end a daily lease whose last day has gone", async () => {
  openVehicle({ effectiveTo: "2027-01-01" });
  const actions = await screen.findByRole("button", { name: "Vehicle actions" });
  await user.click(actions);
  expect(await screen.findByText("End daily lease")).toBeInTheDocument();
  await user.keyboard("{Escape}");
  vi.setSystemTime(AFTER);
  comeBack();
  await user.click(actions);
  expect(await screen.findByText("Record expense")).toBeInTheDocument();
  expect(screen.queryByText("End daily lease")).not.toBeInTheDocument();
});

test("the first tap after midnight on Cash opens banking on the new day", async () => {
  open("/cash", {
    "/api/reports/cash-position": {
      partners: [],
      depositsHeldMinor: "0",
      banked: [],
      driverAdvances: [],
    },
  });
  const record = await screen.findByRole("button", { name: "Record banking" });
  vi.setSystemTime(AFTER);
  await user.click(record);
  expect(await screen.findByLabelText(/^Banked on: Fri,? 1 Jan/)).toHaveValue("2027-01-01");
});

async function quickAdd(what: RegExp) {
  await user.click(await screen.findByRole("button", { name: "Add" }));
  await user.click(await screen.findByRole("button", { name: what }));
  return screen.findByRole("dialog");
}

async function enterFive(sheet: HTMLElement) {
  await user.click(within(sheet).getByRole("button", { name: "Enter amount" }));
  await user.click(screen.getByRole("button", { name: "5" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
}

const saveFuel = () => user.click(screen.getByRole("button", { name: "Log fuel fill" }));

test("Quick Add → Expense starts on the new day", async () => {
  open("/more");
  await screen.findByRole("button", { name: "Add" });
  vi.setSystemTime(AFTER);
  await quickAdd(/^Expense/);
  expect(await screen.findByLabelText(/^Date: Fri,? 1 Jan/)).toHaveValue("2027-01-01");
});

test("a fuel fill logged after midnight is saved on the new day", async () => {
  const { post } = open("/more");
  await screen.findByRole("button", { name: "Add" });
  vi.setSystemTime(AFTER);
  await enterFive(await quickAdd(/^Fuel/));
  await saveFuel();
  expect(post.mock.calls[0]?.[1]).toMatchObject({ category: "fuel", spentOn: "2027-01-01" });
});

test("M-58: a fuel sheet open across midnight saves the day it shows, and keeps what was typed", async () => {
  const { post } = open("/more");
  await enterFive(await quickAdd(/^Fuel/));
  vi.setSystemTime(AFTER);
  comeBack();
  expect(screen.getByLabelText(/^Date: Thu,? 31 Dec/)).toHaveValue("2026-12-31");
  await saveFuel();
  expect(post.mock.calls[0]?.[1]).toMatchObject({ amountMinor: "5", spentOn: "2026-12-31" });
});
