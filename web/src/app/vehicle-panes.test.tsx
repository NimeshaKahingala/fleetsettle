import type { SessionResponse } from "@fleetsettle/shared/schemas";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { renderWithRouter } from "../test/renderWithRouter.js";

afterEach(() => {
  vi.restoreAllMocks();
});

test("a platform admin with no business leaves /vehicles for the panel with no error and no vehicle request", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const user = userEvent.setup();
  const session: SessionResponse = {
    userId: "u1",
    isPlatformAdmin: true,
    businesses: [],
    pendingRequest: null,
    hadMembership: false,
  };
  const get = vi.fn((path: string) =>
    path === "/api/session" ? Promise.resolve(session) : Promise.reject(new Error(path)),
  );

  const { router } = renderWithRouter("/vehicles", { get: get as never });
  await user.click(await screen.findByText("Open the admin panel"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/admin"));
  expect(await screen.findByText("Businesses")).toBeInTheDocument();

  expect(errors).not.toHaveBeenCalled();
  expect(get.mock.calls.map(([path]) => path)).not.toContain("/api/vehicle");
});
