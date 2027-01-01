import { hashKey, type Mutation } from "@tanstack/react-query";
import { NoAnswerError } from "./api.js";

/**
 * GAP-347, M-61: what counts as one entry, and what has become of it. The line
 * above a sheet's fields (`useEntryMutation`), the question asked before
 * leaving and the note at the next sign-in (`heldEntries.ts`) all read it here,
 * so that none calls "not saved" what another says may be.
 */

/**
 * Why another save from the same opening of a sheet cannot be recorded beside
 * the first. `true`: they are one request, with one repeat key. `"replaces"`:
 * each save replaces the one before, so a later one is not the same thing again.
 */
export type SameEntry = true | "replaces";

/** The part of a save these rules read. */
interface Sent {
  opening?: object;
  sameEntry?: SameEntry | undefined;
}
const sentBy = ({ state }: Mutation) => state.variables as Sent | undefined;

/** Puts the tries of one entry together, each in the order Save was tapped. */
export function groupTries(
  mutations: readonly Mutation[],
  /** For what is not saved through `useEntryMutation`: what its tries have in common. */
  other: (mutation: Mutation) => unknown = ({ mutationId }) => mutationId,
): Mutation[][] {
  const tries = new Map<unknown, Mutation[]>();
  for (const mutation of mutations) {
    const sent = sentBy(mutation);
    const entry = sent?.sameEntry !== undefined ? sent.opening : other(mutation);
    tries.set(entry, [...(tries.get(entry) ?? []), mutation]);
  }
  return [...tries.values()];
}

/** The tries of one entry that no saved one answers for. None: it is saved. */
export function unsettled(tries: readonly Mutation[]): Mutation[] {
  const saved = tries.findLastIndex(({ state }) => state.status === "success");
  // The same request, so it does not matter which of them the server recorded.
  if (saved >= 0 && tries[0] !== undefined && sentBy(tries[0])?.sameEntry === true) return [];
  // A save says nothing of what was tapped after it: the opening balance stays
  // open for the next list, and a day can be confirmed again after a correction.
  return tries.slice(saved + 1);
}

/**
 * What came of one opening of a sheet since something from it was last saved.
 * Unlike the tries of one entry, this holds for a request the server would take
 * twice: a later try there is still the person's own answer to the refusal they
 * had in front of them. Where each save replaces the last there is one list,
 * whichever button saved it.
 */
export function sinceSaved(one: Mutation, mutations: readonly Mutation[]): Mutation[] {
  const mine = sentBy(one);
  const key = one.options.mutationKey;
  return unsettled(
    mutations.filter(
      (other) =>
        sentBy(other)?.opening === mine?.opening ||
        (mine?.sameEntry === "replaces" &&
          key !== undefined &&
          other.options.mutationKey !== undefined &&
          hashKey(other.options.mutationKey) === hashKey(key)),
    ),
  );
}

/** The answer that never came, if there is one: then the entry may be recorded, whatever became of its other tries. */
export const lostAnswer = (tries: readonly Mutation[]): NoAnswerError | undefined =>
  tries.map(({ state }) => state.error).find((error) => error instanceof NoAnswerError);
