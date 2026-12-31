import { onlineManager, QueryObserver } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError, NoAnswerError } from "./api.js";
import { createAppQueryClient } from "./queryClient.js";

const MONTH = ["reports", "vehicle-month", "p1"];
const FRESH_MS = 5 * 60 * 1000;

function setUp(ask: () => Promise<unknown> = () => Promise.resolve()) {
  const client = createAppQueryClient(ask);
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
  vi.useRealTimers();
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

const openSheet = () => {
  document.body.innerHTML = '<div role="dialog"></div>';
};
const down = () => new NoAnswerError(new TypeError("Failed to fetch"));
const unanswered = () => Promise.reject(down());

/** A report on screen and a write that was never answered, with the clock in the test's hands. */
async function lostWrite(ask: () => Promise<unknown>) {
  vi.useFakeTimers();
  const { client, write, show } = setUp(ask);
  client.setQueryData(["driver", "d1"], {});
  client.setQueryData(["session"], {});
  const read = vi.fn(() => Promise.resolve("report"));
  show(read);
  await vi.advanceTimersByTimeAsync(0);
  expect(read).toHaveBeenCalledTimes(1);
  const lose = () => write(unanswered).catch(() => undefined);
  await lose();
  return { client, read, lose, stale: (key: string[]) => client.getQueryState(key)?.isInvalidated };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

test("GAP-271: after a write with no answer, what is on screen is read again once the server answers, but not the session", async () => {
  const { read, stale } = await lostWrite(() => Promise.resolve());
  expect(stale(["driver", "d1"])).toBe(true);
  expect(stale(["session"])).toBe(false);
  await pass(2_000);
  expect(read).toHaveBeenCalledTimes(2);
  await pass(120_000);
  expect(read).toHaveBeenCalledTimes(2);
});

test("GAP-271: while the connection is down nothing on screen is read, and the asking slows", async () => {
  let up = false;
  const ask = vi.fn(() => (up ? Promise.resolve() : Promise.reject(new TypeError("down"))));
  const { read, lose } = await lostWrite(ask);
  await lose();
  await pass(60_000);
  expect(read).toHaveBeenCalledTimes(1);
  // After 1, 2, 4, 8, 16 and then every 30 seconds, however many writes were lost.
  expect(ask).toHaveBeenCalledTimes(5);
  await pass(600_000);
  expect(ask).toHaveBeenCalledTimes(25);
  up = true;
  window.dispatchEvent(new Event("online"));
  await pass(0);
  expect(read).toHaveBeenCalledTimes(2);
  await pass(120_000);
  expect(ask).toHaveBeenCalledTimes(26);
});

test("GAP-271: a refusal is an answer; a gateway's error and one that never comes are not", async () => {
  const ask = vi
    .fn<() => Promise<unknown>>()
    .mockRejectedValueOnce(new ApiError(502, "INTERNAL_ERROR", "Bad Gateway", ""))
    .mockReturnValueOnce(new Promise(() => undefined))
    .mockRejectedValueOnce(new ApiError(403, "FORBIDDEN_CAPABILITY", "no", "r"));
  const { read } = await lostWrite(ask);
  await pass(1_000 + 2_000 + 10_000);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledTimes(1);
  await pass(4_000);
  expect(read).toHaveBeenCalledTimes(2);
});

test("GAP-271: a write the server refused, or that was never sent, has nothing read again", async () => {
  const ask = vi.fn(() => Promise.resolve());
  const { client, write } = setUp(ask);
  client.setQueryData(["driver", "d1"], {});
  vi.useFakeTimers();
  for (const err of [new ApiError(500, "INTERNAL_ERROR", "no", "r"), new Error("signed out")]) {
    await write(() => Promise.reject(err)).catch(() => undefined);
  }
  await pass(60_000);
  expect(ask).not.toHaveBeenCalled();
  expect(client.getQueryState(["driver", "d1"])?.isInvalidated).toBe(false);
});

test("GAP-271: with a sheet open nothing is asked or read until it closes, then once", async () => {
  document.body.innerHTML = '<div role="dialog"></div>';
  const ask = vi.fn(() => Promise.resolve());
  const { read, lose, stale } = await lostWrite(ask);
  await lose();
  document.body.append(document.createElement("p"));
  await pass(60_000);
  expect(stale(MONTH)).toBe(true);
  expect(ask).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(1);
  document.body.innerHTML = "";
  await pass(60_000);
  expect(read).toHaveBeenCalledTimes(2);
  expect(ask).toHaveBeenCalledTimes(1);
});

test("GAP-271: the connection going again during the re-read leaves the screen as it was, and it is read later", async () => {
  vi.useFakeTimers();
  const { client, write, show } = setUp();
  let up = true;
  const read = vi.fn(() =>
    up ? Promise.resolve("report") : Promise.reject(new TypeError("down")),
  );
  show(read);
  await pass(0);
  const seen = new Set<unknown>();
  client.getQueryCache().subscribe(() => {
    setTimeout(() => seen.add(client.getQueryData(MONTH)), 0);
  });
  up = false;
  await write(unanswered).catch(() => undefined);
  await pass(20_000);
  expect(read.mock.calls.length).toBeGreaterThan(1);
  expect(seen).toEqual(new Set(["report"]));
  // Kept, and known to be old, which is what the screen says (GAP-321).
  expect(client.getQueryState(MONTH)?.status).toBe("error");
  up = true;
  await pass(120_000);
  const reads = read.mock.calls.length;
  await pass(300_000);
  expect(read).toHaveBeenCalledTimes(reads);
  expect(client.getQueryState(MONTH)?.isInvalidated).toBe(false);
});

/** A report that was read once, and after a lost write is refused by `refusal`. */
async function lostThenRefused(refusal: ApiError, ask: () => Promise<unknown>) {
  vi.useFakeTimers();
  const { client, write, show } = setUp(ask);
  const read = vi.fn(() => Promise.reject<string>(refusal)).mockResolvedValueOnce("report");
  show(read);
  await pass(0);
  await write(unanswered).catch(() => undefined);
  await pass(20_000);
  const now = () => client.getQueryState(MONTH);
  return { read, status: () => now()?.status, kept: () => now()?.data };
}

test("GAP-271: a read the API answers with its own 500 shows its error, and the asking ends", async () => {
  const ask = vi.fn(() => Promise.resolve());
  const own = new ApiError(500, "INTERNAL_ERROR", "Internal error", "req-1");
  const { read, status } = await lostThenRefused(own, ask);
  expect(status()).toBe("error");
  const reads = read.mock.calls.length;
  await pass(300_000);
  expect(status()).toBe("error");
  expect(read).toHaveBeenCalledTimes(reads);
  expect(ask).toHaveBeenCalledTimes(1);
});

test("GAP-271: the API's own 500 to the question itself is an answer", async () => {
  const ask = vi.fn(() => Promise.reject(new ApiError(500, "INTERNAL_ERROR", "no", "req-1")));
  const { read } = await lostWrite(ask);
  await pass(120_000);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledTimes(2);
});

test("GAP-271: a read a gateway fails keeps what is on screen", async () => {
  const gateway = new ApiError(502, "INTERNAL_ERROR", "Bad Gateway", "");
  const { status, kept } = await lostThenRefused(gateway, () => Promise.resolve());
  expect(kept()).toBe("report");
  expect(status()).toBe("error");
});

const signedOut = new ApiError(401, "INVALID_TOKEN", "no", "r");

test("GAP-271: signed out, nothing on screen is read until the sign-in works again", async () => {
  let signedIn = false;
  const { read } = await lostWrite(() =>
    signedIn ? Promise.resolve() : Promise.reject(signedOut),
  );
  await pass(120_000);
  expect(read).toHaveBeenCalledTimes(1);
  signedIn = true;
  await pass(30_000);
  expect(read).toHaveBeenCalledTimes(2);
});

test("GAP-271: a sign-in that runs out during the re-read keeps what is on screen", async () => {
  const { status, kept } = await lostThenRefused(signedOut, () => Promise.resolve());
  expect(kept()).toBe("report");
  expect(status()).toBe("error");
});

test("GAP-321: once the question goes unanswered, what is on screen is marked as not refreshed, but nothing behind a sheet, off screen or the session", async () => {
  for (const sheet of [false, true]) {
    const lost = new TypeError("Failed to fetch");
    let fail: () => void = () => undefined;
    const ask = () =>
      new Promise((_resolve, reject) => {
        fail = () => reject(lost);
      });
    const { client } = await lostWrite(ask);
    const session = new QueryObserver(client, { queryKey: ["session"], staleTime: Infinity });
    session.subscribe(() => undefined);
    await pass(1_500);
    expect(client.getQueryState(MONTH)?.status).toBe("success");
    if (sheet) openSheet();
    fail();
    await pass(0);
    expect(client.getQueryState(MONTH)).toMatchObject(
      sheet ? { status: "success" } : { status: "error", error: lost, data: "report" },
    );
    expect(client.getQueryState(["driver", "d1"])?.status).toBe("success");
    expect(client.getQueryState(["session"])?.status).toBe("success");
    vi.useRealTimers();
  }
});

test.each(["the tab", "the connection"])(
  "GAP-343: %s coming back does not by itself read the screen while a save is in doubt, and does once it is not",
  async (what) => {
    const comeBack = () => {
      if (what === "the tab") {
        window.dispatchEvent(new Event("visibilitychange"));
        return;
      }
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    };
    let up = false;
    vi.useFakeTimers();
    const { client, write } = setUp(() => (up ? Promise.resolve() : unanswered()));
    const read = vi.fn(() => Promise.resolve("driver"));
    new QueryObserver(client, { queryKey: ["driver"], queryFn: read }).subscribe(() => undefined);
    await pass(0);
    comeBack();
    await pass(0);
    expect(read).toHaveBeenCalledTimes(2);
    await write(unanswered).catch(() => undefined);
    comeBack();
    await pass(10_000);
    expect(read).toHaveBeenCalledTimes(2);
    up = true;
    await pass(30_000);
    expect(read).toHaveBeenCalledTimes(3);
    comeBack();
    await pass(0);
    expect(read).toHaveBeenCalledTimes(4);
  },
);

test("GAP-271: a sheet opened while the app waits to ask holds back the question until it closes", async () => {
  const ask = vi.fn(() => Promise.resolve());
  const { read } = await lostWrite(ask);
  await pass(500);
  openSheet();
  await pass(60_000);
  expect(ask).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(1);
  document.body.innerHTML = "";
  await pass(60_000);
  expect(read).toHaveBeenCalledTimes(2);
});

test("GAP-271: a sheet opened while the question is unanswered has nothing read behind it", async () => {
  const answer = held<undefined>();
  const ask = vi
    .fn(() => Promise.resolve<undefined>(undefined))
    .mockReturnValueOnce(answer.promise);
  const { read } = await lostWrite(ask);
  await pass(1_500);
  expect(ask).toHaveBeenCalledTimes(1);
  openSheet();
  answer.answer(undefined);
  await pass(60_000);
  expect(read).toHaveBeenCalledTimes(1);
  document.body.innerHTML = "";
  await pass(60_000);
  expect(read).toHaveBeenCalledTimes(2);
});

test("GAP-343: one read that never comes does not hold back the rest for ever: coming back reads the screen again", async () => {
  vi.useFakeTimers();
  const { client, write } = setUp();
  const read = vi.fn(() => Promise.resolve("driver"));
  const hangs = vi.fn(() => Promise.resolve("list"));
  new QueryObserver(client, { queryKey: ["driver"], queryFn: read }).subscribe(() => undefined);
  new QueryObserver(client, { queryKey: ["list"], queryFn: hangs }).subscribe(() => undefined);
  await pass(0);
  hangs.mockReturnValue(new Promise(() => undefined));
  await write(unanswered).catch(() => undefined);
  await pass(2_000);
  expect(read).toHaveBeenCalledTimes(2);
  window.dispatchEvent(new Event("visibilitychange"));
  await pass(5_000);
  expect(read).toHaveBeenCalledTimes(2);
  // It has had its ten seconds.
  await pass(5_000);
  window.dispatchEvent(new Event("visibilitychange"));
  await pass(0);
  expect(read).toHaveBeenCalledTimes(3);
  // And the asking is over: nothing is read again by itself.
  await pass(120_000);
  expect(read).toHaveBeenCalledTimes(3);
});

test("GAP-343: a read still being tried after those ten seconds, and failing, keeps the asking up", async () => {
  vi.useFakeTimers();
  const { client, write } = setUp();
  const slowly = () =>
    new Promise((_resolve, reject) => {
      setTimeout(() => reject(new TypeError("Failed to fetch")), 3_000);
    });
  const read = vi.fn<() => Promise<unknown>>(() => Promise.resolve("driver"));
  new QueryObserver(client, { queryKey: ["driver"], queryFn: read }).subscribe(() => undefined);
  await pass(0);
  read.mockImplementation(slowly);
  await write(unanswered).catch(() => undefined);
  await pass(60_000);
  read.mockResolvedValue("driver");
  read.mockClear();
  await pass(60_000);
  expect(read).toHaveBeenCalled();
});
