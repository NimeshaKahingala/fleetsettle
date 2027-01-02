/**
 * In a `Sheet` with a `foot`: scrolls what is above it, and nothing else, until
 * the end of `of` is in sight, and its start too if both fit. `scrollIntoView`
 * could scroll the foot as well.
 */
export function scrollAboveFoot(of: Element) {
  const part = of.closest("[data-above-foot]");
  if (part === null) return;
  const [box, view] = [of.getBoundingClientRect(), part.getBoundingClientRect()];
  part.scrollTop += Math.max(box.bottom - view.bottom, Math.min(box.top - view.top, 0));
}
