import type { Page } from "@playwright/test";

/**
 * `setOffline` comes back before the page has heard of it. Under load a return
 * to the tab right after it was then still a return with a connection, and the
 * mocked server, which answers either way, was read: nothing was old, and the
 * test waited for words that were rightly not there (GAP-321).
 */
async function setConnection(page: Page, offline: boolean) {
  const heard = offline ? "offline" : "online";
  const waiting = await page.evaluateHandle(
    (type) => ({
      heard: new Promise<void>((resolve) => {
        window.addEventListener(type, () => resolve(), { once: true });
      }),
    }),
    heard,
  );
  await page.context().setOffline(offline);
  await waiting.evaluate(({ heard: event }) => event);
}

export const goOffline = (page: Page) => setConnection(page, true);
export const goOnline = (page: Page) => setConnection(page, false);
