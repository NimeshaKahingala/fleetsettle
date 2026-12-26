/**
 * Where keyboard focus goes when a sheet closes (GAP-252).
 *
 * The control that opened it is often gone by then: a menu item leaves with
 * its menu, a button in one sheet leaves when that sheet makes way for the
 * next. So a sheet remembers more than its opener. A `ReturnPoint` is the
 * opener, the elements around it, and, when it was itself inside a sheet, that
 * sheet's own `ReturnPoint`: a trail back to the page.
 */
interface ReturnPoint {
  control: HTMLElement;
  /** Nearest first. Kept because a removed element no longer knows where it was. */
  ancestors: HTMLElement[];
  /** Set when `control` was inside a sheet: how that sheet was opened. */
  sheetOpenedFrom: ReturnPoint | null;
}

const DIALOG = '[role="dialog"]';

/** How each sheet now on screen was opened, by its dialog element. */
const openedFrom = new WeakMap<Element, ReturnPoint>();
/** The address each was opened at. Path only: a month in the query is not another screen. */
const openedAt = new WeakMap<Element, string>();

function captureReturnPoint(control: HTMLElement): ReturnPoint {
  const ancestors: HTMLElement[] = [];
  for (
    let element = control.parentElement;
    element !== null && element !== document.body;
    element = element.parentElement
  ) {
    ancestors.push(element);
  }
  const sheet = control.closest(DIALOG);
  return {
    control,
    ancestors,
    sheetOpenedFrom: sheet === null ? null : (openedFrom.get(sheet) ?? null),
  };
}

/**
 * Kept up to date rather than read when a sheet opens: by then the opener may
 * have left the page with its menu, and `document.activeElement` is `<body>`.
 */
let lastFocused: ReturnPoint | null = null;
document.addEventListener("focusin", ({ target }) => {
  if (target instanceof HTMLElement) lastFocused = captureReturnPoint(target);
});

/** Called as a sheet opens, before focus moves into it. */
export function rememberOpener(sheet: HTMLElement): void {
  openedAt.set(sheet, window.location.pathname);
  if (lastFocused !== null) openedFrom.set(sheet, lastFocused);
}

/**
 * Called once a closed sheet has left the page. In order:
 *
 * 1. Focus already on a control (another sheet has opened) stays there.
 * 2. The control that opened the sheet; if that is gone or cannot take focus,
 *    the one that opened the sheet *it* was in, and so on back to the page.
 * 3. If a sheet is still open, that sheet. Nothing behind it is a candidate.
 * 4. The heading of the nearest surviving part of the page around the opener:
 *    its own pane's when two are side by side, otherwise the screen's.
 *
 * Choosing something in the sheet may have opened another screen while the
 * button that opened the sheet stayed (`＋` in the navigation). Going back to it
 * would put a keyboard user outside the screen they asked for, so once the path
 * has changed 2 is skipped.
 */
export function returnFocus(closed: HTMLElement): void {
  const stillOpen = [...document.querySelectorAll<HTMLElement>(`${DIALOG}[data-state="open"]`)].at(
    -1,
  );

  // The sheet beneath holding focus as a whole is not a place anyone chose: a
  // tap on a blank part of it while the one above slides shut does that.
  const { activeElement } = document;
  if (activeElement !== null && activeElement !== document.body && activeElement !== stillOpen) {
    return;
  }

  const movedOn = stillOpen === undefined && openedAt.get(closed) !== window.location.pathname;
  let page: ReturnPoint | null = null;
  for (let point = openedFrom.get(closed) ?? null; point !== null; point = point.sheetOpenedFrom) {
    page = point;
    if (movedOn || stillOpen?.contains(point.control) === false) continue;
    if (tryFocus(point.control)) return;
  }

  if (stillOpen !== undefined) {
    tryFocus(stillOpen);
    return;
  }

  // The window narrowed while the sheet was open, and hid the list it was
  // opened from. `ListDetail` moves focus to the pane now showing.
  if (page?.control.closest("[data-inactive-pane]")) return;

  for (const area of [...(page?.ancestors ?? []), document.body]) {
    if (!area.isConnected) continue;
    for (const heading of area.querySelectorAll<HTMLElement>("h1")) {
      heading.tabIndex = -1;
      if (tryFocus(heading)) return;
    }
  }
}

/** By outcome: a hidden or disabled element ignores `focus()` without saying so. */
function tryFocus(element: HTMLElement): boolean {
  // Still in the page, but on its way out with a sheet that is animating shut.
  if (element.closest(`${DIALOG}[data-state="closed"]`) !== null) return false;
  // The page stays where it was left, or a row cut off at the edge would jump
  // into view under a mouse or a thumb.
  element.focus({ preventScroll: true });
  if (document.activeElement !== element) return false;
  // Someone on the keyboard still has to be able to see where they are.
  if (element.matches(":focus-visible") && isOutOfView(element)) {
    element.scrollIntoView({ block: "nearest" });
  }
  return true;
}

/** Wholly outside the window, or outside a region it scrolls in. */
function isOutOfView(element: HTMLElement): boolean {
  const { top, bottom } = element.getBoundingClientRect();
  if (bottom <= 0 || top >= window.innerHeight) return true;
  for (let area = element.parentElement; area !== null; area = area.parentElement) {
    if (getComputedStyle(area).overflowY === "visible") continue;
    const edges = area.getBoundingClientRect();
    if (bottom <= edges.top || top >= edges.bottom) return true;
  }
  return false;
}
