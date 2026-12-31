import type { SessionResponse } from "@fleetsettle/shared/schemas";
import type { QueryClient } from "@tanstack/react-query";
import { getSelectedBusinessId } from "./storage.js";

/** Who saved an entry, and for which business, read when Save is tapped (GAP-347). */
export interface SavedUnder {
  userId: string | null;
  businessId: string | null;
  businessName: string | null;
}

export function savedUnder(queryClient: QueryClient): SavedUnder {
  const session = queryClient.getQueryData<SessionResponse>(["session"]);
  const businesses = session?.businesses ?? [];
  const businessId =
    getSelectedBusinessId() ??
    (businesses.length === 1 ? (businesses[0]?.businessId ?? null) : null);
  return {
    userId: session?.userId ?? null,
    businessId,
    businessName: businesses.find((one) => one.businessId === businessId)?.name ?? null,
  };
}

const under = new WeakMap<object, SavedUnder>();

/** Fixes whose entry it is, at the tap. `sent` is what is handed to `mutate`: one object per save, whatever the kind. */
export const fixSavedUnder = (sent: object, queryClient: QueryClient): void => {
  under.set(sent, savedUnder(queryClient));
};
export const savedUnderOf = (sent: unknown): SavedUnder | undefined => under.get(sent as object);

/** `undefined`: nothing is being sent for a particular business. */
let sendingFor: string | null | undefined;

/** Which business a request is for: the one its entry was saved under, else the one selected now. */
export const businessIdToSend = (): string | null =>
  sendingFor === undefined ? getSelectedBusinessId() : sendingFor;

function whileFor<T>(businessId: string | null | undefined, send: () => T): T {
  const before = sendingFor;
  sendingFor = businessId;
  try {
    return send();
  } finally {
    sendingFor = before;
  }
}

/**
 * For an entry that is two requests: called before the first is awaited, it
 * gives what the second is sent with, so that both go to one business.
 */
export function sameBusiness(): <T>(send: () => T) => T {
  const businessId = sendingFor;
  return (send) => whileFor(businessId, send);
}

/** Held back in `sendUnder` though the library counts it as sent. */
const heldBack = new WeakSet<object>();
export const isHeldBack = (sent: unknown): boolean => heldBack.has(sent as object);

/** Whose signed-in session this is, once it has been read. */
function sessionRead(queryClient: QueryClient): Promise<void> {
  return new Promise((resolve) => {
    const cache = queryClient.getQueryCache();
    const stop = cache.subscribe(() => {
      if (queryClient.getQueryData(["session"]) === undefined) return;
      stop();
      resolve();
    });
  });
}

const refuse = (why: string) => Promise.reject(new Error(why));

/**
 * GAP-364 (b): a held entry goes to the business it was saved under, though
 * another tab may have changed the selection since. The API client reads the
 * business before it waits for anything, so this covers what `send` asks for
 * straight away; `sameBusiness` is for anything after an `await`.
 *
 * Signing out empties the queue, which is what keeps an entry from the next
 * person. Comparing the two is for a session that changes without that: if it
 * has not been read, nothing is sent until it has.
 */
function sendUnder<T>(
  by: SavedUnder,
  queryClient: QueryClient,
  send: () => Promise<T>,
): Promise<T> | "unread" {
  const now = queryClient.getQueryData<SessionResponse>(["session"])?.userId;
  if (by.userId !== null && now === undefined) return "unread";
  if (by.userId !== null && now !== by.userId) return refuse("Somebody else has signed in since.");
  return whileFor(by.businessId, send);
}

/** Sends what was saved, for the person and the business it was saved under (`fixSavedUnder`). */
export function sendSaved<T>(
  sent: object,
  queryClient: QueryClient,
  send: () => Promise<T>,
): Promise<T> {
  const by = savedUnderOf(sent) ?? savedUnder(queryClient);
  const sending = sendUnder(by, queryClient, send);
  if (sending !== "unread") return sending;
  heldBack.add(sent);
  return sessionRead(queryClient).then(() => {
    heldBack.delete(sent);
    // Discarded meanwhile: the person signed out, or changed business.
    const kept = queryClient
      .getMutationCache()
      .getAll()
      .some(({ state }) => state.variables === sent);
    return kept ? sendSaved(sent, queryClient, send) : refuse("Discarded before it was sent.");
  });
}

/** Whose answer is being acted on. */
let answered: SavedUnder | undefined;

/** Acts on the answer to `sent`. What it sends on for that entry goes the same way (`sendForEntry`). */
export function whileAnswered(sent: object, act: () => void): void {
  answered = savedUnderOf(sent);
  try {
    act();
  } finally {
    answered = undefined;
  }
}

/**
 * For a photo, which follows its record: gives what it, and any later try of
 * it, is sent with. Its owner is the entry whose answer is being acted on, or
 * else whoever is signed in now.
 */
export function sendForEntry(queryClient: QueryClient): <T>(send: () => Promise<T>) => Promise<T> {
  const by = answered ?? savedUnder(queryClient);
  const attempt = <T>(send: () => Promise<T>): Promise<T> => {
    const sending = sendUnder(by, queryClient, send);
    return sending === "unread" ? sessionRead(queryClient).then(() => attempt(send)) : sending;
  };
  return attempt;
}
