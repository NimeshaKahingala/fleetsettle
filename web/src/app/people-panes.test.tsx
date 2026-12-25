import type { SessionResponse } from "@fleetsettle/shared/schemas";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { renderWithRouter } from "../test/renderWithRouter.js";

afterEach(() => {
  vi.restoreAllMocks();
});

test.each(["/people", "/people/drivers/d1"])(
  "a platform admin with no business leaves %s for the panel with no error and no request",
  async (path) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const session: SessionResponse = {
      userId: "u1",
      isPlatformAdmin: true,
      businesses: [],
      pendingRequest: null,
      hadMembership: false,
    };
    const get = vi.fn((url: string) =>
      url === "/api/session" ? Promise.resolve(session) : Promise.reject(new Error(url)),
    );

    const { router } = renderWithRouter(path, { get: get as never });
    await userEvent.click(await screen.findByText("Open the admin panel"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/admin"));
    expect(await screen.findByText("Businesses")).toBeInTheDocument();

    expect(errors).not.toHaveBeenCalled();
    expect(new Set(get.mock.calls.map(([url]) => url))).toEqual(new Set(["/api/session"]));
  },
);
