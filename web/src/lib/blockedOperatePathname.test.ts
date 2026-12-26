import { expect, test } from "vitest";
import { isBlockedOperatePathname } from "./blockedOperatePathname.js";

test.each([
  "/review",
  "/review/vehicles",
  "/review/vehicles/v1",
  "/review/vehicles/$vehicleId",
  "/review/money",
  "/reports/goodwill",
  "/reports/utilisation",
  "/reports/vehicle-year",
  "/reports/export",
])("GAP-255: %s is an owner's, so a manager is sent away and an owner-manager is not", (path) => {
  expect(isBlockedOperatePathname(path, "manager")).toBe(true);
  expect(isBlockedOperatePathname(path, "owner_manager")).toBe(false);
});

test.each([
  "/",
  "/more",
  "/settings",
  "/reports",
  "/reports/vehicle-month",
  "/reports/trips",
  "/reports/fuel-efficiency",
  "/reports/receivables",
  "/reports/cash-position",
  "/reports/distributable-cash",
  "/reports/lost-days",
  "/reports/ageing",
  "/reports/no-such-report",
  "/reviews",
])("%s stays open to both Operate roles", (path) => {
  expect(isBlockedOperatePathname(path, "manager")).toBe(false);
  expect(isBlockedOperatePathname(path, "owner_manager")).toBe(false);
});

test.each(["/me", "/admin", "/admin/users"])(
  "GAP-154: %s is blocked for both Operate roles",
  (path) => {
    expect(isBlockedOperatePathname(path, "manager")).toBe(true);
    expect(isBlockedOperatePathname(path, "owner_manager")).toBe(true);
  },
);
