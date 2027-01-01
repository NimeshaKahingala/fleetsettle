import { onlineManager, useMutation, useQuery } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { currentVisit, leaveScreen, noteDoubt, watchEntryFields } from "../../lib/entryOnScreen.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { AppShell } from "./AppShell.js";
import { NotRefreshed } from "./NotRefreshed.js";
import { Sheet } from "./Sheet.js";
import { useToast } from "./Toast.js";

/** GAP-321 (M-28). 18:40 UTC on 30 Dec is ten past midnight on the 31st in Colombo; the tests run in Chicago. */
const READ_AT = new Date("2026-12-30T18:40:00Z").getTime();
const LATER = READ_AT + 3 * 60 * 60 * 1000;
const OLD = "What is shown was read on 31 Dec 2026, 00:10 and may have changed.";

type Read = () => Promise<string>;
const down = () => Promise.reject<string>(new TypeError("Failed to fetch"));
const refuse = (status: number) => () =>
  Promise.reject<string>(new ApiError(status, "INTERNAL_ERROR", "no", "r"));

let read: Read;
let screens = 0;

beforeAll(watchEntryFields);

function Figures({ name = "driver" }: { name?: string }) {
  const query = useQuery({ queryKey: [name], queryFn: () => read() });
  const state = useQueryState(query);
  return <p>{state.kind === "ready" ? state.data : state.kind}</p>;
}

function open(ui: React.ReactElement = <Figures />, signOut?: () => Promise<void>) {
  const view = renderWithProviders(<AppShell shell="operate">{ui}</AppShell>, {}, signOut);
  const again = async () => {
    vi.setSystemTime(LATER);
    await act(() => view.queryClient.refetchQueries({ type: "active" }));
  };
  return { ...view, again };
}
const row = () => screen.queryByText(/may have changed|signed out/);

beforeEach(() => {
  read = () => Promise.resolve("Rs 500");
  // Another address for each: that a screen has shown a field is kept by its address.
  window.history.pushState(null, "", `/screen/${(screens += 1).toString()}`);
  leaveScreen();
  vi.useFakeTimers({ toFake: ["Date"], now: READ_AT });
});
afterEach(() => {
  onlineManager.setOnline(true);
  vi.useRealTimers();
});

test("a failed re-read keeps the figure and says when it was read, in Colombo's time", async () => {
  const { again } = open();
  await screen.findByText("Rs 500");
  expect(row()).toBeNull();
  read = down;
  await again();
  expect(screen.getByText("Rs 500")).toBeVisible();
  expect(await screen.findByText(`Couldn't refresh. ${OLD}`)).toBeVisible();
});

test("Try again reads it, and the row stays empty for a moment so that a second tap lands on nothing", async () => {
  const user = userEvent.setup();
  const { again } = open();
  await screen.findByText("Rs 500");
  read = down;
  await again();
  read = () => Promise.resolve("Rs 700");
  const button = await screen.findByRole("button", { name: "Try again" });
  const strip = button.parentElement;
  await user.click(button);
  await screen.findByText("Rs 700");
  await waitFor(() => expect(strip).toHaveClass("invisible"));
  expect(strip).toHaveClass("min-h-14");
  await waitFor(() => expect(strip).not.toHaveClass("min-h-14"), { timeout: 2_000 });
  expect(row()).toBeNull();
});

test("the time is the oldest of the reads that failed, whatever else is on screen", async () => {
  const { queryClient } = open(
    <>
      <Figures name="never read again" />
      <Figures name="first" />
      <Figures name="second" />
    </>,
  );
  await waitFor(() => expect(screen.getAllByText("Rs 500")).toHaveLength(3));
  const readAgainAt = async (minutes: number, name: string) => {
    vi.setSystemTime(READ_AT + minutes * 60_000);
    await act(() => queryClient.refetchQueries({ queryKey: [name] }));
  };
  await readAgainAt(5, "first");
  await readAgainAt(10, "second");
  read = down;
  await readAgainAt(20, "second");
  expect(await screen.findByText(/read on 31 Dec 2026, 00:20 and/)).toBeVisible();
  await readAgainAt(20, "first");
  expect(await screen.findByText(/read on 31 Dec 2026, 00:15 and/)).toBeVisible();
});

/** What the browser tells the page of a changed sign-in, with the clock running: the guard on the button goes by it. */
async function signedOut(ui: React.ReactElement) {
  const signOut = vi.fn(() => Promise.resolve());
  const view = open(ui, signOut);
  await screen.findByText("Rs 500");
  vi.useRealTimers();
  read = refuse(401);
  await act(() => view.queryClient.refetchQueries());
  return { ...view, signOut };
}

test("signed out: the figure goes, the words and Sign in stand in its place, and it is back if the sign-in is renewed", async () => {
  const { queryClient } = await signedOut(<Figures />);
  expect(await screen.findByRole("alert")).toHaveTextContent("You've been signed out.");
  expect(screen.getByText("Rs 500").closest(".hidden")).not.toBeNull();
  // Said once.
  expect(screen.queryByText(/may have changed/)).toBeNull();
  // The connection going next does not bring them back; an answer does.
  read = down;
  await act(() => queryClient.refetchQueries());
  expect(screen.getByRole("alert")).toBeInTheDocument();
  read = () => Promise.resolve("Rs 700");
  await act(() => queryClient.refetchQueries());
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(screen.getByText("Rs 700").closest(".hidden")).toBeNull();
});

test("signed out: Sign in is not taken for a tap on what stood there, and nothing comes back while the browser goes", async () => {
  const user = userEvent.setup();
  const { signOut } = await signedOut(<Figures />);
  const button = await screen.findByRole("button", { name: "Sign in" });
  // Meant for what stood there a moment ago.
  await user.click(button);
  expect(signOut).not.toHaveBeenCalled();
  await new Promise((resolve) => setTimeout(resolve, 550));
  await user.click(button);
  expect(signOut).toHaveBeenCalledOnce();
  expect(screen.queryByText("Rs 500")).toBeNull();
});

/** A list to look at in one sheet, or a form with a field in it. */
function InASheet({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <Figures />
      <Sheet open onOpenChange={() => undefined} title={title} heldBy={[["driver"]]}>
        Owed Rs 900
        {children}
      </Sheet>
    </>
  );
}
const ROW = /^You've been signed out\. What is shown was read on/;

test("signed out with something typed: it stays, and the row says it; a form nobody touched does not", async () => {
  const user = userEvent.setup();
  const form = (
    <>
      <Figures />
      <input aria-label="Amount" />
    </>
  );
  const untouched = await signedOut(form);
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  untouched.unmount();
  act(() => leaveScreen());

  read = () => Promise.resolve("Rs 500");
  const { queryClient } = open(form);
  await screen.findByText("Rs 500");
  await user.type(screen.getByLabelText("Amount"), "5");
  read = refuse(401);
  await act(() => queryClient.refetchQueries());
  expect(await screen.findByText(ROW)).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByLabelText("Amount").closest(".hidden")).toBeNull();
});

test("GAP-392: signed out, a toast goes with the figures, and is back with the sign-in", async () => {
  function Say() {
    const { showToast } = useToast();
    return <button onClick={() => showToast({ title: "Rs 7", durationMs: null })}>Say</button>;
  }
  const { again } = open(
    <>
      <Figures />
      <Say />
    </>,
  );
  await screen.findByText("Rs 500");
  await userEvent.click(screen.getByRole("button", { name: "Say" }));
  expect(screen.getByText("Rs 7")).toBeVisible();
  read = refuse(401);
  await again();
  await screen.findByRole("alert");
  expect(screen.queryByText("Rs 7")).toBeNull();
  read = () => Promise.resolve("Rs 500");
  await again();
  expect(await screen.findByText("Rs 7")).toBeVisible();
});

test("signed out with a sheet open that takes no entry: its figures go too, and are back with the sign-in", async () => {
  const user = userEvent.setup();
  const { queryClient } = open(<InASheet title="Settlements">{null}</InASheet>);
  await screen.findByText("Rs 500");
  await user.click(await screen.findByText("Owed Rs 900"));
  read = refuse(401);
  await act(() => queryClient.refetchQueries());
  expect(await screen.findByRole("alert", { hidden: true })).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText("Owed Rs 900")).toBeNull());
  read = () => Promise.resolve("Rs 500");
  await act(() => queryClient.refetchQueries());
  expect(await screen.findByText("Owed Rs 900")).toBeInTheDocument();
});

test("signed out with something typed in a sheet: it stays; whoever signs in next sees nothing of it", async () => {
  const user = userEvent.setup();
  const signOut = vi.fn(() => Promise.resolve());
  const { queryClient } = open(
    <InASheet title="Pay the driver">
      <input aria-label="Amount" />
    </InASheet>,
    signOut,
  );
  await screen.findByText("Rs 500");
  await user.type(await screen.findByLabelText("Amount"), "5");
  vi.useRealTimers();
  read = refuse(401);
  await act(() => queryClient.refetchQueries());
  expect(await within(screen.getByRole("dialog")).findByText(ROW)).toBeInTheDocument();
  expect(screen.getByText("Owed Rs 900")).toBeInTheDocument();
  expect(screen.getByLabelText("Amount")).toHaveValue("5");

  // The next member's own figures, in the same page.
  read = () => Promise.resolve("Rs 1");
  await new Promise((resolve) => setTimeout(resolve, 550));
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sign in" }));
  expect(signOut).toHaveBeenCalledOnce();
  expect(await screen.findByText("Rs 1")).toBeInTheDocument();
  expect(screen.queryByText("Rs 500")).toBeNull();
  expect(screen.getByLabelText("Amount")).toHaveValue("");
});

test("signed out while a save is waiting to be sent: what it was sent from stays", async () => {
  function Save() {
    const { mutate } = useMutation({ mutationFn: () => new Promise(() => undefined) });
    return (
      <button type="button" onClick={() => mutate()}>
        Send
      </button>
    );
  }
  const { queryClient } = open(
    <>
      <Figures />
      <Save />
    </>,
  );
  await screen.findByText("Rs 500");
  await userEvent.click(screen.getByRole("button", { name: "Send" }));
  read = refuse(401);
  await act(() => queryClient.refetchQueries());
  expect(await screen.findByText(ROW)).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("signed out after a save that may have been saved: the screen that says so stays", async () => {
  noteDoubt(currentVisit());
  await signedOut(<Figures />);
  expect(await screen.findByText(/^You've been signed out\. What is shown/)).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  act(() => leaveScreen());
  expect(await screen.findByRole("alert")).toBeInTheDocument();
});

test("once the figures have gone, a sheet opened after that does not bring them back behind it", async () => {
  const { rerender } = await signedOut(<Figures />);
  await screen.findByRole("alert");
  rerender(
    <AppShell shell="operate">
      <Figures />
      <Sheet open onOpenChange={() => undefined} title="Add">
        list
      </Sheet>
    </AppShell>,
  );
  expect(screen.queryByText("list")).toBeNull();
  expect(screen.getByText("Rs 500").closest(".hidden")).not.toBeNull();
});

test("waiting for a connection counts too, without a button that could do nothing", async () => {
  const { queryClient } = open();
  await screen.findByText("Rs 500");
  onlineManager.setOnline(false);
  act(() => void queryClient.refetchQueries());
  expect(await screen.findByText(`No connection. ${OLD}`)).toBeVisible();
  expect(screen.queryByRole("button", { name: /again|sign in/i })).toBeNull();
});

test("a record that is gone, and a read that never worked, have their own words and not this row", async () => {
  const { again } = open();
  await screen.findByText("Rs 500");
  read = refuse(404);
  await again();
  expect(await screen.findByText("error")).toBeVisible();
  expect(row()).toBeNull();
});

test("the session failing alone says nothing, unless it is that the person is signed out", async () => {
  const { again, queryClient } = open(<Figures name="session" />);
  await screen.findByText("Rs 500");
  read = down;
  await again();
  expect(queryClient.getQueryState(["session"])?.status).toBe("error");
  expect(row()).toBeNull();
  read = refuse(401);
  await again();
  expect(await screen.findByText("You've been signed out.")).toBeVisible();
});

test("at the foot, except on a screen that takes an entry, where it leaves the save button in place", async () => {
  const { again, rerender } = open();
  await screen.findByText("Rs 500");
  read = down;
  await again();
  const strip = (await screen.findByText(/Couldn't refresh/)).parentElement;
  expect(strip).not.toHaveClass("order-first");
  rerender(
    <AppShell shell="operate">
      <Figures />
      <input aria-label="Amount" />
    </AppShell>,
  );
  await waitFor(() => expect(strip).toHaveClass("order-first"));
});

test("a sheet says it only of the reads it names, and tries only those again", async () => {
  const sheet = (showsFrom?: readonly [string][]) => (
    <AppShell shell="operate">
      <Figures />
      <Figures name="other" />
      <Sheet
        open
        onOpenChange={() => undefined}
        title="Settlements"
        {...(showsFrom !== undefined ? { showsFrom } : {})}
      >
        list
      </Sheet>
    </AppShell>
  );
  const { rerender, queryClient } = renderWithProviders(sheet([["driver"]]));
  await waitFor(() => expect(screen.getAllByText("Rs 500")).toHaveLength(2));
  const inSheet = () => within(screen.getByRole("dialog")).queryByText(/Couldn't refresh/);
  read = down;
  await act(() => queryClient.refetchQueries({ queryKey: ["other"] }));
  await waitFor(() => expect(screen.getAllByText(/Couldn't refresh/)).toHaveLength(1));
  expect(inSheet()).toBeNull();
  await act(() => queryClient.refetchQueries({ queryKey: ["driver"] }));
  await waitFor(() => expect(inSheet()).toBeVisible());

  const asked = vi.fn(down);
  read = asked;
  vi.useRealTimers();
  await userEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Try again" }),
  );
  await waitFor(() => expect(asked).toHaveBeenCalledOnce());
  rerender(sheet());
  await waitFor(() => expect(inSheet()).toBeNull());
});

test("reads that are only slow are let be by Try again, and all come", async () => {
  vi.useRealTimers();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTimeAsync(ms) });
  const { queryClient } = open();
  await screen.findByText("Rs 500");
  const slowly = vi.fn(
    () => new Promise<string>((resolve) => setTimeout(() => resolve("Rs 700"), 20_000)),
  );
  read = slowly;
  await act(async () => {
    void queryClient.refetchQueries();
    await Promise.resolve();
  });
  await act(() => vi.advanceTimersByTimeAsync(11_000));
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(screen.getByRole("button", { name: "Still trying…" })).toBeVisible();
  await act(() => vi.advanceTimersByTimeAsync(7_000));
  await user.click(screen.getByRole("button", { name: "Still trying…" }));
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(await screen.findByText("Rs 700")).toBeVisible();
  expect(slowly).toHaveBeenCalledOnce();
  await waitFor(() => expect(row()).toBeNull());
});

test("without a query client, as in a primitive's own tests, there is no row", () => {
  const { container } = render(<NotRefreshed place="sheet" />);
  expect(container).toHaveTextContent("");
});
