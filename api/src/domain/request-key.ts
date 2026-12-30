import { isRequestKeyTakenViolation } from "../db/pg-error.js";
import { RequestKeyReusedError } from "../errors/app-error.js";

/** What must hold before a first save. Never asked of a repeat: the first save, or the time since, may have changed the answer. */
export type SaveChecks = () => Promise<void>;

export const noChecks: SaveChecks = () => Promise.resolve();

/**
 * GAP-274, GAP-279, GAP-288: saves one entry once, however many times it is
 * sent (DM §10.2).
 *
 * The unique index on `request_key` is the guard. The first lookup answers an
 * ordinary repeat before anything can refuse it: the first save may itself
 * have used up the limit it would now be measured against, and the month may
 * have closed or the party been archived since. The second lookup is for a
 * repeat sent before the first had finished: whatever refused it — the index,
 * a limit, a trigger — the first entry has been saved by then, and is the
 * answer. `save` has already rolled back when it runs.
 *
 * `findSaved` throws `RequestKeyReusedError` when the entry it finds is not
 * the one asked for (`assertSameEntry`). When it finds nothing and the index
 * still refused, another kind of entry in the same table has the key.
 */
export async function saveOnce<T>(
  requestKey: string | undefined,
  findSaved: (requestKey: string) => Promise<T | undefined>,
  save: () => Promise<T>,
): Promise<T> {
  if (requestKey === undefined) return save();

  const saved = await findSaved(requestKey);
  if (saved !== undefined) return saved;
  try {
    return await save();
  } catch (err) {
    const savedMeanwhile = await findSaved(requestKey);
    if (savedMeanwhile !== undefined) return savedMeanwhile;
    if (isRequestKeyTakenViolation(err)) throw new RequestKeyReusedError();
    throw err;
  }
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** An id is the same id in capitals; the database gives it back in small letters. */
const plain = (value: unknown): unknown =>
  typeof value === "string" && UUID.test(value) ? value.toLowerCase() : (value ?? null);

/**
 * Refuses a repeat of an entry that no longer counts, or that differs from it
 * in any detail listed in `asked`: answering either as saved would report
 * figures the record does not hold. A detail given as `undefined` was left
 * out of the request, so the record must not have one either.
 *
 * Every comparison goes through here, each detail under its own name: the
 * integration suite reads the names off this call and fails for any that it
 * has no changed repeat for (`idempotency-details.test.ts`).
 */
export function assertSameEntry<T extends { voidedAt: string | null }>(
  saved: T,
  asked: { [K in keyof T]?: T[K] | undefined },
): void {
  if (saved.voidedAt !== null) throw RequestKeyReusedError.sinceCancelled();
  for (const detail of Object.keys(asked) as (keyof T)[]) {
    if (plain(saved[detail]) !== plain(asked[detail])) throw new RequestKeyReusedError();
  }
}
