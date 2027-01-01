import type { MeResponse, SessionResponse } from "@fleetsettle/shared/schemas";
import { onlineManager, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { LastEntryNote } from "../components/LastEntryNote.js";
import { QueryStateFailure } from "../components/QueryState.js";
import { SignOutRow } from "../components/SignOutRow.js";
import { FirstRunGate } from "../features/setup/FirstRunGate.js";
import { renderWithProviders } from "../test/renderWithProviders.js";
import { ApiError, createApiClient, NoAnswerError } from "./api.js";
import { ENTRY_NAMES } from "./entryNames.js";
import { lostEntriesOf, noteLostEntries, watchLostEntries } from "./heldEntries.js";
import type { SameEntry } from "./entryTries.js";
import { usePhotoUpload } from "./attachmentUploader.js";
import { businessIdToSend, sameBusiness } from "./savedUnder.js";
import { setSelectedBusinessId } from "./storage.js";
import { useEntryMutation } from "./useEntryMutation.js";
import { useKeptMutation } from "./useKeptMutation.js";

/** GAP-347: what becomes of the entries a page holds when it is left. */

const ME: MeResponse = { userId: "u1", businessId: "b1", role: "owner_manager" };
const user = userEvent.setup();
const press = (name: string | RegExp) => user.click(screen.getByRole("button", { name }));

type Send = (request: string) => Promise<unknown>;
interface EntryProps {
  kind: string;
  send: Send;
  sameEntry?: SameEntry;
  /** Says what became of the earlier ones, as every sheet does. */
  told?: boolean;
}
function Entry({ kind, send, sameEntry, told = false }: EntryProps) {
  const [open, setOpen] = useState(true);
  const mutation = useEntryMutation(open, {
    entry: kind,
    ...(sameEntry ? { sameEntry } : {}),
    mutationFn: send,
    onSuccess: () => undefined,
  });
  return (
    <>
      {told && open ? <LastEntryNote mutation={mutation} /> : null}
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

/** Saves without an answer, then taps Save again with no connection, as the review did. */
async function lostThenHeld(send: ReturnType<typeof vi.fn<Send>>, kind = "fuel") {
  send.mockRejectedValueOnce(new NoAnswerError(new Error("network")));
  await press(`save ${kind}`);
  await settle();
  onlineManager.setOnline(false);
  await press(`save ${kind}`);
}
const MAY_BE =
  "Sent, but the server didn't answer, so this may have been saved. Check what is recorded before entering it again:";

test("one entry, unanswered and then held: told once, as one that may have been saved", async () => {
  const send = vi.fn<Send>().mockResolvedValue(1);
  const { queryClient, unmount } = renderWithProviders(
    <Entry kind="fuel" send={send} sameEntry />,
    {},
    undefined,
    ME,
  );
  await lostThenHeld(send);
  watching(queryClient, goAway);
  unmount();
  await signInAs("u1");
  const notice = await screen.findByRole("dialog", { name: "1 entry may not have been saved" });
  expect(notice).toHaveTextContent(`${MAY_BE}Fuel fill`);
  expect(notice).not.toHaveTextContent(/Not recorded|\(2\)/);
  expect(send).toHaveBeenCalledTimes(1);
});

test("one entry, unanswered, held, and refused with the sheet closed: the same", async () => {
  const send = vi.fn<Send>().mockRejectedValue(signedOut);
  const { queryClient, unmount } = renderWithProviders(
    <Entry kind="fuel" send={send} sameEntry />,
    {},
    undefined,
    ME,
  );
  await lostThenHeld(send);
  await press("toggle fuel");
  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  await settle();
  watching(queryClient, goAway);
  unmount();
  await signInAs("u1");
  const notice = await screen.findByRole("dialog", { name: "1 entry may not have been saved" });
  expect(notice).not.toHaveTextContent(/Not recorded|\(2\)/);
});

test("one entry, unanswered, then refused by a lapsed sign-in, and read on the sheet: still one that may have been saved", async () => {
  const send = vi.fn<Send>().mockRejectedValue(signedOut);
  const { queryClient, unmount } = renderWithProviders(
    <>
      <Entry kind="fuel" send={send} sameEntry told />
      <Lapsed />
    </>,
    {},
    undefined,
    ME,
  );
  queryClient
    .getQueryCache()
    .build(queryClient, { queryKey: ["dues"] })
    .setState({ status: "error", error: signedOut });
  await lostThenHeld(send);
  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  await settle();
  // Opened again, the sheet says it: both tries are told.
  await press("toggle fuel");
  await press("toggle fuel");
  expect(screen.getByRole("status")).toHaveTextContent(/^About an earlier entry: .*may have been/);

  watching(queryClient, goAway);
  unmount();
  await signInAs("u1");
  const notice = await screen.findByRole("dialog", { name: "1 entry may not have been saved" });
  expect(notice).toHaveTextContent(`${MAY_BE}Fuel fill`);
  expect(notice).not.toHaveTextContent(/Not recorded/);
});

test("a try that was saved settles the ones before it, though the last answer was lost before", async () => {
  const send = vi.fn<Send>().mockResolvedValue(1);
  const { queryClient } = renderWithProviders(
    <Entry kind="fuel" send={send} sameEntry />,
    {},
    undefined,
    ME,
  );
  await lostThenHeld(send);
  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  await settle();
  watching(queryClient, goAway);
  expect(localStorage).toHaveLength(0);
});

test("refused on the sheet and then held: one entry, not recorded", async () => {
  const refusal = new ApiError(409, "PERIOD_CLOSED", "July is closed", "req-2");
  const send = vi.fn<Send>().mockRejectedValue(refusal);
  const { queryClient, unmount } = renderWithProviders(
    <Entry kind="fuel" send={send} sameEntry />,
    {},
    undefined,
    ME,
  );
  await press("save fuel");
  await settle();
  onlineManager.setOnline(false);
  await press("save fuel");
  watching(queryClient, goAway);
  unmount();
  await signInAs("u1");
  const notice = await screen.findByRole("dialog", { name: "1 entry was not saved" });
  expect(notice).not.toHaveTextContent("may have been saved");
});

const KINDS = Object.keys(ENTRY_NAMES).filter((kind) => !kind.startsWith("confirm-day"));
describe.each([undefined, true, "replaces"] as const)("sameEntry %s", (sameEntry) => {
  // Whatever a kind says of its requests now or later, and whichever kinds are added.
  test.each(KINDS)(
    "%s: refused by a lapsed sign-in, and then saved, is not noted",
    async (kind) => {
      let failing = true;
      const send = vi.fn<Send>(() => (failing ? Promise.reject(signedOut) : Promise.resolve(1)));
      const { queryClient } = renderEntries(
        send,
        <Entry kind={kind} send={send} {...(sameEntry ? { sameEntry } : {})} />,
        [],
      );
      queryClient
        .getQueryCache()
        .build(queryClient, { queryKey: ["dues"] })
        .setState({ status: "error", error: signedOut });
      const noted = () => {
        noteLostEntries(queryClient, false);
        const all = lostEntriesOf("u1").flatMap(({ notSaved, inDoubt }) => [
          ...notSaved,
          ...inDoubt,
        ]);
        localStorage.clear();
        return all;
      };
      const save = async () => {
        fireEvent.click(screen.getByText(`save ${kind}`));
        await settle();
      };
      await save();
      expect(noted()).toEqual([kind]);
      failing = false;
      await save();
      expect(send).toHaveBeenCalledTimes(2);
      expect(noted()).toEqual([]);
    },
  );
});

test("signing out with a second try waiting says the first may be saved, and discards no entry by name", async () => {
  const send = vi.fn<Send>().mockResolvedValue(1);
  const { unmount } = renderWithProviders(
    <>
      <Entry kind="fuel" send={send} sameEntry />
      <SignOutRow />
    </>,
    {},
    undefined,
    ME,
  );
  await lostThenHeld(send);
  const sheet = await openSignOut();
  expect(sheet).toHaveTextContent(
    "1 entry was sent, but the server didn't answer:Fuel fillIt is waiting to be tried again. Signing out discards that try, and leaves it unknown whether it was saved.",
  );
  expect(sheet).not.toHaveTextContent(/will not be recorded|discard 1/);
  await user.click(screen.getAllByRole("button", { name: "Sign out" }).at(-1) as HTMLElement);
  unmount();
  await signInAs("u1");
  expect(
    await screen.findByRole("dialog", { name: "1 entry may not have been saved" }),
  ).toBeInTheDocument();
});

const GOOD = { id: "n1", userId: "u1", businessName: "Fleet", notSaved: ["fuel"], inDoubt: [] };
test.each([
  ["a business that is not a name", [{ ...GOOD, businessName: { x: 1 } }]],
  ["no person", [{ id: "n1", businessName: null, notSaved: ["fuel"], inDoubt: [] }]],
  ["empty lists", [{ ...GOOD, notSaved: [] }]],
  ["a kind that is not a word", [{ ...GOOD, notSaved: [{}] }]],
  ["things that are not notes", [null, 1, {}]],
  ["a number", 7],
  ["null", null],
])("a stored note with %s is dropped and taken out", async (_what, stored) => {
  localStorage.setItem("fleetsettle.lostEntries", JSON.stringify(stored));
  await signInAs("u1");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(localStorage.getItem("fleetsettle.lostEntries")).toBeNull();
});

test("a stored note that is broken text is taken out, and a good one beside a bad one is kept", async () => {
  localStorage.setItem("fleetsettle.lostEntries", '[{"id":');
  const first = await signInAs("u1");
  expect(localStorage.getItem("fleetsettle.lostEntries")).toBeNull();
  first.unmount();
  localStorage.setItem("fleetsettle.lostEntries", JSON.stringify([{ ...GOOD, id: 3 }, GOOD]));
  await signInAs("u1");
  expect(await screen.findByRole("dialog", { name: "1 entry was not saved" })).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem("fleetsettle.lostEntries") ?? "")).toEqual([GOOD]);
});

test.each(["__proto__", "constructor", "something-older"])(
  "a stored kind this version has no name for (%s) goes by the general one",
  async (kind) => {
    localStorage.setItem(
      "fleetsettle.lostEntries",
      JSON.stringify([{ ...GOOD, notSaved: [kind] }]),
    );
    await signInAs("u1");
    expect(await screen.findByRole("dialog", { name: "1 entry was not saved" })).toHaveTextContent(
      "Other change",
    );
  },
);

function Day({ send }: { send: () => Promise<unknown> }) {
  const day = useKeptMutation({
    mutationKey: ["confirm-day", "dl1", "2026-08-15"],
    mutationFn: (_body: object) => send(),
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

test("a held day is noted under the business it was confirmed in", async () => {
  setSelectedBusinessId("b1");
  const { queryClient } = renderEntries(() => Promise.resolve(1), <Day send={vi.fn()} />);
  queryClient.setQueryData<SessionResponse>(
    ["session"],
    (now) =>
      now && {
        ...now,
        businesses: ["b1", "b2"].map((businessId) => ({
          businessId,
          name: `Fleet ${businessId}`,
          role: "manager",
        })),
      },
  );
  onlineManager.setOnline(false);
  await press("confirm day");
  await press("save fuel");
  // Another tab changes business.
  setSelectedBusinessId("b2");
  watching(queryClient, goAway);
  expect(JSON.parse(localStorage.getItem("fleetsettle.lostEntries") ?? "")).toEqual([
    expect.objectContaining({ businessName: "Fleet b1", notSaved: ["confirm-day", "fuel"] }),
  ]);
});

test("a day whose answer was lost may have been saved, once however often it was tried, until Home has read it", async () => {
  const send = vi.fn().mockRejectedValue(new NoAnswerError(new Error("network")));
  const { queryClient } = renderEntries(() => Promise.resolve(1), <Day send={send} />);
  await press("confirm day");
  await settle();
  const noted = () => {
    watching(queryClient, goAway);
    const stored = localStorage.getItem("fleetsettle.lostEntries");
    localStorage.removeItem("fleetsettle.lostEntries");
    return stored === null ? null : (JSON.parse(stored) as unknown);
  };
  const inDoubt = [expect.objectContaining({ notSaved: [], inDoubt: ["confirm-day"] })];
  expect(noted()).toEqual(inDoubt);
  onlineManager.setOnline(false);
  await press("confirm day");
  expect(noted()).toEqual(inDoubt);

  const day = ["day-record", "dl1", "2026-08-15"];
  queryClient.setQueryData(day, { state: "open" });
  expect(noted()).toEqual(inDoubt);
  queryClient.setQueryData(day, { state: "ran" });
  expect(noted()).toBeNull();
});

test("a session not read when the connection returns: the entry waits for it, counted as waiting", async () => {
  const send = vi.fn<Send>().mockResolvedValue(1);
  const { queryClient } = renderEntries(send);
  const session = queryClient.getQueryData<SessionResponse>(["session"]);
  onlineManager.setOnline(false);
  await press("save fuel");
  queryClient.removeQueries({ queryKey: ["session"] });
  act(() => onlineManager.setOnline(true));
  await settle();
  expect(send).not.toHaveBeenCalled();
  expect(await openSignOut()).toHaveTextContent("1 entry is waiting to be sent:Fuel fill");
  act(() => {
    queryClient.setQueryData(["session"], session);
  });
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
});

test.each(["u1", "u2"])(
  "waiting for the session, then discarded, or read as another's (%s): never sent",
  async (userId) => {
    const send = vi.fn<Send>().mockResolvedValue(1);
    const { queryClient } = renderEntries(send);
    const session = queryClient.getQueryData<SessionResponse>(["session"]);
    onlineManager.setOnline(false);
    await press("save fuel");
    queryClient.removeQueries({ queryKey: ["session"] });
    act(() => onlineManager.setOnline(true));
    await settle();
    if (userId === "u1") queryClient.clear();
    act(() => {
      queryClient.setQueryData(["session"], { ...session, userId });
    });
    await settle();
    expect(send).not.toHaveBeenCalled();
  },
);

test("a photo goes to its entry's business, tried again too", async () => {
  try {
    const { api, sentTo } = realClient();
    function WithPhoto() {
      const photos = usePhotoUpload("expense_receipt", "expense");
      const entry = useEntryMutation(true, {
        entry: "expense",
        mutationFn: () => api.post("/api/expense", {}),
        onSuccess: () => photos.flush("e1"),
      });
      return (
        <>
          <button
            type="button"
            onClick={() =>
              photos.onCapture("p", { blob: new Blob(["x"]), url: "blob:x", flagged: false })
            }
          >
            take
          </button>
          <button type="button" onClick={() => entry.mutate("x")}>
            save with photo
          </button>
          <button type="button" onClick={() => photos.onRetryUpload("p")}>
            retry photo
          </button>
        </>
      );
    }
    setSelectedBusinessId("b1");
    renderWithProviders(<WithPhoto />, api, undefined, ME);
    await press("take");
    onlineManager.setOnline(false);
    await press("save with photo");
    setSelectedBusinessId("b2");
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(sentTo).toHaveLength(2));
    await press("retry photo");
    await waitFor(() => expect(sentTo).toHaveLength(3));
    expect(sentTo.map(([path, business]) => [path.split("?")[0], business])).toEqual([
      ["/api/expense", "b1"],
      ["/api/attachment", "b1"],
      ["/api/attachment", "b1"],
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});

test.each([
  { sameEntry: true as const, what: "one repeat key: the entry is saved", noted: null },
  {
    sameEntry: "replaces" as const,
    what: "each save replaces the last: the later one is not",
    noted: [expect.objectContaining({ notSaved: ["fuel"], inDoubt: [] })],
  },
])(
  "saved, and tapped again before the answer with no connection; $what",
  async ({ sameEntry, noted }) => {
    const send = vi.fn<Send>().mockImplementationOnce(() => {
      // The connection drops again before the second goes.
      onlineManager.setOnline(false);
      return Promise.resolve(1);
    });
    const { queryClient } = renderWithProviders(
      <Entry kind="fuel" send={send} sameEntry={sameEntry} />,
      {},
      undefined,
      ME,
    );
    onlineManager.setOnline(false);
    const button = screen.getByRole("button", { name: "save fuel" });
    act(() => {
      button.click();
      button.click();
    });
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await settle();
    watching(queryClient, goAway);
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem("fleetsettle.lostEntries") ?? "null")).toEqual(noted);
  },
);

test("a day saved, and tapped again before the answer: nothing is noted once Home has it", async () => {
  const send = vi.fn().mockResolvedValue(1);
  const { queryClient } = renderEntries(() => Promise.resolve(1), <Day send={send} />);
  await press("confirm day");
  await settle();
  // As the card does with the answer.
  queryClient.setQueryData(["day-record", "dl1", "2026-08-15"], { state: "ran" });
  onlineManager.setOnline(false);
  await press("confirm day");
  watching(queryClient, goAway);
  expect(localStorage.getItem("fleetsettle.lostEntries")).toBeNull();
});
