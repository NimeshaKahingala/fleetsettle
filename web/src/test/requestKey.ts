import { onlineManager } from "@tanstack/react-query";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { expect, vi } from "vitest";
import { ApiError } from "../lib/api.js";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An `api.post` whose latest call waits until the test answers it or loses its answer. */
export function unansweredPost() {
  let settle: { resolve: (value: unknown) => void; reject: (err: Error) => void } | undefined;
  const post = vi.fn((_path: string, _body: unknown) => {
    return new Promise<never>((resolve, reject) => {
      settle = { resolve: resolve as (value: unknown) => void, reject };
    });
  });
  return {
    post,
    answer: (value: unknown) => settle?.resolve(value),
    loseAnswer: () => settle?.reject(new Error("network")),
    refuse: (error: Error) => settle?.reject(error),
  };
}

/** The body of each call to `post`, in order. */
function sentBodies({ post }: ReturnType<typeof unansweredPost>): { requestKey: string }[] {
  return post.mock.calls.map(([, body]) => body as { requestKey: string });
}

/**
 * GAP-274, for a money sheet already filled in: its save button is tapped with
 * no connection, sent when the connection returns, and tapped again after no
 * answer came. Every send must carry the key taken at the first tap (taken any
 * later, it could be the next entry's), and the button must wait meanwhile.
 */
export async function expectOneKeyPerEntry(
  user: ReturnType<typeof userEvent.setup>,
  saveButton: string | RegExp,
  unanswered: ReturnType<typeof unansweredPost>,
): Promise<void> {
  const { post, loseAnswer } = unanswered;
  const save = () => screen.getByRole("button", { name: saveButton });
  const minted = vi.spyOn(crypto, "randomUUID");
  try {
    onlineManager.setOnline(false);
    await user.click(save());
    await waitFor(() => expect(save()).toBeDisabled());
    expect(post).not.toHaveBeenCalled();
    expect(minted).toHaveBeenCalledTimes(1);

    onlineManager.setOnline(true);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(save()).toBeDisabled();

    loseAnswer();
    await waitFor(() => expect(save()).toBeEnabled());
    await user.click(save());
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));

    const key: unknown = minted.mock.results[0]?.value;
    expect(key).toMatch(UUID_RE);
    expect(sentBodies(unanswered).map((body) => body.requestKey)).toEqual([key, key]);
  } finally {
    onlineManager.setOnline(true);
    minted.mockRestore();
  }
}

/** What a request that must carry a repeat key looks like, whatever the key is. */
export const withRequestKey = (body: unknown): object => ({
  ...(body as object),
  requestKey: expect.stringMatching(UUID_RE) as string,
});

/** Two entries, each under a key of its own. */
export function expectKeyEach(calls: [path: string, body: unknown][]): void {
  const keys = calls.map(([, body]) => (body as { requestKey: string }).requestKey);
  expect(keys).toEqual([expect.stringMatching(UUID_RE), expect.stringMatching(UUID_RE)]);
  expect(keys[1]).not.toBe(keys[0]);
}

/**
 * GAP-280 (M-61), for a sheet with a repeat key, already filled in: its first
 * try gets no answer and the second, the same request with the same key, is
 * saved. The key makes them one entry, so the next opening has no doubt to tell.
 */
export async function expectNoDoubtLeft(
  user: ReturnType<typeof userEvent.setup>,
  saveButton: string | RegExp,
  unanswered: ReturnType<typeof unansweredPost>,
  /** The sheet closed itself on being saved. */
  openAgain: () => void | Promise<void> = () => {
    fireEvent.click(screen.getByText("toggle"));
  },
): Promise<void> {
  const save = () => screen.getByRole("button", { name: saveButton });
  await user.click(save());
  await waitFor(() => expect(unanswered.post).toHaveBeenCalledTimes(1));
  unanswered.loseAnswer();
  await waitFor(() => expect(save()).toBeEnabled());
  await user.click(save());
  await waitFor(() => expect(unanswered.post).toHaveBeenCalledTimes(2));
  const [first, second] = sentBodies(unanswered);
  expect(first?.requestKey).toMatch(UUID_RE);
  expect(second).toEqual(first);
  unanswered.answer({ id: "second" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  await openAgain();
  await screen.findByRole("dialog");
  expect(screen.queryByText(/earlier entry/)).toBeNull();
}

const REUSED =
  "This was already saved, with different details. Close this, check what was recorded, and correct that record if it is wrong.";

/**
 * GAP-279 (F-2.2), for a sheet with a repeat key, already filled in: its first
 * try gets no answer, and what was entered is changed before the second. It is
 * still the same opening, so the key is kept: the server finds the first and
 * refuses, and the sheet stays open and says why in the server's own words.
 */
export async function expectChangedRetryRefused(
  user: ReturnType<typeof userEvent.setup>,
  saveButton: string | RegExp,
  unanswered: ReturnType<typeof unansweredPost>,
  change: () => Promise<void>,
): Promise<void> {
  const save = () => screen.getByRole("button", { name: saveButton });
  await user.click(save());
  await waitFor(() => expect(unanswered.post).toHaveBeenCalledTimes(1));
  unanswered.loseAnswer();
  await waitFor(() => expect(save()).toBeEnabled());
  await change();
  await user.click(save());
  await waitFor(() => expect(unanswered.post).toHaveBeenCalledTimes(2));
  const [first, second] = sentBodies(unanswered);
  expect(first?.requestKey).toMatch(UUID_RE);
  expect(second?.requestKey).toBe(first?.requestKey);
  expect(second).not.toEqual(first);

  unanswered.refuse(new ApiError(409, "REQUEST_KEY_REUSED", REUSED, "req-1"));
  expect(await screen.findByText(REUSED)).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toBeInTheDocument();
}

/** Closes the sheet inside a `ReopenableSheet` and opens it again. `fireEvent`: an open sheet covers the rest of the page to a real pointer. */
export async function reopenSheet(): Promise<void> {
  const toggle = screen.getByText("toggle");
  fireEvent.click(toggle);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(toggle);
  await screen.findByRole("dialog");
}

/** What had become of the first entry when the second was saved. */
export const HELD_ENDINGS = ["saved", "lost", "still waiting"] as const;

/**
 * GAP-274, for a money sheet already filled in with its first entry: that entry
 * is saved with no connection, and the sheet is opened again and filled in with
 * a different one before the connection returns. Each must reach the server
 * whole, in order and with its own key, whatever became of the first
 * (GAP-280: also when the second is saved while the first is still waiting).
 */
export async function expectHeldEntryKeptApart(
  user: ReturnType<typeof userEvent.setup>,
  saveButton: string | RegExp,
  unanswered: ReturnType<typeof unansweredPost>,
  {
    ending,
    fillSecond,
    afterAnswer,
    first,
    second,
  }: {
    ending: (typeof HELD_ENDINGS)[number];
    /** Closes the sheet, opens it again and enters the second entry. */
    fillSecond: () => Promise<void>;
    /** For a sheet that steps back when the first entry is answered: brings the second to its save button again. */
    afterAnswer?: () => Promise<void>;
    first: object;
    second: object;
  },
): Promise<void> {
  const save = () => screen.getByRole("button", { name: saveButton });
  try {
    onlineManager.setOnline(false);
    await user.click(save());
    await waitFor(() => expect(save()).toBeDisabled());
    await fillSecond();
    if (ending === "still waiting") {
      expect(save()).toBeEnabled();
      await user.click(save());
    }
    expect(unanswered.post).not.toHaveBeenCalled();

    onlineManager.setOnline(true);
    await waitFor(() => expect(unanswered.post).toHaveBeenCalledTimes(1));
    if (ending === "lost") unanswered.loseAnswer();
    else unanswered.answer({ id: "first" });

    if (ending !== "still waiting") {
      await afterAnswer?.();
      // The second entry is still there to save: the first closed nothing.
      await waitFor(() => expect(save()).toBeEnabled());
      await user.click(save());
    }
    await waitFor(() => expect(unanswered.post).toHaveBeenCalledTimes(2));

    const bodies = sentBodies(unanswered);
    expect(bodies).toEqual([withRequestKey(first), withRequestKey(second)]);
    expect(bodies[1]?.requestKey).not.toBe(bodies[0]?.requestKey);
  } finally {
    onlineManager.setOnline(true);
  }
}

/**
 * GAP-274, for a money sheet already filled in: Save is tapped, and the sheet
 * is closed and opened again before the answer comes. The entry must not still
 * be there to save a second time once the first is saved, and the empty sheet
 * must say what became of it (M-56).
 */
export async function expectNothingLeftToSave(
  user: ReturnType<typeof userEvent.setup>,
  saveButton: string | RegExp,
  unanswered: ReturnType<typeof unansweredPost>,
  { reopen, expectEmpty }: { reopen: () => Promise<void>; expectEmpty: () => void | Promise<void> },
): Promise<void> {
  await user.click(screen.getByRole("button", { name: saveButton }));
  await waitFor(() => expect(unanswered.post).toHaveBeenCalledTimes(1));
  await reopen();
  await expectEmpty();
  expect(screen.getByText("Your last entry is still being sent.")).toBeInTheDocument();

  unanswered.answer({ id: "first" });
  expect(await screen.findByText("Your last entry was saved.")).toBeInTheDocument();
  await expectEmpty();
  // Some sheets grey the button, some refuse the empty form, one shows no button yet.
  const save = screen.queryByRole("button", { name: saveButton });
  if (save !== null) await user.click(save);
  expect(unanswered.post).toHaveBeenCalledTimes(1);
}
