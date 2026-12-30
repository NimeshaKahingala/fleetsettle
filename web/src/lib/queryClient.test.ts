import { onlineManager, QueryObserver } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError, NoAnswerError } from "./api.js";
import { createAppQueryClient } from "./queryClient.js";

const MONTH = ["reports", "vehicle-month", "p1"];
const FRESH_MS = 5 * 60 * 1000;

function setUp() {
  const client = createAppQueryClient();
  client.mount();
  const write = (mutationFn: () => Promise<unknown>) =>
    client.getMutationCache().build(client, { mutationFn, retry: false }).execute(undefined);
  /** A report on screen, read by `queryFn`, until the returned function is called. */
  const show = (queryFn: () => Promise<unknown>) =>
    new QueryObserver(client, { queryKey: MONTH, queryFn, staleTime: FRESH_MS }).subscribe(
      () => undefined,
    );
  const settled = () => vi.waitFor(() => expect(client.isFetching()).toBe(0));
  return { client, write, show, settled };
}

/** A promise the test answers itself. */
function held<T>() {
  let answer: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    answer = resolve;
  });
  return { promise, answer };
}

afterEach(() => {
  onlineManager.setOnline(true);
  document.body.innerHTML = "";
});

test("a write that succeeds has the report on screen read again, once", async () => {
  const { write, show, settled } = setUp();
  const read = vi.fn(() => Promise.resolve("report"));
  show(read);
  await settled();
  expect(read).toHaveBeenCalledTimes(1);
  await write(() => Promise.resolve("saved"));
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  await settled();
  expect(read).toHaveBeenCalledTimes(2);
});

test("a report off screen is not read until it is opened, and other reads are left alone", async () => {
  const { client, write, show, settled } = setUp();
  const read = vi.fn(() => Promise.resolve("report"));
  show(read)();
  await settled();
  client.setQueryData(["vehicles"], []);
  await write(() => Promise.resolve("saved"));
  await vi.waitFor(() => expect(client.getQueryState(MONTH)?.isInvalidated).toBe(true));
  await settled();
  expect(client.getQueryState(["vehicles"])?.isInvalidated).toBe(false);
  expect(read).toHaveBeenCalledTimes(1);
  show(read);
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
});

test("a write counts when it finishes, not when it was sent, and not if it is refused", async () => {
  const { write, show, settled } = setUp();
  const saving = held<string>();
  const done = write(() => saving.promise);
  const read = vi.fn(() => Promise.resolve("report"));
  show(read);
  await settled();
  expect(read).toHaveBeenCalledTimes(1);
  saving.answer("saved");
  await done;
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  await settled();
  await expect(write(() => Promise.reject(new Error("refused")))).rejects.toThrow("refused");
  await settled();
  expect(read).toHaveBeenCalledTimes(2);
});

test("a write held back while offline counts when it is sent", async () => {
  const { client, write, show, settled } = setUp();
  const read = vi.fn(() => Promise.resolve("report"));
  show(read);
  await settled();
  onlineManager.setOnline(false);
  const save = vi.fn(() => Promise.resolve("saved"));
  const done = write(save);
  await vi.waitFor(() => expect(client.getMutationCache().getAll()[0]?.state.isPaused).toBe(true));
  expect(save).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(1);
  onlineManager.setOnline(true);
  await done;
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
});

test("a slow read begun before the write is not taken for a fresh one, on screen or off", async () => {
  for (const leaves of [false, true]) {
    const { client, write, show, settled } = setUp();
    const slow = held<string>();
    const read = vi.fn(() => Promise.resolve("new")).mockReturnValueOnce(slow.promise);
    const leave = show(read);
    if (leaves) leave();
    await write(() => Promise.resolve("saved"));
    slow.answer("old");
    await settled();
    if (leaves) show(read);
    await vi.waitFor(() => expect(client.getQueryData(MONTH)).toBe("new"));
    await settled();
    expect(read).toHaveBeenCalledTimes(2);
  }
});

test("GAP-274: 'already saved, with different details' has every list read again, but not the session; another refusal does not", async () => {
  const { client, write } = setUp();
  client.setQueryData(["payment"], []);
  client.setQueryData(["session"], {});
  const refuse = (code: "PERIOD_CLOSED" | "REQUEST_KEY_REUSED") =>
    write(() => Promise.reject(new ApiError(409, code, "refused", "req-1"))).catch(() => undefined);

  await refuse("PERIOD_CLOSED");
  expect(client.getQueryState(["payment"])?.isInvalidated).toBe(false);
  await refuse("REQUEST_KEY_REUSED");
  expect(client.getQueryState(["payment"])?.isInvalidated).toBe(true);
  expect(client.getQueryState(["session"])?.isInvalidated).toBe(false);
});

const unanswered = () => Promise.reject(new NoAnswerError(new TypeError("Failed to fetch")));

test("GAP-271: a write with no answer has what is on screen read again, reports included, but not the session", async () => {
  const { client, write, show, settled } = setUp();
  client.setQueryData(["driver", "d1"], {});
  client.setQueryData(["session"], {});
  const read = vi.fn(() => Promise.resolve("report"));
  show(read);
  await settled();
  await write(unanswered).catch(() => undefined);
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  expect(client.getQueryState(["driver", "d1"])?.isInvalidated).toBe(true);
  expect(client.getQueryState(["session"])?.isInvalidated).toBe(false);
});

test("GAP-271: a write the server refused, or that was never sent, has nothing read again", async () => {
  const { client, write } = setUp();
  client.setQueryData(["driver", "d1"], {});
  for (const err of [new ApiError(500, "INTERNAL_ERROR", "no", "r"), new Error("signed out")]) {
    await write(() => Promise.reject(err)).catch(() => undefined);
  }
  expect(client.getQueryState(["driver", "d1"])?.isInvalidated).toBe(false);
});

test("GAP-271: with a sheet open it waits until the sheet closes, then reads once", async () => {
  const { client, write, show, settled } = setUp();
  document.body.innerHTML = '<div role="dialog"></div>';
  const read = vi.fn(() => Promise.resolve("report"));
  show(read);
  await settled();
  await write(unanswered).catch(() => undefined);
  await write(unanswered).catch(() => undefined);
  document.body.append(document.createElement("p"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(client.getQueryState(MONTH)?.isInvalidated).toBe(true);
  expect(read).toHaveBeenCalledTimes(1);
  document.body.innerHTML = "";
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  await settled();
  expect(read).toHaveBeenCalledTimes(2);
});
