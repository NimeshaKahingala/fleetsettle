import { asBusinessDate } from "@fleetsettle/shared";
import { onlineManager, useMutation } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AgeingReportScreen } from "../../features/reports/AgeingReportScreen.js";
import { ReportDateRangeFields } from "../../features/reports/ReportDateRangeFields.js";
import { usePhotoUpload } from "../../lib/attachmentUploader.js";
import { EntityPicker } from "../../components/EntityPicker.js";
import { MoneyField } from "../../components/MoneyField.js";
import { VehicleReportControls } from "../../features/reports/VehicleReportControls.js";
import { currentVisit, leaveScreen, noteSave, watchEntryFields } from "../../lib/entryOnScreen.js";
import { renderWithProviders } from "../../test/renderWithProviders.js";
import { Sheet } from "./Sheet.js";
import { UpdatePrompt } from "./UpdatePrompt.js";

const update = vi.hoisted(() => ({
  ready: false,
  listeners: new Set<() => void>(),
  reload: vi.fn(),
}));
vi.mock("../../lib/appUpdate.js", () => ({
  isUpdateReady: () => update.ready,
  subscribeToUpdate: (listener: () => void) => {
    update.listeners.add(listener);
    return () => update.listeners.delete(listener);
  },
  reloadApp: update.reload,
  checkForUpdate: () => undefined,
}));

function deploy() {
  act(() => {
    update.ready = true;
    for (const listener of update.listeners) listener();
  });
}

const words = () => screen.queryByText(/A new version is ready/);
const reload = () => screen.queryByRole("button", { name: "Reload the app", hidden: true });

/** Past the moment in which a tap is taken to be meant for what stood there before. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 550));

/** A promise the test answers itself. */
function held() {
  let answer: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    answer = resolve;
  });
  return { promise, answer };
}

watchEntryFields();
beforeEach(() => {
  update.ready = false;
  update.reload.mockClear();
  window.history.pushState(null, "", "/");
});
afterEach(() => {
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
});

test("nothing is shown until there is a new version", () => {
  renderWithProviders(<UpdatePrompt lowest />);
  expect(words()).toBeNull();
  expect(reload()).toBeNull();
});

test("a new version is said politely, takes no focus, and the button reloads", async () => {
  renderWithProviders(
    <>
      <button type="button">Elsewhere</button>
      <UpdatePrompt lowest />
    </>,
  );
  const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
  elsewhere.focus();
  deploy();
  expect(words()?.closest("[aria-live]")).toHaveAttribute("aria-live", "polite");
  expect(elsewhere).toHaveFocus();
  expect(update.reload).not.toHaveBeenCalled();
  await settle();
  await userEvent.click(screen.getByRole("button", { name: "Reload the app" }));
  expect(update.reload).toHaveBeenCalledTimes(1);
});

function SaveButton({ answer }: { answer: Promise<void> }) {
  const save = useMutation({ mutationFn: () => answer });
  return (
    <button type="button" onClick={() => save.mutate()}>
      Save
    </button>
  );
}

test("no reload while a save is unanswered; offered again once it is", async () => {
  const { promise, answer } = held();
  renderWithProviders(
    <>
      <SaveButton answer={promise} />
      <UpdatePrompt lowest />
    </>,
  );
  deploy();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(reload()).toBeNull());
  expect(words()).toHaveTextContent("A new version is ready.");
  answer();
  await waitFor(() => expect(reload()).not.toBeNull());
});

test("no reload while a save made offline waits to be sent", async () => {
  onlineManager.setOnline(false);
  const { queryClient } = renderWithProviders(
    <>
      <SaveButton answer={Promise.resolve()} />
      <UpdatePrompt lowest />
    </>,
  );
  deploy();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(reload()).toBeNull());
  expect(queryClient.getMutationCache().getAll()[0]?.state.isPaused).toBe(true);
  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(reload()).not.toBeNull());
});

test("offline there is no button, and the words say when there will be", () => {
  const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  renderWithProviders(<UpdatePrompt lowest />);
  deploy();
  expect(words()).toHaveTextContent("A new version is ready. Reload when you're back online.");
  expect(reload()).toBeNull();
  onLine.mockReturnValue(true);
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
  expect(reload()).not.toBeNull();
});

test("no reload behind an open sheet; offered once it closes", async () => {
  const at = (open: boolean) => (
    <>
      <Sheet open={open} onOpenChange={() => undefined} title="Collect payment">
        <input aria-label="Note" />
      </Sheet>
      <UpdatePrompt lowest />
    </>
  );
  const { rerender } = renderWithProviders(at(true));
  deploy();
  expect(words()).not.toBeNull();
  expect(reload()).toBeNull();
  rerender(at(false));
  await waitFor(() => expect(reload()).not.toBeNull());
});

/** The shape of the "start a rental" screen: fields first, then a step with none. */
function Steps() {
  const [last, setLast] = useState(false);
  return last ? (
    <p>Ready to start this rental</p>
  ) : (
    <>
      <input aria-label="Due day" />
      <button type="button" onClick={() => setLast(true)}>
        Next
      </button>
    </>
  );
}

test("nothing is shown on a screen that takes an entry, to its last step, until it is left", async () => {
  window.history.pushState(null, "", "/vehicles/v1/lease/new");
  const { rerender } = renderWithProviders(
    <>
      <Steps />
      <UpdatePrompt lowest />
    </>,
  );
  deploy();
  expect(words()).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByText("Ready to start this rental")).toBeInTheDocument();
  expect(words()).toBeNull();
  expect(reload()).toBeNull();
  window.history.pushState(null, "", "/vehicles");
  rerender(
    <>
      <p>Vehicles</p>
      <UpdatePrompt lowest />
    </>,
  );
  await waitFor(() => expect(reload()).not.toBeNull());
});

test("a report's dates are not an entry", () => {
  const day = asBusinessDate("2026-12-29");
  renderWithProviders(
    <>
      <ReportDateRangeFields from={day} to={day} today={day} onParamsChange={() => undefined} />
      <UpdatePrompt lowest />
    </>,
  );
  deploy();
  expect(reload()).not.toBeNull();
});

function ReceiptPhoto() {
  const photos = usePhotoUpload("expense_receipt", "expense");
  return (
    <>
      <button
        type="button"
        onClick={() =>
          photos.onCapture("p", {
            blob: new Blob(["x"], { type: "image/jpeg" }),
            url: "blob:x",
            flagged: false,
          })
        }
      >
        Take
      </button>
      <button type="button" onClick={() => photos.flush("e1")}>
        Send
      </button>
    </>
  );
}

test("no reload while a photo is on its way", async () => {
  const { promise, answer } = held();
  renderWithProviders(
    <>
      <ReceiptPhoto />
      <UpdatePrompt lowest />
    </>,
    { postBinary: <T,>() => promise as Promise<T> },
  );
  deploy();
  await userEvent.click(screen.getByRole("button", { name: "Take" }));
  await userEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(reload()).toBeNull();
  answer();
  await waitFor(() => expect(reload()).not.toBeNull());
});

test("a tap as the button appears is not taken; the next one is", async () => {
  renderWithProviders(<UpdatePrompt lowest />);
  deploy();
  await userEvent.click(screen.getByRole("button", { name: "Reload the app" }));
  expect(update.reload).not.toHaveBeenCalled();
  await settle();
  await userEvent.click(screen.getByRole("button", { name: "Reload the app" }));
  expect(update.reload).toHaveBeenCalledTimes(1);
});

test("the keyboard is not held back", async () => {
  renderWithProviders(<UpdatePrompt lowest />);
  deploy();
  await userEvent.tab();
  await userEvent.keyboard("{Enter}");
  expect(update.reload).toHaveBeenCalledTimes(1);
});

test("a save that starts just before the tap, with the button still drawn, stops the reload", async () => {
  const { promise, answer } = held();
  const { queryClient } = renderWithProviders(<UpdatePrompt lowest />);
  deploy();
  await settle();
  const button = screen.getByRole("button", { name: "Reload the app" });
  act(() => {
    void queryClient
      .getMutationCache()
      .build(queryClient, { mutationFn: () => promise })
      .execute(undefined);
    fireEvent.click(button, { detail: 1 });
  });
  expect(update.reload).not.toHaveBeenCalled();
  answer();
});

const day = asBusinessDate("2026-12-29");

test.each([
  [
    "a picker",
    <EntityPicker key="p" label="Customer" options={[]} value={null} onChange={() => undefined} />,
  ],
  ["an amount", <MoneyField key="m" label="Amount" valueMinor={null} onChange={() => undefined} />],
])("a screen whose only field is %s takes an entry", (_, field) => {
  renderWithProviders(
    <>
      {field}
      <UpdatePrompt lowest />
    </>,
  );
  deploy();
  expect(words()).toBeNull();
});

test.each([
  [
    "who is overdue",
    <AgeingReportScreen
      key="a"
      asOfDate={day}
      today={day}
      onParamsChange={() => undefined}
      onBack={() => undefined}
    />,
  ],
  [
    "one vehicle's report",
    <VehicleReportControls
      key="v"
      from={day}
      to={day}
      today={day}
      onParamsChange={() => undefined}
    />,
  ],
])("the fields of %s are not an entry", async (_, report) => {
  renderWithProviders(
    <>
      {report}
      <UpdatePrompt lowest />
    </>,
    { get: <T,>() => Promise.resolve([] as T) },
  );
  deploy();
  await waitFor(() => expect(reload()).not.toBeNull());
});

test("a save refused on an entry screen says why it may be, without a button, until one succeeds", () => {
  renderWithProviders(
    <>
      <input aria-label="Due day" />
      <UpdatePrompt lowest />
    </>,
  );
  deploy();
  expect(words()).toBeNull();
  act(() => noteSave(true, currentVisit()));
  expect(words()).toHaveTextContent(
    "A new version is ready. This may not save until you leave this screen and reload.",
  );
  expect(reload()).toBeNull();
  // Above the content, so that the save button under it stays put.
  expect(words()?.parentElement).toHaveClass("order-first");
  act(() => noteSave(false, currentVisit()));
  expect(words()).toBeNull();
});

test("a photo that failed is named beside the button, until it is sent", async () => {
  const postBinary = vi.fn().mockRejectedValueOnce(new TypeError("no network"));
  postBinary.mockResolvedValue({});
  renderWithProviders(
    <>
      <ReceiptPhoto />
      <UpdatePrompt lowest />
    </>,
    { postBinary },
  );
  deploy();
  await userEvent.click(screen.getByRole("button", { name: "Take" }));
  await userEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() =>
    expect(words()).toHaveTextContent(
      "A new version is ready. A receipt photo has not been sent, and reloading loses it. If the cost is on a vehicle, trip or incident, you can send it again from there.",
    ),
  );
  expect(reload()).not.toBeNull();
  // The same photo again, as its own Retry does.
  await userEvent.click(screen.getByRole("button", { name: "Send" }));
  await waitFor(() => expect(words()?.textContent).toBe("A new version is ready."));
});

test("a refusal goes with the form it was sent from, and a late one does not mark the next form", () => {
  renderWithProviders(
    <>
      <input aria-label="Due day" />
      <UpdatePrompt lowest />
    </>,
  );
  const sentOn = currentVisit();
  // Before there is a new version, so nothing on the page is being read yet.
  noteSave(true, sentOn);
  leaveScreen();
  deploy();
  expect(words()).toBeNull();
  act(() => noteSave(true, sentOn));
  expect(words()).toBeNull();
  act(() => noteSave(true, currentVisit()));
  expect(words()).toHaveTextContent(/This may not save/);
  // Nor does a late success from before unsay it.
  act(() => noteSave(false, sentOn));
  expect(words()).not.toBeNull();
  act(() => leaveScreen());
});
