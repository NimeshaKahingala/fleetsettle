import { onlineManager, useQuery } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ApiError } from "../../lib/api.js";
import { useQueryState } from "../../lib/useQueryState.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { AppShell } from "./AppShell.js";
import { NotRefreshed } from "./NotRefreshed.js";
import { Sheet } from "./Sheet.js";

/** GAP-321 (M-28). 18:40 UTC on 30 Dec is ten past midnight on the 31st in Colombo; the tests run in Chicago. */
const READ_AT = new Date("2026-12-30T18:40:00Z").getTime();
const LATER = READ_AT + 3 * 60 * 60 * 1000;
const OLD = "What is shown was read on 31 Dec 2026, 00:10 and may have changed.";

type Read = () => Promise<string>;
const down = () => Promise.reject<string>(new TypeError("Failed to fetch"));
const refuse = (status: number) => () =>
  Promise.reject<string>(new ApiError(status, "INTERNAL_ERROR", "no", "r"));

let read: Read;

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
  window.history.pushState(null, "", "/");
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

test("signed out: the figure stays, it says so, and offers to sign in", async () => {
  const user = userEvent.setup();
  const signOut = vi.fn(() => Promise.resolve());
  const { queryClient } = open(<Figures />, signOut);
  await screen.findByText("Rs 500");
  // The guard below goes by the clock.
  vi.useRealTimers();
  read = refuse(401);
  await act(() => queryClient.refetchQueries());
  expect(screen.getByText("Rs 500")).toBeVisible();
  expect(await screen.findByText(`You've been signed out. ${OLD}`)).toBeVisible();
  const button = screen.getByRole("button", { name: "Sign in" });
  // Meant for what stood there a moment ago.
  await user.click(button);
  expect(signOut).not.toHaveBeenCalled();
  await new Promise((resolve) => setTimeout(resolve, 550));
  await user.click(button);
  expect(signOut).toHaveBeenCalledOnce();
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

test("a sheet says it only if it shows what was saved before", async () => {
  const sheets = (
    <>
      <Figures />
      <Sheet open onOpenChange={() => undefined} title="Settlements" showsRecords>
        list
      </Sheet>
    </>
  );
  const { again, rerender } = open(sheets);
  await screen.findByText("Rs 500");
  read = down;
  await again();
  await waitFor(() => expect(screen.getAllByText(/Couldn't refresh/)).toHaveLength(2));
  rerender(
    <AppShell shell="operate">
      <Figures />
      <Sheet open onOpenChange={() => undefined} title="Pay the driver">
        form
      </Sheet>
    </AppShell>,
  );
  await waitFor(() => expect(screen.getAllByText(/Couldn't refresh/)).toHaveLength(1));
});

test("without a query client, as in a primitive's own tests, there is no row", () => {
  const { container } = render(<NotRefreshed place="sheet" />);
  expect(container).toHaveTextContent("");
});
