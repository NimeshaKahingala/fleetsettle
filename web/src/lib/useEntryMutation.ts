import { notifyManager, useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { isFromApi } from "./api.js";
import { groupTries, lostAnswer, unsettled, type SameEntry } from "./entryTries.js";
import { fixSavedUnder, sendSaved, whileAnswered } from "./savedUnder.js";

/** One opening of a sheet. Compared by identity. */
interface Opening {
  open: boolean | string;
  /** Saves from before this opening whose fate the person has not been told. */
  untold: number[];
}

interface Held<TRequest> {
  request: TRequest;
  opening: Opening;
  sameEntry: SameEntry | undefined;
}

/**
 * What most sheets hand to `mutate`: built in one place, their `save`, which is
 * also where a repeat key goes (`useRequestKey`).
 */
export interface HeldRequest {
  path: string;
  body: object;
}

/** An entry from an earlier opening, as it stands now: one, however many times it was tried. */
export interface EarlierEntry {
  status: "idle" | "pending" | "error" | "success";
  /** With `pending`: a try before this one got no answer. */
  error: Error | null;
  /** What was handed to `mutate`, which is one object per save. */
  sent: object | undefined;
  /** The same for each try that is not settled: told once, all are told. */
  tries: object[];
}

/** Saves the person has seen the end of: said once, not at every opening. */
const told = new WeakSet<object>();
export const markTold = (sent: object): void => {
  told.add(sent);
};
export const isTold = (sent: object): boolean => told.has(sent);

/** When the answer came that it was not saved, which for a held entry can be long after the tap. */
const refusedAt = new WeakMap<object, number>();
export const whenRefused = (sent: object): number => refusedAt.get(sent) ?? 0;

/** Every held entry goes in one queue, so they reach the server in the order they were saved. */
const ENTRIES = { id: "entries" };

/**
 * GAP-280, M-61: `useMutation` for something a person types in and saves.
 *
 * Offline, a save waits and is sent when the connection returns. By then the
 * sheet may be closed, blank, or holding the next entry, so `mutationFn` is
 * given only what was handed to `mutate`: **build the whole request, ids and
 * repeat key included, where Save is tapped** and send nothing else.
 *
 * Each opening is a new entry. What this returns (`isPending`, `error`) is
 * about this opening's own save, so Save works while an earlier one waits;
 * `earlier` is what became of those, for `LastEntryNote` to say.
 *
 * `onScreen` is whether the opening that sent it is still open: only then may
 * its answer close the sheet, clear it or go to another screen.
 *
 * `mutate` does nothing once the sheet has closed. It is still on screen while
 * it slides away, filled in and with its button working again, and a second
 * tap there is not a second entry.
 */
export function useEntryMutation<TData, TRequest>(
  /**
   * The sheet's own `open`; `true` for a screen that is itself the form. A sheet
   * that takes an entry about one of several rows names the row while it does.
   */
  open: boolean | string,
  options: {
    /** Names the kind of entry, the same wherever it can be entered from. */
    entry: string | readonly string[];
    /**
     * Another save from the same opening cannot be recorded beside the first.
     * `true`: both carry one repeat key (`useRequestKey`), so one that is saved
     * settles them all. `"replaces"`: the later replaces the earlier, so it
     * settles only those before it. Left out where the server would take both:
     * there a try with no answer stays in doubt.
     */
    sameEntry?: SameEntry;
    mutationFn: (request: TRequest) => Promise<TData>;
    onSuccess: (data: TData, request: TRequest, onScreen: boolean) => void;
    onError?: (error: Error, request: TRequest, onScreen: boolean) => void;
  },
) {
  const queryClient = useQueryClient();
  const cache = queryClient.getMutationCache();
  const mutationKey = ["entry", options.entry].flat();

  const begin = (): Opening => ({
    open,
    untold:
      open === false
        ? []
        : cache
            .findAll({ mutationKey })
            .filter(
              ({ state: { status, variables } }) =>
                (status === "pending" || status === "error") && !told.has(variables as object),
            )
            .map(({ mutationId }) => mutationId),
  });
  // Set while rendering, so that nothing is drawn with the new opening and the
  // old one's saves.
  const [opening, setOpening] = useState(begin);
  if (opening.open !== open) setOpening(begin());

  const current = useRef<Opening | null>(null);
  const isOnScreen = ({ opening: from }: Held<TRequest>) => from === current.current;

  const own = useMutation<TData, Error, Held<TRequest>>({
    mutationKey,
    scope: ENTRIES,
    // A failure nobody was looking at has to be there when the sheet is opened.
    gcTime: Infinity,
    // GAP-347: for the person and the business it was saved under, and no other.
    mutationFn: (held) => sendSaved(held, queryClient, () => options.mutationFn(held.request)),
    onSuccess: (data, held) => {
      const onScreen = isOnScreen(held);
      // The sheet closing, or the next screen, says so.
      if (onScreen) markTold(held);
      whileAnswered(held, () => options.onSuccess(data, held.request, onScreen));
    },
    onError: (error, held) => {
      refusedAt.set(held, Date.now());
      options.onError?.(error, held.request, isOnScreen(held));
    },
  });

  const { reset, mutate } = own;
  useLayoutEffect(() => {
    if (opening.open === false) return;
    current.current = opening;
    // Lets go of the last opening's save, which goes on without it.
    reset();
    return () => {
      current.current = null;
    };
  }, [opening, reset]);

  // A refusal read on the sheet it belongs to is not repeated at the next
  // opening. "This may have been saved" is: it is still in doubt.
  const { error, variables } = own;
  useLayoutEffect(() => {
    if (opening.open !== false && variables !== undefined && isFromApi(error)) markTold(variables);
  }, [opening, error, variables]);

  const subscribe = useCallback(
    (listener: () => void) => cache.subscribe(() => notifyManager.schedule(listener)),
    [cache],
  );
  // Draws again when one of these saves has changed; what is said of them is
  // read from the cache itself, where a save and its opening are still the same
  // objects.
  useSyncExternalStore(subscribe, () =>
    cache
      .findAll({ mutationKey })
      .map(({ mutationId, state }) => `${mutationId.toString()} ${state.status}`)
      .join(),
  );
  const entries = groupTries(cache.findAll({ mutationKey }));
  const mine = entries.find((tries) => tries.some(({ state }) => state.variables === variables));
  const lost = (mine ?? [])
    .filter((one) => lostAnswer([one]) !== undefined)
    .map(({ state }) => (state.variables as Held<TRequest>).request);
  const earlier = entries.flatMap((tries): EarlierEntry[] => {
    const untold = tries.filter(({ mutationId }) => opening.untold.includes(mutationId));
    if (untold.length === 0) return [];
    const open = unsettled(tries);
    const last = open.at(-1)?.state;
    if (last === undefined) {
      // Said only if it was still on its way when this opening began.
      const saved = untold.find(({ state }) => state.status === "success");
      if (saved === undefined) return [];
      const sent = saved.state.variables as object;
      return [{ status: "success", error: null, sent, tries: [] }];
    }
    const pending = open.some(({ state }) => state.status === "pending");
    return [
      {
        status: pending ? "pending" : "error",
        error: lostAnswer(open) ?? (pending ? null : last.error),
        sent: last.variables as object,
        tries: open.map(({ state }) => state.variables as object),
      },
    ];
  });

  return {
    ...own,
    mutate: (request: TRequest) => {
      if (current.current === null) return;
      const held = { request, opening: current.current, sameEntry: options.sameEntry };
      fixSavedUnder(held, queryClient);
      mutate(held);
    },
    /** What this opening's own save sent. */
    request: own.variables?.request,
    earlier,
    /** This opening's own save is another try of one that got no answer. */
    retrying: own.isPending && lost.length > 0,
    /** What this opening sent and got no answer to, in the order sent: each may have been saved. */
    lost,
  };
}
