import type { DayRecordResponse } from "@fleetsettle/shared/schemas";
import {
  hashKey,
  notifyManager,
  useQueryClient,
  type Mutation,
  type MutationKey,
  type QueryClient,
} from "@tanstack/react-query";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { ApiError } from "./api.js";
import { groupTries, lostAnswer, sinceSaved, unsettled } from "./entryTries.js";
import { isHeldBack, savedUnder, savedUnderOf, type SavedUnder } from "./savedUnder.js";
import { isTold, whenRefused } from "./useEntryMutation.js";

/**
 * GAP-347: entries that signing out, changing business or losing the page would
 * lose, by kind (`ENTRY_NAMES`).
 */
export interface HeldEntries {
  /** Never sent: waiting for a connection, or for the entry in front. */
  waiting: string[];
  /** Sent, and not answered yet. */
  sending: string[];
  /** Sent without an answer before, so it may be recorded, and waiting to be tried again. */
  retrying: string[];
}

export const anyHeld = ({ waiting, sending, retrying }: HeldEntries): boolean =>
  waiting.length + sending.length + retrying.length > 0;

interface Entry {
  kind: string;
  /** `refused` and `lost`: over, and nobody has been told. */
  now: keyof HeldEntries | "refused" | "lost";
  by: SavedUnder | undefined;
}

const kindOf = (key: MutationKey | undefined): string | null => {
  const [first, second] = key ?? [];
  if (first === "entry") return String(second);
  return first === "confirm-day" || first === "confirm-days" ? first : null;
};

/** Every tap on the same day on Home is one entry, however many times it was sent. */
const dayOf = ({ options: { mutationKey }, mutationId }: Mutation): unknown =>
  mutationKey === undefined || mutationKey[0] === "entry" || kindOf(mutationKey) === null
    ? mutationId
    : hashKey(mutationKey);

/** Home has read since that the day is recorded, whatever became of the answer. */
function dayIsRecorded(queryClient: QueryClient, key: MutationKey | undefined): boolean {
  if (key?.[0] !== "confirm-day") return false;
  const day = queryClient.getQueryData<DayRecordResponse | null>(["day-record", ...key.slice(1)]);
  return day != null && day.state !== "open";
}

const isSignedOut = (error: unknown): boolean => error instanceof ApiError && error.status === 401;

/**
 * Refused because the sign-in had run out, and nobody has signed in since. The
 * refusal may have been on screen, but only until the screen was put away
 * (M-28), and signing in again empties the form it was about.
 */
const refusedWithSignIn = (queryClient: QueryClient, { state }: Mutation): boolean =>
  isSignedOut(state.error) &&
  (queryClient.getQueryState(["session"])?.dataUpdatedAt ?? 0) <=
    whenRefused(state.variables as object) &&
  queryClient
    .getQueryCache()
    .getAll()
    .some((query) => isSignedOut(query.state.error));

const told = ({ state }: Mutation): boolean => isTold(state.variables as object);

/** What is still to be said of an entry whose every try the person has been told of. */
function stillUnsaid(queryClient: QueryClient, tries: Mutation[]): "refused" | "lost" | null {
  const last = tries.at(-1);
  if (last === undefined || !refusedWithSignIn(queryClient, last)) return null;
  const since = sinceSaved(last, queryClient.getMutationCache().getAll());
  // Tried again: what became of that is said, or known, in its place.
  if (since.at(-1) !== last) return null;
  const inDoubt = since.filter((one) => lostAnswer([one]) !== undefined);
  // One of those not told yet is named by itself, as one that may be recorded.
  if (inDoubt.some((one) => !told(one))) return null;
  return inDoubt.length > 0 ? "lost" : "refused";
}

/** What has become of one entry, from its tries. `null`: it is saved, or the person knows. */
function standing(queryClient: QueryClient, all: Mutation[]): Entry | null {
  const tries = unsettled(all);
  const last = tries.at(-1);
  if (last === undefined) return null;
  const key = last.options.mutationKey;
  const kind = kindOf(key);
  const as = (now: Entry["now"]): Entry => ({
    kind: kind ?? "other",
    now,
    by: savedUnderOf(last.state.variables),
  });
  const lost = lostAnswer(tries) !== undefined;
  const pending = tries.filter(({ state }) => state.status === "pending");
  const isHeld = ({ state }: Mutation) => state.isPaused || isHeldBack(state.variables);

  // A save with no kind of its own (a new customer, a setting) counts only
  // while it is held: creating a business is one, and it is what asks this
  // question from inside its own answer.
  if (kind === null) return pending.some(isHeld) ? as("waiting") : null;
  if (pending.some((one) => !isHeld(one))) return as("sending");
  if (dayIsRecorded(queryClient, key)) return null;
  if (pending.length > 0) return as(lost ? "retrying" : "waiting");
  // A refused day is on Home as it was, still to be confirmed.
  if (key?.[0] !== "entry") return lost ? as("lost") : null;
  if (tries.every(told)) {
    const unsaid = stillUnsaid(queryClient, tries);
    return unsaid === null ? null : as(unsaid);
  }
  return as(lost ? "lost" : "refused");
}

function entriesOf(queryClient: QueryClient): Entry[] {
  return groupTries(queryClient.getMutationCache().getAll(), dayOf)
    .map((all) => standing(queryClient, all))
    .filter((entry) => entry !== null);
}

function heldEntries(queryClient: QueryClient): HeldEntries {
  const entries = entriesOf(queryClient);
  const kinds = (now: Entry["now"]) =>
    entries.filter((entry) => entry.now === now).map(({ kind }) => kind);
  return { waiting: kinds("waiting"), sending: kinds("sending"), retrying: kinds("retrying") };
}

export function useHeldEntries(): HeldEntries {
  const queryClient = useQueryClient();
  const subscribe = useCallback(
    (listener: () => void) =>
      queryClient.getMutationCache().subscribe(() => notifyManager.schedule(listener)),
    [queryClient],
  );
  // As text, so that it is the same value until something has changed.
  const held = useSyncExternalStore(subscribe, () => JSON.stringify(heldEntries(queryClient)));
  return useMemo(() => JSON.parse(held) as HeldEntries, [held]);
}

const KEY = "fleetsettle.lostEntries";

/** What one person lost in one business, kept on the device until that person has read it. No amount or name is kept. */
export interface LostEntries {
  id: string;
  userId: string | null;
  businessName: string | null;
  /** Never recorded: not sent, or refused with nobody told. */
  notSaved: string[];
  /** Sent, and never answered: they may be recorded. */
  inDoubt: string[];
}

const isKinds = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === "string");
const isTextOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === "string";

/** Every field is checked: a note that cannot be drawn would stop the app at each start. */
function isLost(value: unknown): value is LostEntries {
  if (typeof value !== "object" || value === null) return false;
  const lost = value as Partial<Record<keyof LostEntries, unknown>>;
  return (
    typeof lost.id === "string" &&
    isTextOrNull(lost.userId) &&
    isTextOrNull(lost.businessName) &&
    isKinds(lost.notSaved) &&
    isKinds(lost.inDoubt) &&
    lost.notSaved.length + lost.inDoubt.length > 0
  );
}

/** What is not a note is taken out of storage as it is found. */
function read(): LostEntries[] {
  try {
    const text = localStorage.getItem(KEY);
    if (text === null) return [];
    let stored: unknown;
    try {
      stored = JSON.parse(text);
    } catch {
      stored = null;
    }
    const all: unknown[] = Array.isArray(stored) ? stored : [];
    const lost = all.filter(isLost);
    if (lost.length === 0 || lost.length < all.length) write(lost);
    return lost;
  } catch {
    return [];
  }
}

function write(lost: LostEntries[]): void {
  try {
    if (lost.length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(lost));
  } catch {
    // Storage is blocked: there is nowhere to keep it (see `storage.ts`).
  }
}

/**
 * Called before the entries this page holds are cleared or the page goes, so
 * that the next sign-in can say what became of them (`LostEntriesNotice`).
 * `agreed`: the person was told that the waiting ones would be discarded and
 * chose it. Those are not said again; the rest still are.
 *
 * Returns the ids of what it noted.
 */
export function noteLostEntries(queryClient: QueryClient, agreed: boolean): string[] {
  const noted = new Map<string, LostEntries>();
  for (const { kind, now, by = savedUnder(queryClient) } of entriesOf(queryClient)) {
    if (agreed && now === "waiting") continue;
    const owner = JSON.stringify([by.userId, by.businessId]);
    const lost = noted.get(owner) ?? {
      id: crypto.randomUUID(),
      userId: by.userId,
      businessName: by.businessName,
      notSaved: [],
      inDoubt: [],
    };
    lost[now === "waiting" || now === "refused" ? "notSaved" : "inDoubt"].push(kind);
    noted.set(owner, lost);
  }
  if (noted.size > 0) write([...read(), ...noted.values()]);
  return [...noted.values()].map(({ id }) => id);
}

/** What this person has not been told. Somebody else's stays on the device, and unsaid, until they sign in. */
export const lostEntriesOf = (userId: string): LostEntries[] =>
  read().filter((lost) => lost.userId === null || lost.userId === userId);

export function forgetLostEntries(ids: readonly string[]): void {
  write(read().filter(({ id }) => !ids.includes(id)));
}

/**
 * Called once. A lapsed session is signed in again on another page, and a
 * reload or closing the app ends this one: nobody can be asked first, so it is
 * noted as the page goes. A page the browser kept and shows again still has its
 * entries.
 */
export function watchLostEntries(queryClient: QueryClient): () => void {
  let noted: string[] = [];
  const going = () => {
    noted = [...noted, ...noteLostEntries(queryClient, false)];
  };
  const back = ({ persisted }: PageTransitionEvent) => {
    if (!persisted) return;
    forgetLostEntries(noted);
    noted = [];
  };
  window.addEventListener("pagehide", going);
  window.addEventListener("pageshow", back);
  return () => {
    window.removeEventListener("pagehide", going);
    window.removeEventListener("pageshow", back);
  };
}
