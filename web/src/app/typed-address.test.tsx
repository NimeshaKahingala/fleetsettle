import type { SessionResponse } from "@fleetsettle/shared/schemas";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiError } from "../lib/api.js";
import { renderWithRouter } from "../test/renderWithRouter.js";

afterEach(() => {
  vi.restoreAllMocks();
});

const DECEMBER = { id: "p-dec", periodStart: "2026-12-01", periodEnd: "2026-12-31" };

function openAs(
  role: SessionResponse["businesses"][number]["role"],
  address: string,
  answers: Record<string, unknown> = {},
) {
  const session: SessionResponse = {
    userId: "u1",
    isPlatformAdmin: false,
    businesses: [{ businessId: "b1", name: "Test Fleet", role }],
    pendingRequest: null,
    hadMembership: true,
  };
  const get = vi.fn((path: string) => {
    if (path === "/api/session") return Promise.resolve(session);
    if (path in answers) return Promise.resolve(answers[path]);
    if (path === "/api/accounting-period") {
      return Promise.resolve([{ ...DECEMBER, status: "open", closedAt: null }]);
    }
    if (path === "/api/reports/vehicle-month?periodId=p-dec&vehicleId=v1") {
      return Promise.resolve({
        period: DECEMBER,
        vehicles: [
          {
            vehicleId: "v1",
            registration: "NB-1234",
            earnedMinor: "18000000",
            costsMinor: "4600000",
            profitMinor: "13400000",
            ownerShares: [],
          },
        ],
      });
    }
    return Promise.reject(new ApiError(404, "NOT_FOUND", "Not found", "r"));
  });
  return { ...renderWithRouter(address, { get: get as never }), get };
}

test.each(["?periodId=p-dec", "", "?periodId="])(
  "GAP-256: /review/vehicles/v1%s shows the vehicle for the open month",
  async (search) => {
    openAs("owner", `/review/vehicles/v1${search}`);
    expect(await screen.findByText("NB-1234")).toBeInTheDocument();
    expect(screen.getByText("Rs 134,000")).toBeInTheDocument();
  },
);

test("GAP-256: a route that throws shows the app's own message, inside the shell", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  // A month list that is not a list: the screen throws while drawing it.
  openAs("manager", "/reports/vehicle-month", { "/api/accounting-period": {} });
  expect(await screen.findByText("This page couldn't be opened.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Operate" })).toBeInTheDocument();
  expect(screen.queryByText(/Show Error/)).not.toBeInTheDocument();
});

test.each([
  ["owner", "/review/vehicles/v1?periodId=../p-dec"],
  ["owner", "/review/vehicles/v1?periodId=[1]"],
  ["owner", "/review/vehicles/v1?periodId=5"],
  ["owner", "/reports/vehicle-month?periodId=5"],
  ["owner", "/review/vehicles/..%2fv1"],
  ["manager", "/people/drivers/..%2fd2"],
  ["owner_manager", "/reports/utilisation?vehicleId=v1%26from%3D2020-01-01"],
] as const)("GAP-257: as %s, %s asks only who is signed in", async (role, address) => {
  const { get } = openAs(role, address);
  expect(await screen.findByText("This record isn't here any more.")).toBeInTheDocument();
  expect(new Set(get.mock.calls.map(([path]) => path))).toEqual(new Set(["/api/session"]));
});

const OWNERS_ADDRESSES = [
  "/review",
  "/review/vehicles",
  "/review/vehicles/v1",
  "/review/money",
  "/reports/goodwill",
  "/reports/utilisation?vehicleId=v1",
  "/reports/vehicle-year",
  "/reports/export",
];

const OWNERS_READS =
  /^\/api\/(partner|accounting-period|reports\/(vehicle-month|overheads|goodwill|utilisation|vehicle-year|export))/;

test.each(OWNERS_ADDRESSES)("GAP-255: a manager at %s is sent Home", async (address) => {
  const { get, router } = openAs("manager", address);
  expect(await screen.findByRole("heading", { name: "Home", level: 1 })).toBeInTheDocument();
  expect(router.state.location.href).toBe("/");
  expect(router.history.length).toBe(1);
  expect(get.mock.calls.map(([path]) => path).filter((path) => OWNERS_READS.test(path))).toEqual(
    [],
  );
});

test.each(OWNERS_ADDRESSES.flatMap((a) => [["owner", a] as const, ["owner_manager", a] as const]))(
  "GAP-255: as %s, %s still opens",
  async (role, address) => {
    const { router } = openAs(role, address);
    expect(await screen.findByRole("heading", { level: 1 })).not.toHaveTextContent("Home");
    expect(router.state.location.href).toBe(address);
  },
);

/** The role arrives with the session, so nothing may be decided before it does. */
describe("GAP-255: before the role is known", () => {
  function openWaiting(address: string) {
    const session = Promise.withResolvers<SessionResponse>();
    const get = vi.fn((path: string) =>
      path === "/api/session"
        ? session.promise
        : Promise.reject(new ApiError(404, "NOT_FOUND", "Not found", "r")),
    );
    const as = (role: "manager" | "owner_manager"): SessionResponse => ({
      userId: "u1",
      isPlatformAdmin: false,
      businesses: [{ businessId: "b1", name: "Test Fleet", role }],
      pendingRequest: null,
      hadMembership: true,
    });
    return { ...renderWithRouter(address, { get: get as never }), get, session, as };
  }

  test.each([
    ["manager", "Home", "/"],
    ["owner_manager", "My money", "/review/money"],
  ] as const)("a slow answer shows Loading, then a %s gets %s", async (role, heading, href) => {
    const { router, get, session, as } = openWaiting("/review/money");
    expect(await screen.findByText("Loading…")).toBeInTheDocument();
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(router.state.location.href).toBe("/review/money");
    expect(get.mock.calls).toEqual([["/api/session"]]);

    session.resolve(as(role));
    expect(await screen.findByRole("heading", { name: heading, level: 1 })).toBeInTheDocument();
    expect(router.state.location.href).toBe(href);
  });

  test.each([
    ["manager", "Home", "/"],
    ["owner_manager", "My money", "/review/money"],
  ] as const)(
    "a failed answer says so and stays put; Try again gives a %s %s",
    async (role, heading, href) => {
      const { router, get, session, as } = openWaiting("/review/money");
      session.reject(new ApiError(500, "INTERNAL_ERROR", "Broken", "r"));
      const again = await screen.findByRole("button", { name: /again|retry/i });
      expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
      expect(router.state.location.href).toBe("/review/money");
      expect(new Set(get.mock.calls.map(([path]) => path))).toEqual(new Set(["/api/session"]));

      get.mockImplementation((path: string) =>
        path === "/api/session"
          ? Promise.resolve(as(role))
          : Promise.reject(new ApiError(404, "NOT_FOUND", "Not found", "r")),
      );
      await userEvent.click(again);
      expect(await screen.findByRole("heading", { name: heading, level: 1 })).toBeInTheDocument();
      expect(router.state.location.href).toBe(href);
    },
  );
});

test("GAP-255: an owner-manager made a manager while on an owners' screen is sent Home", async () => {
  const { router, get } = openAs("owner_manager", "/reports/goodwill");
  await screen.findByRole("heading", { name: "Goodwill given" });
  const before = get.getMockImplementation();
  get.mockImplementation((path: string) =>
    path === "/api/session"
      ? Promise.resolve({
          userId: "u1",
          isPlatformAdmin: false,
          businesses: [{ businessId: "b1", name: "Test Fleet", role: "manager" }],
          pendingRequest: null,
          hadMembership: true,
        })
      : (before?.(path) ?? Promise.reject(new Error(path))),
  );
  window.dispatchEvent(new Event("visibilitychange"));
  await waitFor(() => expect(router.state.location.href).toBe("/"));
  expect(await screen.findByRole("heading", { name: "Home", level: 1 })).toBeInTheDocument();
});
