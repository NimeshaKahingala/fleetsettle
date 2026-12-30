import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { WIDE_QUERY } from "../lib/useIsWide.js";
import { mockMatchMedia } from "../test/mockMatchMedia.js";
import { renderWithRouter } from "../test/renderWithRouter.js";

afterEach(() => {
  vi.restoreAllMocks();
});

const VEHICLES = ["v1", "v2"].map((id) => ({
  id,
  registration: `CAB-${id}`,
  vehicleType: "Bus",
  lifecycle: "active",
  serviceIntervalKm: null,
  arrangement: "B",
}));

function open(path: string) {
  const get = vi.fn((asked: string) => {
    if (asked === "/api/session") {
      return Promise.resolve({
        userId: "u1",
        isPlatformAdmin: false,
        businesses: [{ businessId: "b1", name: "Test Fleet", role: "owner_manager" }],
        pendingRequest: null,
        hadMembership: true,
      });
    }
    const one = VEHICLES.find(({ id }) => asked === `/api/vehicle/${id}`);
    return Promise.resolve(one ?? (asked === "/api/vehicle" ? VEHICLES : []));
  });
  return renderWithRouter(path, { get: get as never });
}

const heading = (name: string) => screen.findByRole("heading", { level: 1, name });

test("opening the app moves nothing", async () => {
  open("/more");
  await heading("More");
  expect(document.body).toHaveFocus();
});

test("a tab moves focus to the new screen's heading, not back to itself", async () => {
  const user = userEvent.setup();
  open("/more");
  await heading("More");
  await user.click(screen.getByRole("button", { name: "Vehicles" }));
  expect(await heading("Vehicles")).toHaveFocus();
});

test("on a phone, a chosen vehicle replaces the list and takes focus", async () => {
  const user = userEvent.setup();
  open("/vehicles");
  await user.click(await screen.findByRole("button", { name: /CAB-v2/ }));
  expect(await heading("CAB-v2")).toHaveFocus();
});

test("beside the list, choosing a vehicle leaves focus on its row", async () => {
  mockMatchMedia(WIDE_QUERY);
  const user = userEvent.setup();
  open("/vehicles");
  const row = await screen.findByRole("button", { name: /CAB-v2/ });
  await user.click(row);
  await heading("CAB-v2");
  expect(row).toHaveFocus();
});

test("a change in the query alone is the same screen", async () => {
  const user = userEvent.setup();
  const { router } = open("/more");
  await heading("More");
  const tab = screen.getByRole("button", { name: "More" });
  await user.click(tab);
  expect(tab).toHaveFocus();
  await act(() => router.navigate({ href: "/more?periodId=p2" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ periodId: "p2" }));
  expect(tab).toHaveFocus();
});
