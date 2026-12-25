import { vi } from "vitest";

/**
 * Makes exactly the named media queries match, through a complete
 * `MediaQueryList`. Answering per query matters: a blanket `matches: true`
 * would report a phone's coarse pointer *and* a desktop's width at once.
 * `vi.spyOn`, so `vi.restoreAllMocks()` puts `setup.ts`'s default back.
 */
export function mockMatchMedia(...matching: string[]): void {
  vi.spyOn(window, "matchMedia").mockImplementation((query) => {
    const target = new EventTarget();
    return Object.assign(target, {
      matches: matching.includes(query),
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
    }) as MediaQueryList;
  });
}
