import { useSyncExternalStore } from "react";

/**
 * UI §4.1's `lg` (1024px at the default root size) as a media query. Written
 * in `rem` because Tailwind's own `lg:` is, so a component that swaps markup
 * here and one that only restyles with `lg:` change over at the same width.
 */
export const WIDE_QUERY = "(min-width: 64rem)";

function subscribe(onChange: () => void): () => void {
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function isWideNow(): boolean {
  return window.matchMedia(WIDE_QUERY).matches;
}

/**
 * True at `lg` and up. Only for the case CSS cannot express: *where* an
 * element sits in the document, which decides keyboard and reading order
 * (M-45). Anything that is only a matter of appearance uses `lg:` instead.
 */
export function useIsWide(): boolean {
  return useSyncExternalStore(subscribe, isWideNow);
}
