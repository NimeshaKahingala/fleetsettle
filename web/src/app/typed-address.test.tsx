import type { SessionResponse } from "@fleetsettle/shared/schemas";
import { screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError } from "../lib/api.js";
import { renderWithRouter } from "../test/renderWithRouter.js";

afterEach(() => {
  vi.restoreAllMocks();
});

const DECEMBER = { id: "p-dec", periodStart: "2026-12-01", periodEnd: "2026-12-31" };

function openAs(role: SessionResponse["businesses"][number]["role"], address: string) {
  const session: SessionResponse = {
    userId: "u1",
    isPlatformAdmin: false,
    businesses: [{ businessId: "b1", name: "Test Fleet", role }],
    pendingRequest: null,
    hadMembership: true,
  };
  const get = vi.fn((path: string) => {
    if (path === "/api/session") return Promise.resolve(session);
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

test("GAP-256: a period that is only a number is a month that is not there, not another month", async () => {
  openAs("owner", "/review/vehicles/v1?periodId=5");
  expect(await screen.findByText("That month isn't here any more.")).toBeInTheDocument();
  expect(screen.queryByText("NB-1234")).not.toBeInTheDocument();
});

test("GAP-256: a route that throws shows the app's own message, inside the shell", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  openAs("manager", "/vehicles/v1/lease/new?startDate=2026-13-45");
  expect(await screen.findByText("This page couldn't be opened.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  expect(screen.getByRole("navigation", { name: "Operate" })).toBeInTheDocument();
  expect(screen.queryByText(/Show Error/)).not.toBeInTheDocument();
});

test.each([
  ["owner", "/review/vehicles/v1?periodId=../p-dec"],
  ["owner", "/review/vehicles/v1?periodId=[1]"],
  ["owner", "/reports/vehicle-month?periodId=5"],
  ["owner", "/review/vehicles/..%2fv1"],
  ["manager", "/people/drivers/..%2fd2"],
  ["manager", "/reports/utilisation?vehicleId=v1%26from%3D2020-01-01"],
] as const)("GAP-257: as %s, %s asks only who is signed in", async (role, address) => {
  const { get } = openAs(role, address);
  expect(await screen.findByText("This record isn't here any more.")).toBeInTheDocument();
  expect(new Set(get.mock.calls.map(([path]) => path))).toEqual(new Set(["/api/session"]));
});
