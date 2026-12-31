import { act, fireEvent } from "@testing-library/react";
import { vi } from "vitest";

/**
 * A closed sheet stays on the page while it slides away. jsdom has no
 * animations, so it goes at once; this makes it stay, as in a browser.
 * Called before the sheet is drawn; it starts when what it returns is called,
 * so that an amount pad used on the way there still goes at once. Undone by
 * `vi.restoreAllMocks()`.
 */
export function keepClosingSheets(): () => void {
  let keeping = false;
  const real = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
    const style = real(element, pseudo);
    return new Proxy(style, {
      get: (target, name) => {
        if (name === "animationName") {
          return keeping && element.getAttribute("data-state") === "closed" ? "slide-out" : "none";
        }
        const value: unknown = Reflect.get(target, name, target);
        return typeof value === "function" ? (value.bind(target) as unknown) : value;
      },
    });
  });
  return () => {
    keeping = true;
  };
}

/** Long enough for an answer, or for a form to check itself and send. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));

/** The second of two taps, landing after the answer. `fireEvent`: the button is the one that was there, wherever it is now. */
export async function tapAgain(button: HTMLElement): Promise<void> {
  await settle();
  fireEvent.click(button);
  await settle();
}
