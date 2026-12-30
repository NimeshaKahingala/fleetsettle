import { onlineManager } from "@tanstack/react-query";
import { screen, waitFor } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { expect, vi } from "vitest";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An `api.post` that never answers until `loseAnswer` says the connection dropped. */
export function unansweredPost() {
  let reject: (err: Error) => void = () => undefined;
  const post = vi.fn(
    () =>
      new Promise<never>((_resolve, rej) => {
        reject = rej;
      }),
  );
  return {
    post,
    loseAnswer: () => {
      reject(new Error("network"));
    },
  };
}

/** The request key each call to `post` carried, in order. */
export function sentKeys(post: { mock: { calls: unknown[][] } }): string[] {
  return post.mock.calls.map((call) => (call[1] as { requestKey: string }).requestKey);
}

/**
 * GAP-274, for a money sheet already filled in: its save button is tapped with
 * no connection, sent when the connection returns, and tapped again after no
 * answer came. Every send must carry the key taken at the first tap (taken any
 * later, it could be the next entry's), and the button must wait meanwhile.
 */
export async function expectOneKeyPerEntry(
  user: ReturnType<typeof userEvent.setup>,
  saveButton: string,
  { post, loseAnswer }: ReturnType<typeof unansweredPost>,
): Promise<void> {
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
    expect(sentKeys(post)).toEqual([key, key]);
  } finally {
    onlineManager.setOnline(true);
    minted.mockRestore();
  }
}
