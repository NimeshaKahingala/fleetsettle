import { screen } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { expect, type Mock } from "vitest";

/**
 * GAP-239/F-1.12: the steps every detail screen's "Edit details" and
 * "Change history" tests share — DriverDetailScreen, CustomerDetailScreen
 * and VehicleOverviewScreen carry the same two actions in their own actions
 * menu. Each function is stateless: it reads and drives the screen the
 * caller rendered, and each test still makes its own assertions about what
 * was sent and shown.
 */

/** A real role that holds neither `manageEntities` nor `dailyOperations` — the linked driver, the only one there is — rather than "no session" as a proxy. */
export const linkedDriverMe = {
  userId: "u9",
  businessId: "b1",
  role: "driver" as const,
  driverId: "d9",
};

/**
 * The caller's `get` mock, extended with the two reads the history sheet
 * makes: the record's audit trail (one update entry, `before` → `after`) and
 * the member list naming its actor, "Nimal". Every other path still goes to
 * the caller's own implementation.
 */
export function withHistory(
  get: Mock,
  auditPath: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Mock {
  const base = get.getMockImplementation() as (path: string) => Promise<unknown>;
  const entries = [
    {
      id: "9",
      action: "update",
      changedBy: "u1",
      changedAt: "2026-12-23 09:30:00+00",
      before,
      after,
    },
  ];
  get.mockImplementation((path: string) =>
    path === auditPath
      ? Promise.resolve({ entries })
      : path === "/api/business-member"
        ? Promise.resolve([{ id: "m1", userId: "u1", displayName: "Nimal", role: "owner" }])
        : base(path),
  );
  return get;
}

/** Opens the screen's actions menu ("Driver actions", "Customer actions", "Vehicle actions") and chooses one entry. */
export async function chooseAction(user: UserEvent, menu: string, action: string): Promise<void> {
  await user.click(await screen.findByRole("button", { name: menu }));
  await user.click(await screen.findByRole("button", { name: action }));
}

/** Edit details → asserts the field opened prefilled with `from` → replaces it with `to` → saves. */
export async function editOneField(
  user: UserEvent,
  menu: string,
  { label, from, to, save }: { label: string; from: string; to: string; save: string },
): Promise<void> {
  await chooseAction(user, menu, "Edit details");
  const field = await screen.findByLabelText(label);
  expect(field).toHaveValue(from);
  await user.clear(field);
  await user.type(field, to);
  await user.click(screen.getByRole("button", { name: save }));
}

/** Opens the menu, waits for `present` (proof the menu rendered), and asserts each of `absent` is not offered — hidden, never disabled. */
export async function expectActionsAbsent(
  user: UserEvent,
  menu: string,
  present: string,
  absent: readonly string[],
): Promise<void> {
  await user.click(await screen.findByRole("button", { name: menu }));
  expect(await screen.findByRole("button", { name: present })).toBeInTheDocument();
  for (const name of absent) {
    expect(screen.queryByRole("button", { name }), name).toBeNull();
  }
}
