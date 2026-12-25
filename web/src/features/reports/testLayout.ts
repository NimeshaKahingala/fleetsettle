import { vi } from "vitest";

/** jsdom lays nothing out, so every report is in its phone form there. Gives every element this width instead; `vi.restoreAllMocks()` undoes it. */
export function layOutAt(width: number): void {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    DOMRect.fromRect({ width, height: 600 }),
  );
}
