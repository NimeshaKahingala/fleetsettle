import { asBusinessDate, type BusinessDate } from "@fleetsettle/shared";

/**
 * GAP-256/257: how a route reads its search, for every `validateSearch`.
 *
 * The router lays what `validateSearch` returns over the search as typed. A
 * key that is left out is therefore not dropped: its raw text reaches the
 * screen, and from there an API request. So both readers name every key they
 * are asked for, with `undefined` where there is nothing usable, and the
 * screen falls back to its own default.
 */

function readDate(raw: unknown): BusinessDate | undefined {
  if (typeof raw !== "string") return undefined;
  try {
    return asBusinessDate(raw);
  } catch {
    return undefined;
  }
}

/** Real calendar dates only: `2026-13-45` is as good as absent. */
export function addressDates<K extends string>(
  search: Record<string, unknown>,
  ...keys: K[]
): Partial<Record<K, BusinessDate | undefined>> {
  const dates: Partial<Record<K, BusinessDate | undefined>> = {};
  for (const key of keys) dates[key] = readDate(search[key]);
  return dates;
}

/**
 * An empty id counts as absent. Anything else is kept, never defaulted, so
 * the person is told the record is not there instead of being shown another
 * one. A value that is not text (`?periodId=5` is a number) is the one case
 * left out on purpose: it stays in the search as typed, for `hasUnusableId`
 * to refuse before a screen mounts.
 */
export function addressIds<K extends string>(
  search: Record<string, unknown>,
  ...keys: K[]
): Partial<Record<K, string | undefined>> {
  const ids: Partial<Record<K, string | undefined>> = {};
  for (const key of keys) {
    const raw = search[key];
    if (raw === undefined || raw === null || raw === "") ids[key] = undefined;
    else if (typeof raw === "string") ids[key] = raw;
  }
  return ids;
}

/** One of a few whole numbers a control offers; anything else is as good as absent. The router reads `?months=12` as a number. */
export function addressChoice<K extends string, C extends number>(
  search: Record<string, unknown>,
  key: K,
  choices: readonly C[],
): Partial<Record<K, C | undefined>> {
  const chosen: Partial<Record<K, C | undefined>> = {};
  chosen[key] = choices.find((choice) => choice === search[key]);
  return chosen;
}
