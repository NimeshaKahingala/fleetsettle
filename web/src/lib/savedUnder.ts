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

/**
 * GAP-364 (b): a held entry goes to the business it was saved under, though
 * another tab may have changed the selection since. The API client reads the
 * business before it waits for anything, so this covers what `send` asks for
 * straight away; `sameBusiness` is for anything after an `await`.
 */
export function sendUnder<T>(
  by: SavedUnder,
  queryClient: QueryClient,
  send: () => Promise<T>,
): Promise<T> {
  // Signing out empties the queue, so this is not how it is kept from the next
  // person. It is here because sending as somebody else must never happen.
  const now = queryClient.getQueryData<SessionResponse>(["session"])?.userId;
  if (by.userId !== null && now !== undefined && now !== by.userId) {
    return Promise.reject(new Error("Somebody else has signed in since."));
  }
  return whileFor(by.businessId, send);
}
