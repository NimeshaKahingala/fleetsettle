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
 */
export function returnFocus(closed: HTMLElement): void {
  const stillOpen = [...document.querySelectorAll<HTMLElement>(`${DIALOG}[data-state="open"]`)].at(
    -1,
  );

  // The sheet itself holding focus is the focus trap catching a drop, not a
  // place anyone chose.
  const { activeElement } = document;
  if (activeElement !== null && activeElement !== document.body && activeElement !== stillOpen) {
    return;
  }

  let page: ReturnPoint | null = null;
  for (let point = openedFrom.get(closed) ?? null; point !== null; point = point.sheetOpenedFrom) {
    if ((stillOpen === undefined || stillOpen.contains(point.control)) && tryFocus(point.control)) {
      return;
    }
    page = point;
  }

  if (stillOpen !== undefined) {
    stillOpen.focus();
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
  element.focus();
  return document.activeElement === element;
}
