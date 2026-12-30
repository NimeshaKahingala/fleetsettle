/**
 * GAP-266: whether a reload now could throw away something the person is
 * entering. Read from the page itself, so a new sheet or form is covered
 * without having to say so.
 *
 * - `"dialog"`: a sheet or dialog is open.
 * - `"page"`: the screen itself takes an entry (starting a rental, closing a
 *   lease, booking a trip, settings).
 */
export type EntryOnScreen = "dialog" | "page" | null;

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

function pageHasEntryField(): boolean {
  return [...document.querySelectorAll("input, select, textarea")].some(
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

export function entryOnScreen(): EntryOnScreen {
  if (document.querySelector(DIALOG) !== null) return "dialog";
  if (entryAddress !== null && entryAddress !== window.location.pathname) entryAddress = null;
  return entryAddress !== null || pageHasEntryField() ? "page" : null;
}

/** Tells the listener whenever the page's elements change, which a sheet or a new screen always does. */
export function subscribeToPage(listener: () => void): () => void {
  const observer = new MutationObserver(listener);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}
