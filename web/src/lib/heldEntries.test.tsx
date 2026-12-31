import type { MeResponse, SessionResponse } from "@fleetsettle/shared/schemas";
import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { QueryStateFailure } from "../components/QueryState.js";
import { SignOutRow } from "../components/SignOutRow.js";
import { FirstRunGate } from "../features/setup/FirstRunGate.js";
import { renderWithProviders } from "../test/renderWithProviders.js";
import { ApiError, createApiClient, NoAnswerError } from "./api.js";
import { watchLostEntries } from "./heldEntries.js";
import { businessIdToSend, sameBusiness } from "./savedUnder.js";
import { setSelectedBusinessId } from "./storage.js";
import { useEntryMutation } from "./useEntryMutation.js";
import { useKeptMutation } from "./useKeptMutation.js";

/** GAP-347: what becomes of the entries a page holds when it is left. */

const ME: MeResponse = { userId: "u1", businessId: "b1", role: "owner_manager" };
const user = userEvent.setup();
const press = (name: string | RegExp) => user.click(screen.getByRole("button", { name }));

type Send = (request: string) => Promise<unknown>;
function Entry({ kind, send, sameEntry }: { kind: string; send: Send; sameEntry?: true }) {
  const [open, setOpen] = useState(true);
  const mutation = useEntryMutation(open, {
    entry: kind,
    ...(sameEntry ? { sameEntry } : {}),
    mutationFn: send,
    onSuccess: () => undefined,
  });
  return (
    <>
      <button type="button" onClick={() => setOpen(!open)}>{`toggle ${kind}`}</button>
      <button type="button" onClick={() => mutation.mutate(kind)}>{`save ${kind}`}</button>
    </>
  );
}

function renderEntries(send: Send, more?: React.ReactNode, kinds = ["fuel", "expense"]) {
  const rawSignOut = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const rendered = renderWithProviders(
    <>
      {kinds.map((kind) => (
        <Entry key={kind} kind={kind} send={send} />
      ))}
      <SignOutRow />
      {more}
    </>,
    {},
    rawSignOut,
    ME,
  );
  return { ...rendered, rawSignOut };
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));
const openSignOut = async () => {
  await user.click(screen.getByText("Sign out"));
  return screen.findByRole("dialog", { name: "Sign out?" });
};

/** The next page load, with somebody signed in. */
async function signInAs(userId: string, businesses = 1) {
  onlineManager.setOnline(true);
  const session: SessionResponse = {
    userId,
    isPlatformAdmin: false,
    businesses: ["b1", "b2"].slice(0, businesses).map((businessId) => ({
      businessId,
      name: `Fleet ${businessId}`,
      role: "owner_manager",
    })),
    pendingRequest: null,
    hadMembership: true,
  };
  const next = renderWithProviders(
    <FirstRunGate
      pathname="/"
      onOpenAdmin={() => undefined}
      renderOperate={() => <p>Operate</p>}
      renderReview={() => null}
      renderMine={() => null}
      renderAdmin={() => null}
    />,
    { get: vi.fn().mockResolvedValue(session) },
  );
  await screen.findByText("Operate");
  return next;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  onlineManager.setOnline(true);
});

test("signing out with nothing waiting asks what it always asked", async () => {
  const { rawSignOut } = renderEntries(() => Promise.resolve(1));
  await press("save fuel");
  await settle();
  const sheet = await openSignOut();
  expect(sheet).toHaveTextContent(
    "You will need to sign in again to use FleetSettle on this device.",
  );
  expect(sheet).not.toHaveTextContent(/waiting|discard/i);
  await user.click(screen.getAllByRole("button", { name: "Sign out" }).at(-1) as HTMLElement);
  expect(rawSignOut).toHaveBeenCalledTimes(1);
  expect(localStorage).toHaveLength(0);
});

test("signing out with entries waiting says how many and which, and staying keeps them", async () => {
  const send = vi.fn<Send>().mockResolvedValue(1);
  const { rawSignOut } = renderEntries(send);
  onlineManager.setOnline(false);
  await press("save fuel");
  await press("save expense");
  await press("toggle fuel");
  await press("toggle fuel");
  await press("save fuel");

  const sheet = await openSignOut();
  expect(sheet).toHaveTextContent("3 entries are waiting for a connection:");
  expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    "Fuel fill (2)",
    "Expense",
  ]);
  expect(sheet).toHaveTextContent("Signing out discards them. They will not be recorded.");
  const stay = screen.getByRole("button", { name: "Stay signed in" });
  const leave = screen.getByRole("button", { name: "Sign out and discard 3 entries" });
  // Staying comes first.
  expect(stay.compareDocumentPosition(leave)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  await user.click(stay);
  expect(rawSignOut).not.toHaveBeenCalled();

  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(3));
});

test("signing out after the warning sends nothing afterwards, whoever signs in, and says nothing more", async () => {
  const send = vi.fn<Send>().mockResolvedValue(1);
  const { rawSignOut, unmount } = renderEntries(send);
  onlineManager.setOnline(false);
  await press("save fuel");
  await openSignOut();
  await press("Sign out and discard 1 entry");
  expect(rawSignOut).toHaveBeenCalledTimes(1);

  act(() => onlineManager.setOnline(true));
  await settle();
  unmount();
  await signInAs("u2");
  await settle();
  expect(send).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the last entry sent while the warning is read: the words follow, the buttons stay put", async () => {
  renderEntries(() => Promise.resolve(1));
  onlineManager.setOnline(false);
  await press("save fuel");
  const sheet = await openSignOut();
  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(sheet).toHaveTextContent("Nothing is waiting any more."));
  expect(screen.getByRole("button", { name: "Stay signed in" })).toBeInTheDocument();
  expect(sheet).not.toHaveTextContent("discard");
});

test("an entry sent and not answered is told apart, and asked about again at the next sign-in", async () => {
  const send = vi.fn<Send>(() => new Promise(() => undefined));
  const { unmount } = renderEntries(send);
  await press("save fuel");
  await press("save expense");
  const sheet = await openSignOut();
  expect(sheet).toHaveTextContent("1 entry is waiting to be sent:Expense");
  expect(sheet).toHaveTextContent(
    "1 entry has been sent and not answered yet:Fuel fillSigning out now leaves it unknown whether it was saved.",
  );
  await press("Sign out and discard 1 entry");
  unmount();
  await signInAs("u1");
  const notice = await screen.findByRole("dialog", { name: "1 entry may not have been saved" });
  expect(notice).toHaveTextContent("Check what is recorded before entering it again:Fuel fill");
  expect(notice).not.toHaveTextContent("Expense");
  expect(send).toHaveBeenCalledTimes(1);
});

test("a day confirmed and held counts, and so does a change with no name of its own", async () => {
  function Day() {
    const day = useKeptMutation({
      mutationKey: ["confirm-day", "dl1", "2026-08-15"],
      mutationFn: (_body: object) => Promise.resolve(1),
      onMutate: () => undefined,
      onSuccess: () => Promise.resolve(),
      onError: () => undefined,
    });
    return (
      <button type="button" onClick={() => day.mutate({ day: 1 })}>
        confirm day
      </button>
    );
  }
  renderEntries(() => Promise.resolve(1), <Day />);
  onlineManager.setOnline(false);
  await press("confirm day");
  expect(await openSignOut()).toHaveTextContent(
    "1 entry is waiting for a connection:Day confirmed",
  );
});

const signedOut = new ApiError(401, "INVALID_TOKEN", "Invalid token", "req-1");
const Lapsed = () => <QueryStateFailure error={signedOut} retry={() => undefined} of="the list" />;

test("a lapsed session signed in again: the same person is told, once, and nothing is sent", async () => {
  const send = vi.fn<Send>().mockResolvedValue(1);
  const { unmount, rawSignOut } = renderEntries(send, <Lapsed />);
  onlineManager.setOnline(false);
  await press("save fuel");
  await press("save expense");
  // Nobody can be asked: this is the way back in.
  await press("Sign in");
  expect(rawSignOut).toHaveBeenCalledTimes(1);
  act(() => onlineManager.setOnline(true));
  await settle();
  unmount();

  const other = await signInAs("u2");
  expect(screen.queryByRole("dialog")).toBeNull();
  other.unmount();

  const same = await signInAs("u1");
  const notice = await screen.findByRole("dialog", { name: "2 entries were not saved" });
  expect(notice).toHaveTextContent("Not recorded. Enter again if still needed:Fuel fillExpense");
  await press("I've read this");
  expect(screen.queryByRole("dialog")).toBeNull();
  same.unmount();
  await signInAs("u1");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(send).not.toHaveBeenCalled();
});

test("a session that lapsed before the connection returned: the refused entry is told too", async () => {
  const send = vi.fn<Send>().mockRejectedValue(signedOut);
  const { unmount } = renderEntries(send, <Lapsed />);
  onlineManager.setOnline(false);
  await press("save fuel");
  await press("toggle fuel");
  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  await settle();
  await press("Sign in");
  unmount();
  await signInAs("u1");
  expect(await screen.findByRole("dialog", { name: "1 entry was not saved" })).toHaveTextContent(
    "Fuel fill",
  );
});

const goAway = () => window.dispatchEvent(new Event("pagehide"));
function comeBack(persisted: boolean) {
  const event = new Event("pageshow");
  Object.defineProperty(event, "persisted", { value: persisted });
  window.dispatchEvent(event);
}
/** `main.tsx` does this for the page. */
function watching(queryClient: QueryClient, run: () => void) {
  const stop = watchLostEntries(queryClient);
  run();
  stop();
}

test("the page gone with entries in it: told at the next sign-in, with the business when there are two", async () => {
  setSelectedBusinessId("b1");
  const { queryClient, unmount } = renderEntries(() => Promise.resolve(1));
  queryClient.setQueryData<SessionResponse>(
    ["session"],
    (now) => now && { ...now, businesses: now.businesses.map((b) => ({ ...b, name: "Fleet b1" })) },
  );
  onlineManager.setOnline(false);
  await press("save fuel");
  watching(queryClient, goAway);
  unmount();
  await signInAs("u1", 2);
  expect(await screen.findByRole("dialog", { name: "1 entry was not saved" })).toHaveTextContent(
    "Fleet b1Not recorded. Enter again if still needed:Fuel fill",
  );
});

test("a page the browser kept and shows again has lost nothing", async () => {
  const { queryClient, unmount } = renderEntries(() => Promise.resolve(1));
  onlineManager.setOnline(false);
  await press("save fuel");
  watching(queryClient, () => {
    goAway();
    comeBack(false);
    goAway();
    comeBack(true);
  });
  unmount();
  await signInAs("u1");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a lost answer is still in doubt, unless a later try of the same entry was saved", async () => {
  const lost = () => new NoAnswerError(new Error("network"));
  const fuel = vi.fn<Send>().mockRejectedValueOnce(lost()).mockResolvedValue(1);
  const advance = vi.fn<Send>().mockRejectedValueOnce(lost()).mockResolvedValue(1);
  const { queryClient, unmount } = renderWithProviders(
    <>
      <Entry kind="fuel" send={fuel} sameEntry />
      <Entry kind="advance" send={advance} />
    </>,
    {},
    undefined,
    ME,
  );
  for (const name of ["save fuel", "save fuel", "save advance", "save advance"]) {
    await press(name);
    await settle();
  }
  watching(queryClient, goAway);
  unmount();
  await signInAs("u1");
  const notice = await screen.findByRole("dialog", { name: "1 entry may not have been saved" });
  expect(notice).toHaveTextContent("Advance");
  expect(notice).not.toHaveTextContent("Fuel fill");
});

test("unreadable storage is not an error at sign-in", async () => {
  localStorage.setItem("fleetsettle.lostEntries", '{"not":"a list"}');
  const first = await signInAs("u1");
  first.unmount();
  localStorage.setItem("fleetsettle.lostEntries", "[1, null, {");
  await signInAs("u1");
  expect(screen.queryByRole("dialog")).toBeNull();
});

/** The app's own API client, and the business each write was sent to. */
function realClient() {
  const sentTo: [path: string, business: string | null][] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init: RequestInit) => {
      sentTo.push([url, new Headers(init.headers).get("X-Business-Id")]);
      return Promise.resolve(new Response("{}", { status: 201 }));
    }),
  );
  return { sentTo, api: createApiClient("", () => Promise.resolve("t"), businessIdToSend) };
}

test("GAP-364 (b): a held entry goes to the business it was saved under, every request of it", async () => {
  try {
    const { api, sentTo } = realClient();
    function Commit() {
      const commit = useEntryMutation(true, {
        entry: "opening-balance",
        mutationFn: async (_: string) => {
          const again = sameBusiness();
          await api.put("/api/opening-balance", {});
          return again(() => api.post("/api/opening-balance/commit", {}));
        },
        onSuccess: () => undefined,
      });
      return (
        <button type="button" onClick={() => commit.mutate("list")}>
          go live
        </button>
      );
    }
    function Day() {
      const day = useKeptMutation({
        mutationKey: ["confirm-day", "dl1", "2026-08-15"],
        mutationFn: (body: object) => api.post("/api/day-record/confirm", body),
        onMutate: () => undefined,
        onSuccess: () => Promise.resolve(),
        onError: () => undefined,
      });
      return (
        <button type="button" onClick={() => day.mutate({})}>
          confirm day
        </button>
      );
    }
    setSelectedBusinessId("b1");
    renderEntries(
      () => api.post("/api/expense", {}),
      <>
        <Commit />
        <Day />
      </>,
    );
    onlineManager.setOnline(false);
    await press("save fuel");
    await press("go live");
    await press("confirm day");
    // Another tab changes business.
    setSelectedBusinessId("b2");
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(sentTo).toHaveLength(4));
    expect(Object.fromEntries(sentTo)).toEqual({
      "/api/expense": "b1",
      "/api/opening-balance": "b1",
      "/api/opening-balance/commit": "b1",
      "/api/day-record/confirm": "b1",
    });
    // Only the held ones: what is asked for now is for the business open now.
    await api.get("/api/vehicle");
    expect(sentTo.at(-1)).toEqual(["/api/vehicle", "b2"]);
  } finally {
    vi.unstubAllGlobals();
  }
});

test("a held entry is refused, unsent, if the session has become somebody else's", async () => {
  const send = vi.fn<Send>().mockResolvedValue(1);
  const { queryClient } = renderEntries(send);
  onlineManager.setOnline(false);
  await press("save fuel");
  queryClient.setQueryData<SessionResponse>(["session"], (now) => now && { ...now, userId: "u2" });
  act(() => onlineManager.setOnline(true));
  await settle();
  expect(send).not.toHaveBeenCalled();
});
