import type { SessionResponse, VehicleResponse } from "@fleetsettle/shared/schemas";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError, MAY_HAVE_BEEN_SAVED, NoAnswerError } from "../lib/api.js";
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

function openApp(address: string) {
  const line: { fault: (() => Error) | null; reads: string[] } = { fault: null, reads: [] };
  const get = (path: string): Promise<unknown> => {
    line.reads.push(path);
    if (line.fault !== null) return Promise.reject(line.fault());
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
  expect(screen.getByRole("button", { name: /Sunil/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Rs 0.05" })).toBeInTheDocument();
};

afterEach(() => {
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
  formIsThere();
});
