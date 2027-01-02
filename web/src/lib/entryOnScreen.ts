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

/**
 * M-28: an entry is what changed in answer to the person's own tap or key.
 * What a read filled in again is not, whatever was tapped before or after it,
 * nor is what they have since put back.
 */
interface Entered {
  /** By field, what it read before they changed it. */
  changed: Map<string, string>;
  /** Whatever its fields read: an entry that does not show in one, or cannot be told from putting it back. */
  kept: boolean;
}

const inSheets = new WeakMap<Element, Entered>();
/** The screen's own, and its address. */
let onPage: { address: string; entered: Entered } | null = null;

/** Null is the screen itself, without the sheets over it. */
type Place = Element | null;

function enteredIn(place: Place): Entered {
  const address = window.location.pathname;
  const known =
    place !== null ? inSheets.get(place) : onPage?.address === address ? onPage.entered : undefined;
  if (known !== undefined) return known;
  const entered: Entered = { changed: new Map(), kept: false };
  if (place !== null) inSheets.set(place, entered);
  else onPage = { address, entered };
  return entered;
}

const isEntry = (entered: Entered | undefined): boolean =>
  entered !== undefined && (entered.kept || entered.changed.size > 0);

/** What every field on screen reads at one moment. */
type Look = Map<string, { place: Place; reads: string }>;

const numbers = new WeakMap<Element, number>();
let lastNumber = 0;

/** With its `id`, because two steps of a form can take turns in one element. */
function nameOf(field: Element): string {
  const number = numbers.get(field) ?? (lastNumber += 1);
  numbers.set(field, number);
  return `${number.toString()} ${field.id}`;
}

function valueOf(field: Element): string {
  if (field instanceof HTMLInputElement) {
    return field.type === "checkbox" || field.type === "radio"
      ? field.checked.toString()
      : field.value;
  }
  if (field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) {
    return field.value;
  }
  const pressed = field.getAttribute("aria-pressed") ?? field.getAttribute("aria-checked") ?? "";
  return `${pressed}${field.getAttribute("aria-label") ?? ""}${field.textContent}`;
}

function lookAtFields(): Look {
  const look: Look = new Map();
  const takesEntry = isEntryPage();
  for (const field of document.querySelectorAll(SAYS)) {
    const place = field.closest(DIALOG);
    if (field.closest(VIEW_FIELDS) !== null || (place === null && !takesEntry)) continue;
    look.set(nameOf(field), { place, reads: valueOf(field) });
  }
  return look;
}

function noteChange(place: Place, name: string, before: string, now: string): void {
  const { changed } = enteredIn(place);
  if (before !== now && !changed.has(name)) changed.set(name, before);
  if (changed.get(name) === now) changed.delete(name);
}

/** All that is open: a picker or a pad is a sheet over the one it fills in. */
function keepAll(): void {
  for (const sheet of document.querySelectorAll(DIALOG)) enteredIn(sheet).kept = true;
  if (isEntryPage()) enteredIn(null).kept = true;
}

/** Something a form got from the server and not from a tap: the driver or customer just added from it. */
export const noteChosen = keepAll;

/** The last tap or key, until what it did has been drawn. */
let tap: { sheet: Place; before: Look; address: string } | null = null;
/** The last look there was, for the change that comes with no tap before it. */
let last: Look = new Map();

const fieldsIn = (look: Look, place: Place): string =>
  [...look].flatMap(([name, field]) => (field.place === place ? [name] : [])).join();

/** What has changed since the tap is its doing. */
function lookAfterTap(): void {
  if (tap === null || tap.address !== window.location.pathname) return;
  const now = lookAtFields();
  for (const [name, { place, reads }] of now) {
    const before = tap.before.get(name);
    if (before !== undefined) noteChange(place, name, before.reads, reads);
  }
  // Something put in a list on what is under the sheet, or taken out of it.
  const { sheet } = tap;
  if (sheet !== null) {
    const places = new Set([...tap.before.values()].map(({ place }) => place).concat(null));
    for (const place of places) {
      if (place === sheet || (place === null ? !isEntryPage() : !place.isConnected)) continue;
      if (fieldsIn(tap.before, place) !== fieldsIn(now, place)) enteredIn(place).kept = true;
    }
  }
  tap.before = now;
  last = now;
}

function rememberTyping(event: Event): void {
  const { type, target } = event;
  if (!(target instanceof Element) || target.closest(VIEW_FIELDS) !== null) return;
  lookAfterTap();
  const isFilled = type === "input" || type === "change";
  const isInput = target instanceof HTMLInputElement;
  if (
    (type === "click" && target.closest("[data-entry-choice=kept]") !== null) ||
    // Taken out of its field at once.
    (isInput && target.type === "file" && isFilled) ||
    // Half typed, it is not yet a date to the browser.
    (isInput && target.type === "date" && event instanceof KeyboardEvent && /^\d$/.test(event.key))
  ) {
    keepAll();
  }
  const now = lookAtFields();
  const sheet = target.closest(DIALOG);
  const field = now.get(nameOf(target));
  if (isFilled && field !== undefined) {
    const before = last.get(nameOf(target));
    // With nothing to compare it with, it is taken for one.
    if (before === undefined) enteredIn(sheet).kept = true;
    else noteChange(sheet, nameOf(target), before.reads, field.reads);
  }
  last = now;
  const mine = { sheet, before: now, address: window.location.pathname };
  tap = mine;
  // By then it has been drawn, and a read that ends later is not its doing.
  setTimeout(() => {
    if (tap !== mine) return;
    lookAfterTap();
    tap = null;
  }, 0);
}

/** A screen that takes an entry, whichever of its steps it is on. */
function isEntryPage(): boolean {
  return entryAddress === window.location.pathname || pageHasEntryField();
}

/** Called once. No step of a form is left without a tap or a key, and this runs before the app answers it. */
export function watchEntryFields(): void {
  document.addEventListener("click", rememberEntryField, true);
  document.addEventListener("input", rememberEntryField, true);
  for (const type of ["click", "keydown", "input", "change"]) {
    document.addEventListener(type, rememberTyping, true);
  }
}

function tellListeners(): void {
  for (const listener of listeners) listener();
}

/** Told by the router, whatever took the person there, and on signing out: a refusal belongs to the form it was sent from, and that one is gone. */
export function leaveScreen(): void {
  visit += 1;
  refusedHere = false;
  doubtHere = false;
  onPage = null;
  // The tap that did it. Signing out keeps the address, so its form going would pass for an entry.
  tap = null;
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

/**
 * What would be lost with the figures, and so what has to stay when the person
 * is signed out: an entry, or a save that is waiting (`saving`) or may have
 * been saved. In an open sheet, only that: what is behind it goes (M-28).
 */
export function workOnScreen(saving: boolean): "none" | "sheet" | "page" {
  lookAfterTap();
  const isUnsettled = doubtHere || saving;
  const sheets = [...document.querySelectorAll(DIALOG)];
  if (onPage?.address === window.location.pathname && isEntry(onPage.entered)) return "page";
  if (isUnsettled && sheets.length === 0) return "page";
  return isUnsettled || sheets.some((sheet) => isEntry(inSheets.get(sheet))) ? "sheet" : "none";
}

/** A row that came at the foot of such a screen would lift its save button to where a field had been. */
export const isEntryScreen = (entry: EntryOnScreen): boolean =>
  entry === "page" || entry === "refused";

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
