import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { useAuthActions } from "../../lib/AuthActionsContext.js";
import { currentVisit, leaveScreen, noteSave } from "../../lib/entryOnScreen.js";
import { byKey } from "../../test/byKey.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { ToastProvider, ToastViewport, useToast } from "./Toast.js";

function ToastHarness({
  durationMs,
  onAction,
}: {
  durationMs?: number | null;
  onAction?: () => void;
}) {
  const { showToast } = useToast();
  const toast = {
    title: "Saved",
    description: "The record is ready.",
    ...(durationMs !== undefined ? { durationMs } : {}),
    ...(onAction !== undefined
      ? {
          action: {
            label: "Undo",
            onClick: onAction,
          },
        }
      : {}),
  };
  return (
    <>
      <button type="button" onClick={() => showToast(toast)}>
        Show toast
      </button>
      <ToastViewport />
    </>
  );
}

afterEach(() => {
  vi.useRealTimers();
});

test("GAP-48: shows a toast in the host with polite live-region attributes", () => {
  render(
    <ToastProvider>
      <ToastHarness durationMs={null} />
    </ToastProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Show toast" }));

  expect(screen.getByRole("status")).toHaveTextContent("Saved");
  expect(screen.getByText("The record is ready.")).toBeInTheDocument();
  expect(document.querySelector("#toast-root")).toHaveAttribute("aria-live", "polite");
});

test("GAP-48: dismiss removes the toast", () => {
  render(
    <ToastProvider>
      <ToastHarness durationMs={null} />
    </ToastProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Show toast" }));
  fireEvent.click(screen.getByRole("button", { name: "Dismiss Saved" }));

  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

test("GAP-48: action fires and dismisses the toast", () => {
  const onAction = vi.fn();
  render(
    <ToastProvider>
      <ToastHarness durationMs={null} onAction={onAction} />
    </ToastProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Show toast" }));
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));

  expect(onAction).toHaveBeenCalledOnce();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

test("GAP-48: default timeout is M-11's 5 seconds", () => {
  vi.useFakeTimers();
  render(
    <ToastProvider>
      <ToastHarness />
    </ToastProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Show toast" }));
  expect(screen.getByRole("status")).toBeInTheDocument();

  act(() => {
    vi.advanceTimersByTime(4999);
  });
  expect(screen.getByRole("status")).toBeInTheDocument();

  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

test("ToastViewport keeps AppShell's reserved host when no provider is present", () => {
  render(<ToastViewport />);

  expect(document.querySelector("#toast-root")).toBeInTheDocument();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

describe("GAP-392: one that comes by itself", () => {
  /** A screen, with an entry on it or not, that a toast can come to. */
  function Screen({
    entry,
    durationMs = null,
  }: {
    entry: string | null;
    durationMs?: number | null;
  }) {
    const { showToast } = useToast();
    const { signOut } = useAuthActions();
    return (
      <>
        <h1>{entry ?? "Lease"}</h1>
        {entry !== null ? <input aria-label={entry} /> : null}
        <button onClick={() => showToast({ title: "Rs 7 was saved", durationMs })}>Comes</button>
        <button onClick={() => void signOut()}>Sign out</button>
        <ToastViewport />
      </>
    );
  }
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const said = () => screen.queryByText("Rs 7 was saved");

  test("waits while the screen takes an entry, from one form to the next, and is said once that is left", async () => {
    const { rerender } = renderWithProviders(<Screen entry="Amount" />);
    press("Comes");
    expect(said()).toBeNull();
    rerender(<Screen key="next" entry="Driver" />);
    expect(said()).toBeNull();
    rerender(<Screen entry={null} />);
    expect(await screen.findByText("Rs 7 was saved")).toBeInTheDocument();
    // And goes back to waiting, if it was not put away.
    rerender(<Screen entry="Amount" />);
    await vi.waitFor(() => expect(said()).toBeNull());
  });

  test("waits on a form whose save was refused too: it is at the foot, where the save button is", () => {
    renderWithProviders(<Screen entry="Amount" />);
    act(() => noteSave(true, currentVisit()));
    press("Comes");
    expect(said()).toBeNull();
    act(leaveScreen);
  });

  test("its 5 seconds start when it is shown, not while it waits", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { rerender } = renderWithProviders(<Screen entry="Amount" durationMs={5_000} />);
    press("Comes");
    act(() => void vi.advanceTimersByTime(20_000));
    rerender(<Screen entry={null} durationMs={5_000} />);
    expect(await screen.findByText("Rs 7 was saved")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(5_000));
    expect(said()).toBeNull();
  });

  test("one still waiting is gone with the person who signs out", async () => {
    const { rerender } = renderWithProviders(<Screen entry="Amount" />);
    press("Comes");
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    rerender(<Screen entry={null} />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(said()).toBeNull();
  });

  test("put away, focus goes to the screen's heading and not to the top of the page", async () => {
    renderWithProviders(<Screen entry={null} />);
    press("Comes");
    await byKey(userEvent.setup()).click(screen.getByRole("button", { name: /^Dismiss/ }));
    expect(said()).toBeNull();
    expect(screen.getByRole("heading", { name: "Lease" })).toHaveFocus();
  });
});
