import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ApiError } from "./api.js";

const HOUR = 60 * 60 * 1000;
const worker = (name: string) => ({ name }) as unknown as ServiceWorker;

/** Enough of the browser's own object to hand control from one worker to the next. */
class FakeContainer extends EventTarget {
  controller: ServiceWorker | null;
  update = vi.fn(() => Promise.resolve());
  ready: Promise<{ active: ServiceWorker | null }>;
  constructor(controller: ServiceWorker | null, active: ServiceWorker | null = controller) {
    super();
    this.controller = controller;
    this.ready = Promise.resolve({ active });
  }
  getRegistration = () => Promise.resolve({ update: this.update });
  handOver(next: ServiceWorker) {
    this.controller = next;
    this.dispatchEvent(new Event("controllerchange"));
  }
}

/** What each page listened to, so that one test's page does not answer in the next. */
const closePage: (() => void)[] = [];

/** A fresh copy of the module, as a newly opened page has. */
async function openPage(container: FakeContainer) {
  Object.defineProperty(navigator, "serviceWorker", { value: container, configurable: true });
  vi.resetModules();
  const appUpdate = await import("./appUpdate.js");
  const heard = [document, window].map((target) => ({
    target,
    calls: vi.spyOn(target, "addEventListener").mock.calls,
  }));
  appUpdate.watchForUpdates();
  for (const { target, calls } of heard) {
    for (const [type, listener] of [...calls]) {
      closePage.push(() => target.removeEventListener(type, listener));
    }
  }
  await Promise.resolve();
  return appUpdate;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  for (const close of closePage.splice(0)) close();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

test("a new worker taking over an open tab is a new version, and is told once", async () => {
  const container = new FakeContainer(worker("old"));
  const page = await openPage(container);
  const told = vi.fn();
  page.subscribeToUpdate(told);
  expect(page.isUpdateReady()).toBe(false);
  container.handOver(worker("new"));
  expect(page.isUpdateReady()).toBe(true);
  container.handOver(worker("newer"));
  expect(told).toHaveBeenCalledTimes(1);
});

test("a first visit's own worker is not a new version, and the one after it is", async () => {
  const first = worker("first");
  const container = new FakeContainer(null, first);
  const page = await openPage(container);
  container.handOver(first);
  expect(page.isUpdateReady()).toBe(false);
  container.handOver(worker("second"));
  expect(page.isUpdateReady()).toBe(true);
});

test("a page opened by a forced reload, under no worker, still hears of the next version", async () => {
  const container = new FakeContainer(null, worker("old"));
  const page = await openPage(container);
  container.handOver(worker("new"));
  expect(page.isUpdateReady()).toBe(true);
});

test("looks for a new version hourly, on coming back to the tab and on coming back online", async () => {
  const container = new FakeContainer(worker("old"));
  await openPage(container);
  const settle = () => vi.advanceTimersByTimeAsync(0);
  expect(container.update).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(HOUR);
  expect(container.update).toHaveBeenCalledTimes(1);
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  expect(container.update).toHaveBeenCalledTimes(2);
  window.dispatchEvent(new Event("online"));
  await settle();
  expect(container.update).toHaveBeenCalledTimes(3);
});

test("a check that fails is not an error, and is made again a minute later", async () => {
  const container = new FakeContainer(worker("old"));
  container.update.mockRejectedValueOnce(new TypeError("no network yet"));
  const page = await openPage(container);
  page.checkForUpdate();
  await vi.advanceTimersByTimeAsync(0);
  expect(container.update).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(60 * 1000);
  expect(container.update).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
  expect(container.update).toHaveBeenCalledTimes(2);
  expect(page.isUpdateReady()).toBe(false);
});

test("a browser with no service worker has nothing to check", async () => {
  vi.resetModules();
  const page = await import("./appUpdate.js");
  page.watchForUpdates();
  page.checkForUpdate();
  expect(page.isUpdateReady()).toBe(false);
});

test.each([
  [400, 1],
  [409, 0],
])("a write refused with %i looks for a new version %i times", async (status, times) => {
  const container = new FakeContainer(worker("old"));
  await openPage(container);
  const { createAppQueryClient } = await import("./queryClient.js");
  // The module was reset, so this is the ApiError that queryClient compares with.
  const { ApiError: CurrentApiError } = (await import("./api.js")) as { ApiError: typeof ApiError };
  const client = createAppQueryClient(() => Promise.resolve());
  await client
    .getMutationCache()
    .build(client, {
      mutationFn: () =>
        Promise.reject(new CurrentApiError(status, "VALIDATION_ERROR", "Refused", "r1")),
      retry: false,
    })
    .execute(undefined)
    .catch(() => undefined);
  await vi.advanceTimersByTimeAsync(0);
  expect(container.update).toHaveBeenCalledTimes(times);
  const { entryOnScreen } = await import("./entryOnScreen.js");
  document.body.innerHTML = "<input>";
  expect(entryOnScreen()).toBe(times === 1 ? "refused" : "page");
  document.body.innerHTML = "";
});
