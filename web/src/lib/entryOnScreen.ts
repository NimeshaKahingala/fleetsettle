/**
 * GAP-266: whether a reload now could throw away something the person is
 * entering. Read from the page itself, so a new sheet or form is covered
 * without having to say so.
 *
 * - `"dialog"`: a sheet or dialog is open.
 * - `"page"`: the screen itself takes an entry (starting a rental, closing a
 *   lease, booking a trip, settings).
 * - `"refused"`: such a screen, whose last save the server refused as invalid.
 */
export type EntryOnScreen = "dialog" | "page" | "refused" | null;

/**
 * `data-entry-field` is for a field that is not one to the browser: a picker or
 * an amount is a button that opens a sheet.
 */
const FIELD = "input, select, textarea, [data-entry-field]";

/**
 * `data-view-fields`, put on a group of fields that only choose what a screen shows, such as a
 * report's dates. Fields without it are taken to be an entry: forgetting it
 * holds the reload back for no reason, never the other way round.
 */
const VIEW_FIELDS = "[data-view-fields]";

const DIALOG = '[role="dialog"], [role="alertdialog"]';

export const isDialogOpen = (): boolean => document.querySelector(DIALOG) !== null;

/**
 * The address of a screen that has shown an entry field. A form in steps can
 * end on one with no field at all ("Start rental"), where everything entered
 * is still only in memory.
 */
let entryAddress: string | null = null;

/** Counts up each time the person goes to another address, so that coming back to one is not the same visit. */
let visit = 0;
/** Whether the last save sent on this visit was refused as invalid. */
let refusedHere = false;
/** Whether a save sent on this visit got no answer, which the screen says until the person leaves it. */
let doubtHere = false;
const listeners = new Set<() => void>();

function pageHasEntryField(): boolean {
  return [...document.querySelectorAll(FIELD)].some(
    (field) => field.closest(`${DIALOG}, ${VIEW_FIELDS}`) === null,
  );
}

function rememberEntryField(): void {
  if (pageHasEntryField()) entryAddress = window.location.pathname;
}

/** Where the person has put something in: sheets, and the address of the screen if it was on that. */
const typedIn = new WeakSet<Element>();
let typedAddress: string | null = null;

/**
 * Besides what is typed or picked in a field of the browser's own (a date, a
 * list, a photo): a picker or amount opened, a choice pressed or ticked, and
 * `data-entry-choice`, for any other button that puts something in, such as a
 * key of the amount pad.
 */
const CHOICE =
  "[data-entry-field], [data-entry-choice], [aria-pressed], [role=checkbox], [role=radio]";

function rememberTyping(event: Event): void {
  const { type, target } = event;
  if (!(target instanceof Element) || target.closest(VIEW_FIELDS) !== null) return;
  // A date half typed is not yet one to the browser, and is told by its keys alone.
  if (event instanceof KeyboardEvent && !(target.matches(FIELD) && event.key.length === 1)) return;
  if (type === "click" && target.closest(CHOICE) === null) return;
  if (target.closest(DIALOG) === null) {
    if (isEntryPage()) typedAddress = window.location.pathname;
    return;
  }
  // A picker or a pad is a sheet over the one it fills in: it counts for both.
  for (const dialog of document.querySelectorAll(DIALOG)) typedIn.add(dialog);
}

/** A screen that takes an entry, whichever of its steps it is on. */
function isEntryPage(): boolean {
  return entryAddress === window.location.pathname || pageHasEntryField();
}

const isTypedIn = (): boolean =>
  typedAddress === window.location.pathname ||
  [...document.querySelectorAll(DIALOG)].some((dialog) => typedIn.has(dialog));

/** Called once. No step of a form is left without a tap or a key, and this runs before the app answers it. */
export function watchEntryFields(): void {
  document.addEventListener("click", rememberEntryField, true);
  document.addEventListener("input", rememberEntryField, true);
  for (const type of ["click", "input", "change", "keydown"]) {
    document.addEventListener(type, rememberTyping, true);
  }
}

function tellListeners(): void {
  for (const listener of listeners) listener();
}

/** Told by the router, whatever took the person there: a refusal belongs to the form it was sent from, and that one is gone. */
export function leaveScreen(): void {
  visit += 1;
  refusedHere = false;
  doubtHere = false;
  typedAddress = null;
  tellListeners();
}

export const currentVisit = (): number => visit;

/** The answer to a save, and the visit it was sent on. One that comes after the person has left says nothing about the screen they are on now. */
export function noteSave(refused: boolean, sentOn: number | undefined): void {
  if (sentOn !== visit) return;
  refusedHere = refused;
  if (!refused) doubtHere = false;
  tellListeners();
}

/** A save sent on that visit may or may not have been saved. */
export function noteDoubt(sentOn: number | undefined): void {
  if (sentOn !== visit) return;
  doubtHere = true;
  tellListeners();
}

/** Something would be lost with this screen: what has been typed in it, or that a save on it may have been saved. */
export const isWorkOnScreen = (): boolean => doubtHere || isTypedIn();

export function entryOnScreen(): EntryOnScreen {
  const address = window.location.pathname;
  if (entryAddress !== address) entryAddress = null;
  // Before the dialog: a sheet opened from a form is part of that form.
  if (entryAddress !== null || pageHasEntryField()) {
    return refusedHere ? "refused" : "page";
  }
  return isDialogOpen() ? "dialog" : null;
}

/** Tells the listener whenever the page's elements change, which a sheet or a new screen always does, and of a save. */
export function subscribeToPage(listener: () => void): () => void {
  const observer = new MutationObserver(listener);
  observer.observe(document.body, { childList: true, subtree: true });
  listeners.add(listener);
  return () => {
    observer.disconnect();
    listeners.delete(listener);
  };
}

/** Now if no sheet or dialog is open, otherwise when the last one has gone. */
export function whenNoDialog(then: () => void): void {
  if (!isDialogOpen()) {
    then();
    return;
  }
  const stop = subscribeToPage(() => {
    if (isDialogOpen()) return;
    stop();
    then();
  });
}
