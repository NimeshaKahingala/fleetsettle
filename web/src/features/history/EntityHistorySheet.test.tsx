import { screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { EntityHistorySheet } from "./EntityHistorySheet.js";

const owner = "11111111-1111-4111-8111-111111111111";

function renderSheet(get: ReturnType<typeof vi.fn>) {
  return renderWithProviders(
    <EntityHistorySheet
      open
      onOpenChange={() => {}}
      table="driver"
      recordId="d1"
      of="this driver"
    />,
    { get },
  );
}

test("reads the record's own trail and shows who changed what, from what to what", async () => {
  const get = vi.fn().mockImplementation((path: string) => {
    if (path === "/api/audit-log/driver/d1") {
      return Promise.resolve({
        entries: [
          {
            id: "2",
            action: "update",
            changedBy: owner,
            changedAt: "2026-12-23 09:30:00+00",
            before: { name: "Kamal Slva" },
            after: { name: "Kamal Silva" },
          },
          {
            id: "1",
            action: "insert",
            changedBy: owner,
            changedAt: "2026-12-01 04:00:00+00",
            before: null,
            after: { name: "Kamal Slva" },
          },
        ],
      });
    }
    if (path === "/api/business-member") {
      return Promise.resolve([{ id: "m1", userId: owner, displayName: "Nimal", role: "owner" }]);
    }
    return Promise.reject(new Error(`unexpected ${path}`));
  });
  renderSheet(get);

  expect(
    await screen.findByText("Name changed from “Kamal Slva” to “Kamal Silva”"),
  ).toBeInTheDocument();
  expect(screen.getByText("Driver added")).toBeInTheDocument();
  expect(await screen.findAllByText(/^Nimal · /)).toHaveLength(2);
  expect(get).toHaveBeenCalledWith("/api/audit-log/driver/d1");
});

test("an empty trail says so in words", async () => {
  const get = vi
    .fn()
    .mockImplementation((path: string) =>
      Promise.resolve(path === "/api/business-member" ? [] : { entries: [] }),
    );
  renderSheet(get);
  expect(await screen.findByText("No changes recorded yet.")).toBeInTheDocument();
});

test("a failed read is a failure, never an empty history", async () => {
  const get = vi
    .fn()
    .mockImplementation((path: string) =>
      path === "/api/business-member"
        ? Promise.resolve([])
        : Promise.reject(new ApiError(500, "INTERNAL_ERROR", "Internal error", "req-1")),
    );
  renderSheet(get);
  expect(
    await screen.findByRole("alert", { name: "Couldn't load this driver's history" }),
  ).toBeInTheDocument();
  expect(screen.queryByText("No changes recorded yet.")).toBeNull();
});

test("loading is shown while the trail is in flight", () => {
  const get = vi.fn().mockReturnValue(new Promise<never>(() => {}));
  renderSheet(get);
  expect(screen.getByText("Loading…")).toBeInTheDocument();
});
