import { act } from "@testing-library/react";
import { vi } from "vitest";

export interface MatchMediaControl {
  /** Changes which queries match and tells listeners, as a resized window would. */
  change: (...matching: string[]) => void;
  /** `change` listeners still attached to a query, across every list handed out for it. */
  listenerCount: (query: string) => number;
}

/**
 * Makes exactly the named media queries match, through a complete
 * `MediaQueryList`. Answering per query matters: a blanket `matches: true`
 * would report a phone's coarse pointer *and* a desktop's width at once.
 * `vi.spyOn`, so `vi.restoreAllMocks()` puts `setup.ts`'s default back.
 */
export function mockMatchMedia(...initial: string[]): MatchMediaControl {
  let current = initial;
  const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

  vi.spyOn(window, "matchMedia").mockImplementation((query) => {
    const attached = listeners.get(query) ?? new Set();
    listeners.set(query, attached);
    return {
      // Live, as the real one is: a list held across a change reports the new answer.
      get matches() {
        return current.includes(query);
      },
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        attached.add(listener);
      },
      removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        attached.delete(listener);
      },
      dispatchEvent: () => false,
    };
  });

  return {
    change: (...matching) => {
      const previous = current;
      current = matching;
      act(() => {
        for (const [query, attached] of listeners) {
          if (previous.includes(query) === matching.includes(query)) continue;
          const event = new Event("change");
          for (const listener of [...attached]) {
            if (typeof listener === "function") listener(event);
            else listener.handleEvent(event);
          }
        }
      });
    },
    listenerCount: (query) => listeners.get(query)?.size ?? 0,
  };
}
