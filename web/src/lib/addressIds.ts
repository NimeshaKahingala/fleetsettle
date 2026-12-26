/**
 * GAP-257: a record id as it may appear in an address — letters, digits, `-`
 * and `_`, nothing else. None of those can end a path segment, climb out of
 * one, or start another parameter, so an id that passes always asks for the
 * record it names and never for a different endpoint.
 *
 * Wider than a UUID on purpose: whether an id is a real one is the server's
 * answer (400 or 404), and it already gives it. This decides only whether the
 * text is safe to put into a request at all.
 */
const PLAIN_ID = /^[A-Za-z0-9_-]+$/;

/**
 * True when an address carries an id that must not reach a request. Every
 * route param in this app is a record id. In the search only the `…Id` keys
 * are; an empty one counts as left out, which is how the routes read it.
 */
export function hasUnusableId(
  params: Record<string, unknown>,
  search: Record<string, unknown>,
): boolean {
  const searchIds = Object.entries(search)
    .filter(([key, value]) => key.endsWith("Id") && value !== undefined && value !== "")
    .map(([, value]) => value);
  return [...Object.values(params), ...searchIds].some(
    (id) => typeof id !== "string" || !PLAIN_ID.test(id),
  );
}
