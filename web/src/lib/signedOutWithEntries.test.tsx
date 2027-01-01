import type { SessionResponse } from "@fleetsettle/shared/schemas";
import { onlineManager, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { LastEntryNote } from "../components/LastEntryNote.js";
import { SignOutRow } from "../components/SignOutRow.js";
import { AppShell } from "../design/primitives/AppShell.js";
import { Sheet } from "../design/primitives/Sheet.js";
import { ToastProvider } from "../design/primitives/Toast.js";
import { FirstRunGate } from "../features/setup/FirstRunGate.js";
import { ApiError, type ApiClient, NoAnswerError } from "./api.js";
import { ApiProvider, useApi } from "./ApiContext.js";
import { AuthActionsProvider } from "./AuthActionsContext.js";
import { leaveScreen, watchEntryFields } from "./entryOnScreen.js";
import { createAppQueryClient } from "./queryClient.js";
import { useEntryMutation } from "./useEntryMutation.js";

/**
 * GAP-347 with GAP-343 and GAP-321: the entries a page holds (M-61) when the
 * session ends, which puts the figures away but keeps what is being entered
 * (M-28). The whole way through: the app, its cover, signing out, and the app
 * started again in the same page for whoever signs in next.
 */
const user = userEvent.setup();
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = (name: string | RegExp) => user.click(button(name));
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));

const FIGURE = "Due from Nimal: Rs 90,000";
const NOT_SAVED = "1 entry was not saved";

/** An entry in a sheet, sent as the sheets of the app send theirs. */
function EntrySheet({ kind, send }: { kind: string; send: Send }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const mutation = useEntryMutation(open, {
    entry: kind,
    sameEntry: true,
    mutationFn: send,
    onSuccess: (_data, _request, onScreen) => {
      if (onScreen) setOpen(false);
    },
  });
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setNote("");
          setOpen(true);
        }}
      >{`Open ${kind}`}</button>
      <Sheet open={open} onOpenChange={setOpen} title={kind}>
        <LastEntryNote mutation={mutation} />
        <input
          aria-label={`Note for ${kind}`}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
        {mutation.error ? <p>Refused: {mutation.error.message}</p> : null}
        <button type="button" onClick={() => mutation.mutate(`${kind} ${note}`.trim())}>
          {`Save ${kind}`}
        </button>
      </Sheet>
    </>
  );
}

/** A screen that is itself the form. */
function EntryScreen({ send }: { send: Send }) {
  const mutation = useEntryMutation(true, {
    entry: "opening-balance",
    sameEntry: "replaces",
    mutationFn: send,
    onSuccess: () => undefined,
  });
  return (
    <>
      <LastEntryNote mutation={mutation} />
      <button type="button" onClick={() => mutation.mutate("list")}>
        Save list
      </button>
    </>
  );
}

function Work({ send }: { send: Send }) {
  const api = useApi();
  const { data } = useQuery({ queryKey: ["dues"], queryFn: () => api.get<string>("/api/dues") });
  const [onForm, setOnForm] = useState(false);
  return (
    <>
      <p>{data}</p>
      <button type="button" onClick={() => setOnForm(!onForm)}>
        The form
      </button>
      {onForm ? <EntryScreen send={send} /> : null}
      <EntrySheet kind="fuel" send={send} />
      <EntrySheet kind="expense" send={send} />
      <input aria-label="On the page" data-testid="page-field" />
      <SignOutRow />
    </>
  );
}

type Send = (request: string) => Promise<unknown>;
const refused = () =>
  Promise.reject<never>(new ApiError(401, "INVALID_TOKEN", "Invalid token", "r1"));
const never = () => new Promise<never>(() => undefined);

const sessionOf = (userId: string): SessionResponse => ({
  userId,
  isPlatformAdmin: false,
  businesses: [{ businessId: "b1", name: "Test Fleet", role: "owner_manager" }],
  pendingRequest: null,
  hadMembership: true,
});

/** The app for u1, on Home. Signing out starts it again for `state.userId`. */
async function openApp() {
  const state = { userId: "u1", signedOut: false };
  const send = vi.fn<Send>(() => (state.signedOut ? refused() : Promise.resolve(1)));
  const get = vi.fn((path: string) =>
    state.signedOut
      ? refused()
      : Promise.resolve(path === "/api/session" ? sessionOf(state.userId) : FIGURE),
  );
  const queryClient = createAppQueryClient(() => get("/api/session"));
  const rawSignOut = vi.fn(() => {
    state.signedOut = false;
    return Promise.resolve();
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ApiProvider client={{ get } as unknown as ApiClient}>
        <AuthActionsProvider queryClient={queryClient} rawSignOut={rawSignOut}>
          <ToastProvider>
            <FirstRunGate
              pathname="/"
              onOpenAdmin={() => undefined}
              renderOperate={() => (
                <AppShell shell="operate" businessName="Test Fleet">
                  <Work send={send} />
                </AppShell>
              )}
              renderReview={() => null}
              renderMine={() => null}
              renderAdmin={() => null}
            />
          </ToastProvider>
        </AuthActionsProvider>
      </ApiProvider>
    </QueryClientProvider>,
  );
  await screen.findByText(FIGURE);
  /** Coming back to the tab: what is on screen is read again. */
  const readAgain = async () => {
    await act(() => queryClient.refetchQueries({ type: "active" }));
    await settle();
  };
  return {
    state,
    send,
    rawSignOut,
    readAgain,
    /** The answer to a read sent before the connection went, heard after. */
    endSessionWhileOffline: async () => {
      const error = new ApiError(401, "INVALID_TOKEN", "Invalid token", "r1");
      act(() => {
        for (const query of queryClient.getQueryCache().findAll({ type: "active" })) {
          query.setState({ status: "error", error });
        }
      });
      await settle();
    },
    endSession: () => {
      state.signedOut = true;
      return readAgain();
    },
  };
}
type Running = Awaited<ReturnType<typeof openApp>>;

/** Saved with no connection, and its sheet closed. */
async function hold(kind: string, note = "") {
  act(() => onlineManager.setOnline(false));
  await press(`Open ${kind}`);
  if (note !== "") await user.type(screen.getByLabelText(`Note for ${kind}`), note);
  await press(`Save ${kind}`);
  await press("Close");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}
const reconnect = () => act(() => onlineManager.setOnline(true));

const figure = () => screen.queryByText(FIGURE);
/** Hidden with its screen, and not only behind a sheet. */
const expectFigureHidden = () => expect(figure()?.closest(".covered") ?? null).not.toBeNull();
const expectFigureShown = () => expect(figure()?.closest(".covered") ?? "shown").toBe("shown");

/** The tap on a "Sign in" that has just appeared is not taken at once. */
async function signInAs({ state, rawSignOut }: Running, userId: string) {
  state.userId = userId;
  await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
  await press("Sign in");
  expect(rawSignOut).toHaveBeenCalledTimes(1);
  await waitFor(expectFigureShown);
  await settle();
}

beforeAll(watchEntryFields);
beforeEach(() => {
  localStorage.clear();
  leaveScreen();
});
afterEach(() => onlineManager.setOnline(true));

test("sign out with an entry held and a form unfinished: staying keeps both", async () => {
  const { send } = await openApp();
  await hold("fuel");
  await user.type(screen.getByTestId("page-field"), "half");
  await user.click(screen.getByText("Sign out"));
  expect(await screen.findByRole("dialog", { name: "Sign out?" })).toHaveTextContent(
    "1 entry is waiting for a connection:Fuel fill",
  );
  await press("Stay signed in");
  expect(screen.getByTestId("page-field")).toHaveValue("half");
  reconnect();
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
});

test("sign out with an entry held and a form unfinished: leaving drops both, and the next session that ends puts the figures away", async () => {
  const app = await openApp();
  await hold("fuel");
  await user.type(screen.getByTestId("page-field"), "half");
  await user.click(screen.getByText("Sign out"));
  app.state.userId = "u2";
  await press("Sign out and discard 1 entry");
  await settle();
  reconnect();
  await waitFor(expectFigureShown);
  await settle();
  expect(app.send).not.toHaveBeenCalled();
  expect(screen.getByTestId("page-field")).toHaveValue("");
  expect(screen.queryByRole("dialog")).toBeNull();

  // What the first person had entered here is not the second one's work.
  await app.endSession();
  expectFigureHidden();
});

test("a save of the first person's in doubt, or answered after they left, keeps nothing on the next one's screen", async () => {
  const app = await openApp();
  let lose: (error: Error) => void = () => undefined;
  app.send
    .mockImplementationOnce(() => Promise.reject(new NoAnswerError("r")))
    .mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          lose = reject;
        }),
    );
  await press("Open fuel");
  await press("Save fuel");
  await settle();
  await press("Close");
  await press("Open expense");
  await press("Save expense");
  await press("Close");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  app.state.userId = "u2";
  await user.click(screen.getByText("Sign out"));
  await press("Sign out");
  await waitFor(expectFigureShown);
  await act(async () => {
    lose(new NoAnswerError("r"));
    await settle();
  });
  await app.endSession();
  expectFigureHidden();
});

test("the session ends with an entry held and no form: refused, the figures go, and the person is told at the next sign-in", async () => {
  const app = await openApp();
  await hold("fuel");
  let refuse: () => void = () => undefined;
  app.send.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        refuse = () => reject(new ApiError(401, "INVALID_TOKEN", "Invalid token", "r2"));
      }),
  );
  reconnect();
  await waitFor(() => expect(app.send).toHaveBeenCalledTimes(1));
  await app.endSession();
  // M-28: while a save is on its way the screen stays, and says so.
  expectFigureShown();
  expect(screen.getByText(/^You've been signed out\. What is shown was read on/)).toBeVisible();
  act(() => refuse());
  await waitFor(expectFigureHidden);

  await signInAs(app, "u1");
  const notice = screen.getByRole("dialog", { name: NOT_SAVED });
  expect(notice).toHaveTextContent("Not recorded. Enter again if still needed:Fuel fill");
  expect(app.send).toHaveBeenCalledTimes(1);
});

test("the session ends with one entry held and the next half typed: the sheet alone stays, and says what became of the first", async () => {
  const app = await openApp();
  await hold("fuel");
  await press("Open fuel");
  await user.type(screen.getByLabelText("Note for fuel"), "half");
  app.state.signedOut = true;
  reconnect();
  await waitFor(() =>
    expect(screen.getByText("An earlier entry was not saved: Invalid token")).toBeVisible(),
  );
  await app.readAgain();
  expectFigureHidden();
  expect(screen.getByLabelText("Note for fuel")).toHaveValue("half");

  // Renewed by itself: nothing is sent again, and the form is as it was left.
  app.state.signedOut = false;
  await app.readAgain();
  expectFigureShown();
  expect(screen.getByLabelText("Note for fuel")).toHaveValue("half");
  expect(app.send).toHaveBeenCalledTimes(1);
});

test("the sign-in renewed by itself: the queue held all the while is sent once, in order, and the unfinished form stays", async () => {
  const app = await openApp();
  await hold("fuel", "one");
  await hold("expense", "two");
  await press("Open fuel");
  await user.type(screen.getByLabelText("Note for fuel"), "half");
  await app.endSessionWhileOffline();
  expectFigureHidden();
  expect(screen.getByLabelText("Note for fuel")).toHaveValue("half");
  expect(screen.getByText(/^Your last entry is waiting for a connection/)).toBeVisible();

  reconnect();
  await waitFor(expectFigureShown);
  await settle();
  expect(app.send.mock.calls.map(([request]) => request)).toEqual(["fuel one", "expense two"]);
  expect(screen.getByLabelText("Note for fuel")).toHaveValue("half");
  await press("Save fuel");
  await waitFor(() => expect(app.send).toHaveBeenLastCalledWith("fuel half"));
  expect(app.send).toHaveBeenCalledTimes(3);
});

test.each(["u1", "u2"])(
  "signed in again with entries held and a form kept, as %s: nothing is sent, and only the one who saved them is told",
  async (next) => {
    const app = await openApp();
    await hold("fuel", "mine");
    await hold("expense", "mine too");
    await press("Open fuel");
    await user.type(screen.getByLabelText("Note for fuel"), "half");
    // The first never answers, so the second still waits behind it.
    app.send.mockImplementationOnce(never);
    reconnect();
    await waitFor(() => expect(app.send).toHaveBeenCalledTimes(1));
    await app.endSession();
    expectFigureHidden();
    await press("Close");
    await signInAs(app, next);

    expect(app.send).toHaveBeenCalledTimes(1);
    if (next === "u1") {
      const notice = screen.getByRole("dialog", { name: NOT_SAVED });
      expect(notice).toHaveTextContent("Not recorded. Enter again if still needed:Expense");
      expect(notice).toHaveTextContent("Check what is recorded before entering it again:Fuel fill");
      await press("I've read this");
    }
    expect(screen.queryByRole("dialog")).toBeNull();
    await press("Open fuel");
    expect(screen.getByLabelText("Note for fuel")).toHaveValue("");
    expect(screen.queryByText(/earlier entry|last entry/)).toBeNull();
  },
);

test("saved as the sheet opened, and refused because the session has ended: the sheet goes with the answer, so the next sign-in says it", async () => {
  const app = await openApp();
  await press("Open fuel");
  let refuse: () => void = () => undefined;
  app.send.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        refuse = () => reject(new ApiError(401, "INVALID_TOKEN", "Invalid token", "r2"));
      }),
  );
  await press("Save fuel");
  await app.endSession();
  expect(screen.getByRole("dialog", { name: "fuel" })).toBeInTheDocument();
  expectFigureHidden();
  act(() => refuse());
  // Nothing was typed in it, so there is nothing left to keep it for.
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await settle();
  await signInAs(app, "u1");
  expect(screen.getByRole("dialog", { name: NOT_SAVED })).toHaveTextContent("Fuel fill");
});

test.each([
  ["typed in, and so kept", "half"],
  ["with nothing typed, and so put away", ""],
])(
  "a held entry refused by the ended session on a sheet opened again %s: said there, and again once signing in has emptied it",
  async (_how, typed) => {
    const app = await openApp();
    await hold("fuel", "one");
    await press("Open fuel");
    if (typed !== "") await user.type(screen.getByLabelText("Note for fuel"), typed);
    app.state.signedOut = true;
    reconnect();
    // The save goes before the reads, so the refusal is on screen first.
    await screen.findByText("An earlier entry was not saved: Invalid token");
    await app.readAgain();
    expectFigureHidden();
    expect(screen.queryAllByRole("dialog")).toHaveLength(typed === "" ? 0 : 1);
    if (typed !== "") await press("Close");
    await signInAs(app, "u1");
    expect(screen.getByRole("dialog", { name: NOT_SAVED })).toHaveTextContent("Fuel fill");
  },
);

test("a refusal seen, and the sign-in back since: it is not said again when the next session ends", async () => {
  const app = await openApp();
  await press("Open fuel");
  await user.type(screen.getByLabelText("Note for fuel"), "one");
  app.state.signedOut = true;
  await press("Save fuel");
  await screen.findByText("Refused: Invalid token");
  await app.readAgain();
  app.state.signedOut = false;
  await app.readAgain();
  await press("Close");
  await app.endSession();
  await signInAs(app, "u1");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("refused behind the cover, on a screen that is itself the form: what nobody could see was not said", async () => {
  const app = await openApp();
  act(() => onlineManager.setOnline(false));
  await press("The form");
  await press("Save list");
  await press("The form");
  await press("The form");
  expect(screen.getByText(/^Your last entry is waiting/)).toBeVisible();
  app.state.signedOut = true;
  let refuse: () => void = () => undefined;
  app.send.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        refuse = () => reject(new ApiError(401, "INVALID_TOKEN", "Invalid token", "r2"));
      }),
  );
  reconnect();
  await waitFor(() => expect(app.send).toHaveBeenCalledTimes(1));
  await app.readAgain();
  act(() => refuse());
  await waitFor(expectFigureHidden);
  await settle();
  await signInAs(app, "u1");
  expect(screen.getByRole("dialog", { name: NOT_SAVED })).toHaveTextContent("Opening balance");
});

test("the session ends while 'Sign out?' is open: it stays over the cover and can be answered", async () => {
  const app = await openApp();
  await hold("fuel");
  await hold("expense");
  app.send.mockImplementationOnce(never);
  reconnect();
  await waitFor(() => expect(app.send).toHaveBeenCalledTimes(1));
  await user.click(screen.getByText("Sign out"));
  await app.endSession();
  expectFigureHidden();
  const question = screen.getByRole("dialog", { name: "Sign out?" });
  expect(question).toHaveTextContent("1 entry is waiting to be sent:Expense");
  expect(question).not.toHaveTextContent("Rs");
  await press("Stay signed in");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  // Once put away the figures stay away.
  expectFigureHidden();
  await signInAs(app, "u1");
  const notice = screen.getByRole("dialog", { name: NOT_SAVED });
  expect(notice).toHaveTextContent("Expense");
  expect(notice).toHaveTextContent("may have been saved");
  expect(app.send).toHaveBeenCalledTimes(1);
});

test("the session ends while 'Sign out?' is open, and it is answered by leaving: what was agreed to is not said again, nor sent", async () => {
  const app = await openApp();
  await hold("fuel");
  await user.click(screen.getByText("Sign out"));
  await app.endSessionWhileOffline();
  expectFigureHidden();
  await press("Sign out and discard 1 entry");
  reconnect();
  await waitFor(expectFigureShown);
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(app.send).not.toHaveBeenCalled();
});

test("the session ends while 'Sign out?' is open and the entry is refused: the question goes, and the loss is still said", async () => {
  const app = await openApp();
  await hold("fuel");
  await user.click(screen.getByText("Sign out"));
  app.state.signedOut = true;
  reconnect();
  await app.readAgain();
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expectFigureHidden();
  await signInAs(app, "u1");
  expect(screen.getByRole("dialog", { name: NOT_SAVED })).toHaveTextContent("Fuel fill");
});

test("the session ends while the lost entries are being read: put away with the screen, and not taken as read", async () => {
  localStorage.setItem(
    "fleetsettle.lostEntries",
    JSON.stringify([
      { id: "n", userId: "u1", businessName: "Test Fleet", notSaved: ["fuel"], inDoubt: [] },
    ]),
  );
  const app = await openApp();
  const notice = () => screen.queryByRole("dialog", { name: NOT_SAVED });
  expect(notice()).toBeInTheDocument();
  await app.endSession();
  await waitFor(() => expect(notice()).toBeNull());
  expectFigureHidden();

  // Renewed by itself, it is back as it was.
  app.state.signedOut = false;
  await app.readAgain();
  expect(notice()).toBeInTheDocument();

  await app.endSession();
  await signInAs(app, "u1");
  expect(notice()).toBeInTheDocument();
  await press("I've read this");
  expect(localStorage.getItem("fleetsettle.lostEntries")).toBeNull();
});
