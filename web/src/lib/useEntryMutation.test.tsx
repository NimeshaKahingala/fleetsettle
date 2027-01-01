import { onlineManager } from "@tanstack/react-query";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { LastEntryNote } from "../components/LastEntryNote.js";
import { renderWithProviders } from "../test/renderWithProviders.js";
import { ApiError, NoAnswerError } from "./api.js";
import type { SameEntry } from "./entryTries.js";
import { useEntryMutation } from "./useEntryMutation.js";

/** GAP-280 (M-61). What every sheet built on the hook relies on. */

type Send = (request: string) => Promise<unknown>;
interface SheetProps {
  kind: string;
  send: Send;
  onSaved?: (request: string, onScreen: boolean) => void;
  sameEntry?: SameEntry;
}

function Sheet({ kind, send, onSaved, ...options }: SheetProps) {
  const [open, setOpen] = useState(true);
  const [text, setText] = useState("");
  const mutation = useEntryMutation(open, {
    entry: kind,
    ...options,
    mutationFn: send,
    onSuccess: (_data, request, onScreen) => onSaved?.(request, onScreen),
  });
  return (
    <section aria-label={kind}>
      <button type="button" onClick={() => setOpen(!open)}>{`toggle ${kind}`}</button>
      {open ? (
        <>
          <LastEntryNote mutation={mutation} />
          <input aria-label={kind} value={text} onChange={(e) => setText(e.target.value)} />
          <button
            type="button"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate(text)}
          >{`save ${kind}`}</button>
          {mutation.isError ? <p>{`own: ${mutation.error.message}`}</p> : null}
        </>
      ) : null}
    </section>
  );
}

const user = userEvent.setup();
const press = (name: string) => user.click(screen.getByRole("button", { name }));
const save = async (kind: string, text: string) => {
  await user.clear(screen.getByLabelText(kind, { selector: "input" }));
  await user.type(screen.getByLabelText(kind, { selector: "input" }), text);
  await press(`save ${kind}`);
};
const reopen = async (kind: string) => {
  await press(`toggle ${kind}`);
  await press(`toggle ${kind}`);
};
const refused = () => new ApiError(409, "PERIOD_CLOSED", "July is closed", "req-1");

afterEach(() => onlineManager.setOnline(true));

test("entries of different kinds are sent one at a time, in the order they were saved", async () => {
  const answers: (() => void)[] = [];
  const send = vi.fn(
    (_request: string) => new Promise((resolve) => answers.push(() => resolve(1))),
  );
  renderWithProviders(
    <>
      <Sheet kind="fuel" send={send} />
      <Sheet kind="advance" send={send} />
    </>,
  );
  onlineManager.setOnline(false);
  await save("fuel", "first");
  await save("advance", "second");
  await reopen("fuel");
  await save("fuel", "third");

  onlineManager.setOnline(true);
  for (const sent of [["first"], ["first", "second"], ["first", "second", "third"]]) {
    await waitFor(() => expect(send.mock.calls.flat()).toEqual(sent));
    // Never the next one before this one is answered.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(send.mock.calls.flat()).toEqual(sent);
    act(() => answers.at(-1)?.());
  }
});

test("one refused does not stop the next, and the refusal is said once", async () => {
  const send = vi.fn((request: string) =>
    request === "first" ? Promise.reject(refused()) : Promise.resolve(1),
  );
  renderWithProviders(<Sheet kind="fuel" send={send} />);
  onlineManager.setOnline(false);
  await save("fuel", "first");
  await reopen("fuel");
  await save("fuel", "second");
  await press("toggle fuel");

  onlineManager.setOnline(true);
  await waitFor(() => expect(send.mock.calls.flat()).toEqual(["first", "second"]));
  // Nobody was looking when it was refused, so the next opening says it.
  await press("toggle fuel");
  expect(
    await screen.findByText("An earlier entry was not saved: July is closed"),
  ).toBeInTheDocument();
  await reopen("fuel");
  expect(screen.queryByText(/July is closed/)).toBeNull();
});

test("a refusal read on the sheet it belongs to is not said again", async () => {
  renderWithProviders(<Sheet kind="fuel" send={() => Promise.reject(refused())} />);
  await save("fuel", "first");
  expect(await screen.findByText("own: July is closed")).toBeInTheDocument();
  await reopen("fuel");
  expect(screen.queryByText(/July is closed/)).toBeNull();
});

test("a save whose answer was lost is said again at the next opening: it is still in doubt", async () => {
  const lost = new NoAnswerError(undefined);
  renderWithProviders(<Sheet kind="fuel" send={() => Promise.reject(lost)} />);
  await save("fuel", "first");
  expect(await screen.findByText(`own: ${lost.message}`)).toBeInTheDocument();
  await reopen("fuel");
  expect(screen.getByText(`About an earlier entry: ${lost.message}`)).toBeInTheDocument();
});

test.each([
  { name: "carrying one repeat key", options: { sameEntry: true as const }, notes: 0 },
  { name: "with no key, so both may be recorded", options: {}, notes: 1 },
])("tried again and saved, $name: $notes note(s) of doubt", async ({ options, notes }) => {
  const send = vi.fn<Send>().mockResolvedValue(1);
  send.mockRejectedValueOnce(new NoAnswerError(undefined));
  renderWithProviders(<Sheet kind="fuel" send={send} {...options} />);
  await save("fuel", "first");
  expect(await screen.findByText(/^own: /)).toBeInTheDocument();
  await press("save fuel");
  await waitFor(() => expect(screen.queryByText(/^own: /)).toBeNull());
  expect(send).toHaveBeenCalledTimes(2);
  await reopen("fuel");
  expect(screen.queryAllByText(/^About an earlier entry/)).toHaveLength(notes);
});

test.each([
  { name: "a refusal", error: refused(), says: /^An earlier entry was not saved: July is closed/ },
  { name: "a lost answer", error: new NoAnswerError(undefined), says: /^About an earlier entry: / },
])("$name is told though the same opening had saved before it", async ({ error, says }) => {
  const send = vi.fn<Send>().mockResolvedValueOnce(1).mockRejectedValueOnce(error);
  renderWithProviders(<Sheet kind="fuel" send={send} sameEntry="replaces" />);
  await save("fuel", "first");
  await waitFor(() => expect(screen.getByRole("button", { name: "save fuel" })).toBeEnabled());
  onlineManager.setOnline(false);
  await save("fuel", "second");
  await press("toggle fuel");
  onlineManager.setOnline(true);
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  await press("toggle fuel");
  expect(await screen.findByText(says)).toBeInTheDocument();
});

test("a save from another opening settles nothing", async () => {
  const send = vi.fn<Send>().mockRejectedValueOnce(refused()).mockResolvedValue(1);
  renderWithProviders(<Sheet kind="fuel" send={send} sameEntry />);
  onlineManager.setOnline(false);
  await save("fuel", "first");
  await reopen("fuel");
  await save("fuel", "second");
  await press("toggle fuel");
  onlineManager.setOnline(true);
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  await press("toggle fuel");
  expect(await screen.findByText(/^An earlier entry was not saved/)).toBeInTheDocument();
});

test("tried again with no connection, the doubt goes when that try is saved", async () => {
  const send = vi.fn<Send>().mockResolvedValue(1);
  send.mockRejectedValueOnce(new NoAnswerError(undefined));
  renderWithProviders(<Sheet kind="fuel" send={send} sameEntry />);
  await save("fuel", "first");
  expect(await screen.findByText(/^own: /)).toBeInTheDocument();
  onlineManager.setOnline(false);
  await press("save fuel");
  await reopen("fuel");
  expect(screen.getByText(/^About an earlier entry/)).toBeInTheDocument();
  onlineManager.setOnline(true);
  expect(await screen.findByText("Your last entry was saved.")).toBeInTheDocument();
  expect(screen.queryByText(/^About an earlier entry/)).toBeNull();
});

test("a failure nobody saw is still said an hour later", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const send = vi.fn(() => Promise.reject(refused()));
    const { rerender } = renderWithProviders(<Sheet kind="fuel" send={send} />);
    onlineManager.setOnline(false);
    await save("fuel", "first");
    rerender(<p>elsewhere</p>);
    onlineManager.setOnline(true);
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    await act(() => vi.advanceTimersByTimeAsync(60 * 60 * 1000));
    rerender(<Sheet kind="fuel" send={send} />);
    expect(screen.getByText("An earlier entry was not saved: July is closed")).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

test("its answer may only act on the opening that sent it, and never after leaving", async () => {
  const onSaved = vi.fn();
  const send = () => Promise.resolve(1);
  const { rerender } = renderWithProviders(<Sheet kind="fuel" send={send} onSaved={onSaved} />);
  await save("fuel", "seen");
  await waitFor(() => expect(onSaved).toHaveBeenLastCalledWith("seen", true));

  onlineManager.setOnline(false);
  await reopen("fuel");
  await save("fuel", "reopened");
  await reopen("fuel");
  onlineManager.setOnline(true);
  await waitFor(() => expect(onSaved).toHaveBeenLastCalledWith("reopened", false));

  onlineManager.setOnline(false);
  await save("fuel", "left");
  rerender(<p>elsewhere</p>);
  onlineManager.setOnline(true);
  await waitFor(() => expect(onSaved).toHaveBeenLastCalledWith("left", false));
  expect(onSaved).toHaveBeenCalledTimes(3);
});

test("the note is about this kind of entry only", async () => {
  renderWithProviders(
    <>
      <Sheet kind="fuel" send={() => Promise.resolve(1)} />
      <Sheet kind="advance" send={() => Promise.resolve(1)} />
    </>,
  );
  onlineManager.setOnline(false);
  await save("fuel", "first");
  expect(screen.getAllByRole("status")).toHaveLength(1);
  await reopen("advance");
  expect(screen.getAllByRole("status")).toHaveLength(1);
});

const DOUBT = "The server didn't answer, so this may have been saved.";
const HELD_DOUBT = `${DOUBT} It is waiting for a connection to be tried again. Keep the app open until then.`;
const notes = () =>
  screen.getAllByRole("status").flatMap((s) => [...s.children].map((p) => p.textContent));

test("unanswered, held, then refused with the sheet closed: one entry, in doubt, in one line at every step", async () => {
  const lost = new NoAnswerError(undefined);
  let refuse: (() => void) | undefined;
  const send = vi
    .fn<Send>()
    .mockRejectedValueOnce(lost)
    .mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        refuse = () => reject(new ApiError(401, "INVALID_TOKEN", "Invalid token", "req-1"));
      }),
    );
  renderWithProviders(<Sheet kind="fuel" send={send} sameEntry />);
  await save("fuel", "first");
  expect(await screen.findByText(/^own: /)).toBeInTheDocument();
  onlineManager.setOnline(false);
  await press("save fuel");
  expect(notes()).toEqual([`About your last entry: ${HELD_DOUBT}`]);
  // Read once and still not settled, so it is there again.
  for (let opening = 0; opening < 2; opening += 1) {
    await reopen("fuel");
    expect(notes()).toEqual([`About an earlier entry: ${HELD_DOUBT}`]);
  }

  act(() => onlineManager.setOnline(true));
  await waitFor(() =>
    expect(notes()).toEqual([`About an earlier entry: ${DOUBT} It is being tried again.`]),
  );
  await press("toggle fuel");
  act(() => refuse?.());
  await press("toggle fuel");
  await waitFor(() => expect(notes()).toEqual([`About an earlier entry: ${lost.message}`]));
  await reopen("fuel");
  expect(screen.queryByRole("status")).toBeNull();
});

test("two taps at once are one entry: one waiting, and one saved though the second is then refused", async () => {
  const send = vi.fn<Send>().mockResolvedValueOnce(1).mockRejectedValueOnce(refused());
  renderWithProviders(<Sheet kind="fuel" send={send} sameEntry />);
  await user.type(screen.getByLabelText("fuel", { selector: "input" }), "first");
  onlineManager.setOnline(false);
  const button = screen.getByRole("button", { name: "save fuel" });
  act(() => {
    button.click();
    button.click();
  });
  await reopen("fuel");
  expect(notes()).toEqual([
    "Your last entry is waiting for a connection. Keep the app open until it is sent.",
  ]);
  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(notes()).toEqual(["Your last entry was saved."]));
  await reopen("fuel");
  expect(screen.queryByRole("status")).toBeNull();
});
