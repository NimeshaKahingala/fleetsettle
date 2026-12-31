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

/**
 * Besides what is typed or picked in a field of the browser's own (a date, a
 * list, a photo): a picker or amount opened, a choice pressed or ticked, and
 * `data-entry-choice`, for any other button that puts something in, such as a
 * key of the amount pad. It is `data-entry-choice="kept"` where what it puts in
 * may not show in a field, and then always counts.
 */
const CHOICE =
  "[data-entry-field], [data-entry-choice], [aria-pressed], [role=checkbox], [role=radio]";

const CHOICE_OR_FIELD = `${FIELD}, ${CHOICE}`;

/** What says what has been entered. The amount pad shows its amount in a `textbox` that is no input. */
const SAYS = `${CHOICE_OR_FIELD}, [role=textbox]`;

/** The fields of a sheet, or of the screen itself, and what is in them. */
interface Contents {
  fields: string;
  values: string;
}

/**
 * M-28: something has been entered if a sheet, or the screen, does not read as
 * it did just before the first tap on it. So a picker opened and closed again,
 * a note typed and rubbed out and a choice pressed back are no entry.
 */
interface Entered {
  opening: Contents;
  last: Contents;
  /** The last tap or key was on a field, so what changed after it is an entry. After any other, new fields are the next step. */
  byEntry: boolean;
  /** Whatever it reads now: an entry on another step, or one that does not show. */
  kept: boolean;
}

const inSheets = new WeakMap<Element, Entered>();
/** The screen's own, and its address. */
let onPage: { address: string; entered: Entered } | null = null;

const valueOf = (field: Element): string => {
  const pressed = field.getAttribute("aria-pressed") ?? field.getAttribute("aria-checked") ?? "";
  if (field instanceof HTMLInputElement) {
    return field.type === "checkbox" || field.type === "radio"
      ? field.checked.toString()
      : field.value;
  }
  return field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement
    ? field.value
    : `${pressed}${field.getAttribute("aria-label") ?? ""}${field.textContent}`;
};

/** Null is the screen, without the sheets over it. */
function contentsOf(sheet: Element | null): Contents {
  const fields = [...(sheet ?? document).querySelectorAll(SAYS)].filter(
    (field) =>
      field.closest(VIEW_FIELDS) === null && (sheet !== null || field.closest(DIALOG) === null),
  );
  return {
    fields: JSON.stringify(fields.map(({ tagName, id }) => [tagName, id])),
    values: JSON.stringify(fields.map(valueOf)),
  };
}

const differs = (a: Contents, b: Contents): boolean =>
  a.fields !== b.fields || a.values !== b.values;

function isEntered({ opening, last, byEntry, kept }: Entered, now: Contents): boolean {
  if (kept) return true;
  const isNextStep = !byEntry && now.fields !== last.fields;
  return differs(isNextStep ? last : now, opening);
}

/** Before the app has answered a tap or a key. */
function look(
  before: Entered | undefined,
  now: Contents,
  byEntry: boolean,
  kept: boolean,
): Entered {
  if (before === undefined) return { opening: now, last: now, byEntry, kept };
  const isNextStep = !before.byEntry && now.fields !== before.last.fields;
  const entered = isEntered(before, now);
  return {
    opening: isNextStep && !entered ? now : before.opening,
    last: now,
    byEntry,
    kept: kept || before.kept || (isNextStep && entered),
  };
}

function rememberTyping(event: Event): void {
  const { type, target } = event;
  if (!(target instanceof Element) || target.closest(VIEW_FIELDS) !== null) return;
  const isFilled = type === "input" || type === "change";
  const byEntry =
    isFilled || target.closest(event instanceof KeyboardEvent ? FIELD : CHOICE_OR_FIELD) !== null;
  // A date half typed is not yet one to the browser, and a photo is taken out of its field at once.
  const isHidden =
    (type === "click" && target.closest("[data-entry-choice=kept]") !== null) ||
    (target instanceof HTMLInputElement &&
      ((target.type === "file" && isFilled) ||
        (target.type === "date" && event instanceof KeyboardEvent && /^\d$/.test(event.key))));

  const next = (before: Entered | undefined, sheet: Element | null): Entered | undefined => {
    if (before === undefined && !byEntry) return undefined;
    // What it was before is not known, if this is the first that is heard of it.
    const kept = isHidden || (isFilled && before === undefined);
    return look(before, contentsOf(sheet), byEntry || target.closest(DIALOG) !== sheet, kept);
  };

  // A picker or a pad is a sheet over the one it fills in: both are looked at.
  for (const sheet of document.querySelectorAll(DIALOG)) {
    const entered = next(inSheets.get(sheet), sheet);
    if (entered !== undefined) inSheets.set(sheet, entered);
  }
  const address = window.location.pathname;
  if (!isEntryPage()) return;
  const entered = next(onPage?.address === address ? onPage.entered : undefined, null);
  if (entered !== undefined) onPage = { address, entered };
}

/** A screen that takes an entry, whichever of its steps it is on. */
function isEntryPage(): boolean {
  return entryAddress === window.location.pathname || pageHasEntryField();
}

const isTypedIn = (): boolean =>
  (onPage?.address === window.location.pathname && isEntered(onPage.entered, contentsOf(null))) ||
  [...document.querySelectorAll(DIALOG)].some((sheet) => {
    const entered = inSheets.get(sheet);
    return entered !== undefined && isEntered(entered, contentsOf(sheet));
  });

/** Called once. No step of a form is left without a tap or a key, and this runs before the app answers it. */
export function watchEntryFields(): void {
  document.addEventListener("click", rememberEntryField, true);
  document.addEventListener("input", rememberEntryField, true);
  for (const type of ["pointerdown", "click", "keydown", "beforeinput", "input", "change"]) {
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
  onPage = null;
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

/** Something would be lost with this screen: what has been entered in it, or that a save on it may have been saved. */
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
