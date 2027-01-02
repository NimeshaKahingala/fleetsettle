/**
 * Where keyboard focus goes when the thing holding it leaves: a sheet, dialog
 * or photo closes (GAP-252), a refresh takes away the control focus had just
 * gone back to, or one screen replaces another (GAP-265). Never `<body>`,
 * which sends the next Tab to the top of the page.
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
  /** The sheet `control` was in, if any. */
  sheet: HTMLElement | null;
  /** How that sheet was opened. */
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
  const sheet = control.closest<HTMLElement>(DIALOG);
  return {
    control,
    ancestors,
    sheet,
    sheetOpenedFrom: sheet === null ? null : (openedFrom.get(sheet) ?? null),
  };
}

/**
 * Kept up to date rather than read when a sheet opens: by then the opener may
 * have left the page with its menu, and `document.activeElement` is `<body>`.
 */
let lastFocused: ReturnPoint | null = null;
document.addEventListener("focusin", ({ target }) => {
  if (!(target instanceof HTMLElement)) return;
  lastFocused = captureReturnPoint(target);
  // Focus is somewhere else now, by the person's choice or a sheet opening.
  if (owed !== null && owed.point?.control !== target) release();
});

/**
 * Focus this module still has to look after. `point` is where it put focus: if
 * that is removed or disabled before the person goes anywhere else, as the
 * refresh after a save does, focus moves on to the nearest heading. `null`
 * while a new screen has no heading to give focus to yet.
 *
 * It ends when the person moves on, not when the reads after the save land:
 * that covers every read, however slow, and nothing here has to know of them.
 */
let owed: { point: ReturnPoint | null } | null = null;
/** Whether the person has scrolled since focus was last put somewhere for them. */
let hasScrolled = false;
const pageChanges = new MutationObserver(() => {
  settle();
});

function owe(point: ReturnPoint | null): void {
  owed = { point };
  pageChanges.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["disabled"],
  });
}

function release(): void {
  owed = null;
  pageChanges.disconnect();
}

/** For the end of a test: a page being torn down is not a refresh. */
export { release as stopFollowingFocus };

/** A press on a blank part of the page drops focus on purpose. */
document.addEventListener(
  "pointerdown",
  () => {
    if (owed !== null && owed.point !== null) release();
  },
  true,
);

/**
 * What the person did, not `scroll` events: content arriving moves the page
 * too. A drag starts with `pointerdown`, which has ended the watch by then.
 */
const SCROLL_KEYS = new Set([" ", "ArrowDown", "ArrowUp", "End", "Home", "PageDown", "PageUp"]);
document.addEventListener("wheel", () => (hasScrolled = true), { capture: true, passive: true });
document.addEventListener(
  "keydown",
  ({ key }) => {
    if (SCROLL_KEYS.has(key)) hasScrolled = true;
  },
  true,
);

/** Nobody has a place to lose until they have done something: opening the app, and any redirect on the way in, is left alone. */
let hasActed = false;
for (const type of ["pointerdown", "keydown", "click", "popstate"]) {
  window.addEventListener(
    type,
    () => {
      hasActed = true;
    },
    true,
  );
}

function settle(): void {
  if (owed === null) return;
  const { point } = owed;

  if (point === null) {
    // Nothing behind a sheet can take focus, whether the last screen's is on
    // its way out or the new screen has opened one of its own.
    if (document.querySelector(DIALOG) === null) focusHeadingIn(document.body);
    return;
  }

  const { control, sheet } = point;
  if (control.isConnected && !control.matches(":disabled")) return;
  release();
  // Read now: finding the next place starts the count again.
  const scroll = !hasScrolled;
  if (sheet !== null) {
    // A sheet that is itself closing hands focus back through `returnFocus`.
    if (sheet.isConnected) tryFocus(sheet, { scroll });
  } else {
    focusNearestHeading(point, { scroll });
  }
  hasScrolled = !scroll;
}

/**
 * Called when one screen has replaced another. Focus goes to its heading, so a
 * screen reader says the screen's name and the next Tab is the screen's own.
 * Also when a toast is put away: it belongs to no control on the screen, so
 * there is none to go back to.
 */
export function focusNewScreen(): void {
  if (!hasActed) return;
  owe(null);
  settle();
}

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
 *    the section it was in, then its own pane when two are side by side, then
 *    the screen.
 *
 * Choosing something in the sheet may have opened another screen while the
 * button that opened the sheet stayed (`＋` in the navigation). Going back to it
 * would put a keyboard user outside the screen they asked for, so once the path
 * has changed 2 is skipped.
 *
 * 2 is also skipped for a control that saves, so that a second Enter, or one
 * held down, cannot send something nobody has looked at. A submit button is
 * always one. `Dialog` passes `onlyToDialogOpener`, because most dialogs are
 * opened by the server refusing a save: the "opener" is the button that saved,
 * whatever it looks like. It gets focus back only if it says that all it does
 * is open a dialog, with `aria-haspopup="dialog"`. Forgetting that costs a few
 * presses of Tab; the other way round would cost a booking.
 */
export function returnFocus(closed: HTMLElement, { onlyToDialogOpener = false } = {}): void {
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
  const openedBy = openedFrom.get(closed) ?? null;
  let onPage: ReturnPoint | null = null;
  for (let point = openedBy; point !== null; point = point.sheetOpenedFrom) {
    onPage = point;
    if (movedOn || stillOpen?.contains(point.control) === false) continue;
    if (isSubmit(point.control)) continue;
    if (onlyToDialogOpener && point === openedBy && !opensDialog(point.control)) continue;
    if (tryFocus(point.control)) return;
  }

  if (stillOpen !== undefined) {
    tryFocus(stillOpen);
    return;
  }

  // The window narrowed while the sheet was open, and hid the list it was
  // opened from. `ListDetail` moves focus to the pane now showing.
  if (onPage?.control.closest("[data-inactive-pane]")) return;

  focusNearestHeading(onPage);
}

function isSubmit(control: HTMLElement): boolean {
  // `type` is "submit" on any button that was not given one; it submits only in a form.
  return control instanceof HTMLButtonElement && control.type === "submit" && control.form !== null;
}

function opensDialog(control: HTMLElement): boolean {
  return control.getAttribute("aria-haspopup") === "dialog";
}

function focusNearestHeading(point: ReturnPoint | null, { scroll = true } = {}): void {
  const areas = (point?.ancestors ?? []).filter((area) => area.isConnected);
  // Only a section's own heading. The first one in a plain wrapper may belong
  // to a part of the screen the person was nowhere near.
  for (const area of areas) {
    const heading = area.matches("section") ? area.querySelector<HTMLElement>("h2, h3") : null;
    if (heading !== null && giveFocusTo(heading, { scroll })) return;
  }
  for (const area of [...areas, document.body]) {
    if (focusHeadingIn(area, { scroll })) return;
  }
  // The next screen's code or data is still on its way.
  owe(null);
}

/** The chosen record's heading before its list's, when both are on screen. */
function focusHeadingIn(area: HTMLElement, { scroll = true } = {}): boolean {
  const headings = [
    ...area.querySelectorAll<HTMLElement>("[data-chosen-pane] h1"),
    ...area.querySelectorAll<HTMLElement>("h1"),
  ];
  return headings.some((heading) => giveFocusTo(heading, { scroll }));
}

function giveFocusTo(heading: HTMLElement, { scroll = true } = {}): boolean {
  heading.tabIndex = -1;
  return tryFocus(heading, { scroll });
}

/** By outcome: a hidden or disabled element ignores `focus()` without saying so. */
function tryFocus(element: HTMLElement, { scroll = true } = {}): boolean {
  // Still in the page, but on its way out with a sheet that is animating shut.
  if (element.closest(`${DIALOG}[data-state="closed"]`) !== null) return false;
  // The page stays where it was left, or a row cut off at the edge would jump
  // into view under a mouse or a thumb.
  element.focus({ preventScroll: true });
  if (document.activeElement !== element) return false;
  owe(captureReturnPoint(element));
  hasScrolled = false;
  // Someone on the keyboard still has to be able to see where they are, unless
  // they have since scrolled away from it themselves.
  if (scroll && element.matches(":focus-visible") && isOutOfView(element)) {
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
