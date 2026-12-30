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

/**
 * The address of a screen that has shown an entry field. A form in steps can
 * end on one with no field at all ("Start rental"), where everything entered
 * is still only in memory.
 */
let entryAddress: string | null = null;

/** The address at which the server last refused a save as invalid. */
let refusedAddress: string | null = null;
const listeners = new Set<() => void>();

function pageHasEntryField(): boolean {
  return [...document.querySelectorAll(FIELD)].some(
    (field) => field.closest(`${DIALOG}, ${VIEW_FIELDS}`) === null,
  );
}

function rememberEntryField(): void {
  if (pageHasEntryField()) entryAddress = window.location.pathname;
}

/** Called once. No step of a form is left without a tap or a key, and this runs before the app answers it. */
export function watchEntryFields(): void {
  document.addEventListener("click", rememberEntryField, true);
  document.addEventListener("input", rememberEntryField, true);
}

/** Told of every save: a refusal is remembered for its address, until one there succeeds or the person leaves. */
export function noteSave(refused: boolean): void {
  refusedAddress = refused ? window.location.pathname : null;
  for (const listener of listeners) listener();
}

export function entryOnScreen(): EntryOnScreen {
  const address = window.location.pathname;
  if (entryAddress !== address) entryAddress = null;
  if (refusedAddress !== address) refusedAddress = null;
  // Before the dialog: a sheet opened from a form is part of that form.
  if (entryAddress !== null || pageHasEntryField()) {
    return refusedAddress !== null ? "refused" : "page";
  }
  return document.querySelector(DIALOG) !== null ? "dialog" : null;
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
