/**
 * GAP-266: knows when this tab is running an older version than the one
 * deployed. It only says so; nothing here reloads the page by itself.
 *
 * The generated service worker takes over open tabs as soon as it has
 * installed (`registerType: "autoUpdate"`), so a change of the worker in
 * control *is* the news that a newer version was deployed. `virtual:pwa-register`
 * is not used: in this mode it reloads the page on its own unless told
 * otherwise, and in "prompt" mode the old version comes back on an ordinary
 * reload for as long as any tab stays open (M-55).
 */

const CHECK_EVERY_MS = 60 * 60 * 1000;
/** A phone says it is online a moment before it is, so a check that fails is made again soon. */
const RETRY_AFTER_MS = 60 * 1000;
let retry: number | undefined;

/** The worker this page started under. `null` until a first visit has one. */
let startedUnder: ServiceWorker | null = null;
let updateReady = false;
const listeners = new Set<() => void>();

function compareWorker(): void {
  const current = navigator.serviceWorker.controller;
  if (current === null || updateReady) return;
  if (startedUnder === null) {
    // First visit: the worker that arrives came with this page.
    startedUnder = current;
    return;
  }
  if (current === startedUnder) return;
  updateReady = true;
  for (const listener of listeners) listener();
}

/** Asks the server for a newer version now. Offline, coming back online is what asks again. */
export function checkForUpdate(): void {
  if (!("serviceWorker" in navigator)) return;
  compareWorker();
  navigator.serviceWorker
    .getRegistration()
    .then((registration) => registration?.update())
    .catch(() => {
      window.clearTimeout(retry);
      if (navigator.onLine) retry = window.setTimeout(checkForUpdate, RETRY_AFTER_MS);
    });
}

/**
 * Called once, before the app draws. A browser checks for a new worker when a
 * page loads and hardly ever after, and this app can stay open for weeks: so
 * hourly, on coming back to the tab, and on coming back online as well.
 */
export function watchForUpdates(): void {
  if (!("serviceWorker" in navigator)) return;
  const { serviceWorker } = navigator;
  startedUnder = serviceWorker.controller;
  // A forced reload (Shift) has no controller although a worker exists. Without
  // this, the next version's worker would be mistaken for a first visit's.
  void serviceWorker.ready.then((registration) => {
    startedUnder ??= registration.active;
  });
  serviceWorker.addEventListener("controllerchange", compareWorker);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkForUpdate();
  });
  window.addEventListener("online", checkForUpdate);
  window.setInterval(checkForUpdate, CHECK_EVERY_MS);
}

export function subscribeToUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const isUpdateReady = (): boolean => updateReady;

export function reloadApp(): void {
  window.location.reload();
}
