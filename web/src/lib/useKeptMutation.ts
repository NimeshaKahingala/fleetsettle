import {
  useMutation,
  useMutationState,
  useQueryClient,
  type MutationKey,
  type MutationState,
  type UseMutationResult,
} from "@tanstack/react-query";
import { useState } from "react";
import { savedUnder, sendUnder, type SavedUnder } from "./savedUnder.js";

/** GAP-347: who tapped, and for which business, by what was sent. */
const tappedBy = new WeakMap<object, SavedUnder>();

type Shown = "variables" | "context" | "error" | "isPending" | "isSuccess" | "isError";

export type KeptMutation<TData, TVariables, TContext> = Pick<
  UseMutationResult<TData, Error, TVariables, TContext>,
  Shown | "mutate"
>;

/**
 * A mutation outlives the screen that sent it: leaving and coming back leaves
 * the write running, or queued while offline, behind a component that knows
 * nothing of it. This is `useMutation`, except that on mounting it takes up a
 * write with the same key that is still unanswered and reports it as its own
 * until `mutate` is called again (M-50).
 *
 * The original `onSuccess`/`onError` still run, so they must do their work
 * through the query cache and not only through component state.
 */
export function useKeptMutation<TData, TVariables extends object, TContext>(options: {
  mutationKey: MutationKey;
  mutationFn: (variables: TVariables) => Promise<TData>;
  onMutate: (variables: TVariables) => TContext;
  onSuccess: (data: TData) => Promise<void>;
  onError: () => void;
}): KeptMutation<TData, TVariables, TContext> {
  const queryClient = useQueryClient();
  const cache = queryClient.getMutationCache();
  const [keptId] = useState(
    () =>
      cache.find({ mutationKey: options.mutationKey, exact: true, status: "pending" })?.mutationId,
  );
  const [kept] = useMutationState({
    filters: { predicate: (mutation) => mutation.mutationId === keptId },
    select: (mutation) => mutation.state as MutationState<TData, Error, TVariables, TContext>,
  });
  // The library publishes the context a moment after `isPending`, long enough
  // for one frame to be painted without it.
  const [sent, setSent] = useState<TContext | undefined>(undefined);
  const own = useMutation<TData, Error, TVariables, TContext>({
    ...options,
    mutationFn: (variables) =>
      sendUnder(tappedBy.get(variables) ?? savedUnder(queryClient), queryClient, () =>
        options.mutationFn(variables),
      ),
    onMutate: (variables) => {
      tappedBy.set(variables, savedUnder(queryClient));
      const context = options.onMutate(variables);
      setSent(context);
      return context;
    },
    // Kept for the session: one taken up here has no observer of its own, and
    // being collected after five minutes would lose its error and its context.
    gcTime: Infinity,
  });

  if (kept === undefined || !own.isIdle) return { ...own, context: sent };
  const taken: KeptMutation<TData, TVariables, TContext> = {
    mutate: own.mutate,
    variables: kept.variables,
    context: kept.context,
    error: kept.error,
    isPending: kept.status === "pending",
    isSuccess: kept.status === "success",
    isError: kept.status === "error",
  };
  return taken;
}
