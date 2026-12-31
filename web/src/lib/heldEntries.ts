import {
  useMutationState,
  type Mutation,
  type MutationKey,
  type QueryClient,
} from "@tanstack/react-query";
import { NoAnswerError } from "./api.js";
import { savedUnder, type SavedUnder } from "./savedUnder.js";
import { isTold } from "./useEntryMutation.js";

/**
 * GAP-347: entries that signing out, changing business or losing the page would
 * lose, by kind (`ENTRY_NAMES`).
 */
export interface HeldEntries {
  /** Not sent: waiting for a connection, or for the entry in front. */
  waiting: string[];
  /** Sent, and not answered yet. */
  sending: string[];
}

/** The part of a save these rules read. */
interface Sent {
  opening?: object;
  sameEntry?: boolean;
  by?: SavedUnder;
}

const kindOf = (key: MutationKey | undefined): string | null => {
  const [first, second] = key ?? [];
  if (first === "entry") return String(second);
  return first === "confirm-day" || first === "confirm-days" ? first : null;
};

/**
 * A save with no kind of its own (a new customer, a setting) counts only while
 * it is held: creating a business is one, and it is what asks this question
 * from inside its own answer.
 */
function standing({ options, state }: Mutation): { kind: string; paused: boolean } | null {
  if (state.status !== "pending") return null;
  const kind = kindOf(options.mutationKey);
  if (kind === null && !state.isPaused) return null;
  return { kind: kind ?? "other", paused: state.isPaused };
}

export function useHeldEntries(): HeldEntries {
  const held = useMutationState({ select: standing }).filter((one) => one !== null);
  return {
    waiting: held.filter(({ paused }) => paused).map(({ kind }) => kind),
    sending: held.filter(({ paused }) => !paused).map(({ kind }) => kind),
  };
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
const isLost = (value: unknown): value is LostEntries => {
  const lost = value as Partial<LostEntries> | null;
  return typeof lost?.id === "string" && isKinds(lost.notSaved) && isKinds(lost.inDoubt);
};

function read(): LostEntries[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter(isLost) : [];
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

/** An entry that failed with nobody looking, unless a later try of it was saved (as `useEntryMutation` has it). */
function untoldFailure(all: Mutation[], one: Mutation): boolean {
  const sent = one.state.variables as Sent | undefined;
  if (one.state.status !== "error" || one.options.mutationKey?.[0] !== "entry") return false;
  if (sent === undefined || isTold(sent)) return false;
  return !(
    sent.sameEntry === true &&
    all.some(
      ({ mutationId, state }) =>
        mutationId > one.mutationId &&
        state.status === "success" &&
        (state.variables as Sent | undefined)?.opening === sent.opening,
    )
  );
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
  const all = queryClient.getMutationCache().getAll();
  const now = savedUnder(queryClient);
  const noted = new Map<string, LostEntries>();
  const note = (mutation: Mutation, fate: "notSaved" | "inDoubt", kind: string) => {
    const by = (mutation.state.variables as Sent | undefined)?.by ?? now;
    const owner = JSON.stringify([by.userId, by.businessId]);
    const lost = noted.get(owner) ?? {
      id: crypto.randomUUID(),
      userId: by.userId,
      businessName: by.businessName,
      notSaved: [],
      inDoubt: [],
    };
    lost[fate].push(kind);
    noted.set(owner, lost);
  };

  for (const mutation of all) {
    const held = standing(mutation);
    if (held !== null) {
      if (!held.paused) note(mutation, "inDoubt", held.kind);
      else if (!agreed) note(mutation, "notSaved", held.kind);
    } else if (untoldFailure(all, mutation)) {
      const lostAnswer = mutation.state.error instanceof NoAnswerError;
      note(
        mutation,
        lostAnswer ? "inDoubt" : "notSaved",
        kindOf(mutation.options.mutationKey) ?? "other",
      );
    }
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
