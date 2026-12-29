import { useCallback, useState } from "react";

/** Content width at which a report shows chart and table together, and the catalogue becomes a grid (M-48). */
export const REPORT_WIDE_PX = 768;
/** A table's own width at which it gains sortable columns (M-48). */
export const TABLE_WIDE_PX = 480;

/**
 * Wider than any classic scrollbar. The wide form can be the taller one, so
 * at exactly the threshold it may bring in the scrollbar that takes the
 * container back under it — and the narrow form then removes it again.
 * Leaving the wide form this much later than entering it breaks that loop.
 */
const SCROLLBAR_ALLOWANCE_PX = 20;

/**
 * §4.1: these pieces answer to their **container's** width, not the
 * window's. Measured in script rather than with `@container` because the two
 * forms differ in what exists, not in how it is drawn: hiding one with CSS
 * would keep both in the page, with two copies of every date field and
 * figure. Measured while the ref attaches, so the first paint is already the
 * right form.
 */
export function useContainerAtLeast(
  minWidth: number,
): [ref: (node: HTMLElement | null) => (() => void) | undefined, wide: boolean] {
  const [wide, setWide] = useState(false);
  const ref = useCallback(
    (node: HTMLElement | null) => {
      if (node === null) return undefined;
      const measure = () => {
        const { width } = node.getBoundingClientRect();
        // Not laid out at all, as while the page prints: that is not narrow.
        if (width === 0) return;
        setWide((was) => width >= (was ? minWidth - SCROLLBAR_ALLOWANCE_PX : minWidth));
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(node);
      return () => observer.disconnect();
    },
    [minWidth],
  );
  return [ref, wide];
}
