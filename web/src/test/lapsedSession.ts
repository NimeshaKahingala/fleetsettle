import type { QueryClient } from "@tanstack/react-query";
import { waitFor } from "@testing-library/react";
import { expect, type Mock } from "vitest";
import { ApiError } from "../lib/api.js";
import { lostEntriesOf, noteLostEntries } from "../lib/heldEntries.js";

const refused = () => new ApiError(401, "INVALID_TOKEN", "Invalid token", "r1");

/** What would be told at the next sign-in if the page went now. Nothing is left noted. */
function toldNext(queryClient: QueryClient) {
  noteLostEntries(queryClient, false);
  const told = lostEntriesOf("u1").map(({ notSaved, inDoubt }) => ({ notSaved, inDoubt }));
  localStorage.clear();
  return told;
}

/**
 * GAP-347 (M-61), for a form already filled in: the first Save is refused
 * because the sign-in had lapsed, and the second, from the same opening, is
 * saved. Telling the person to enter it again would record it twice.
 */
export async function expectSavedRetrySettles(
  queryClient: QueryClient,
  send: Mock<(path: string, body: unknown) => Promise<never>>,
  save: () => Promise<void>,
): Promise<void> {
  // What the page read on coming back to the tab. The save does not read it again.
  queryClient
    .getQueryCache()
    .build(queryClient, { queryKey: ["on screen"] })
    .setState({ status: "error", error: refused() });
  send.mockImplementationOnce(() => Promise.reject(refused()));
  await save();
  await waitFor(() =>
    expect(toldNext(queryClient)).toEqual([{ notSaved: [expect.any(String)], inDoubt: [] }]),
  );
  await save();
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(toldNext(queryClient)).toEqual([]));
}
