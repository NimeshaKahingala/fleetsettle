import type { QueryClient } from "@tanstack/react-query";
import { expect } from "vitest";

/**
 * GAP-239/F-1.12's last acceptance line: after an edit, no screen keeps the
 * old name or number. These are real query keys the screens that show a
 * driver's, customer's or vehicle's name or registration use — the lists,
 * the detail screens, the pickers, Home's cards, the reports and the record
 * pages that name a party — plus `["session"]`, which must be left alone.
 */
export const SCREENS_THAT_SHOW_A_NAME: readonly (readonly unknown[])[] = [
  ["drivers"],
  ["driver", "d1"],
  ["driver", "d1", "balances"],
  ["customers"],
  ["customer", "c1"],
  ["vehicles"],
  ["vehicle", "v1"],
  ["home", "paperwork-warnings"],
  ["home", "deposit-releases"],
  ["daily-lease", "active"],
  ["day-record", "unconfirmed"],
  ["trip", "in-progress"],
  ["reports", "receivables"],
  ["lease", "l1"],
  ["incident", "i1"],
  ["write-off", "customer", "c1"],
  ["payment", "p1"],
  ["expenses"],
  ["advance", "a1"],
  ["adjustment", "x1"],
  ["driver-view", "d1"],
  ["audit-log", "driver", "d1"],
];

export function seedIdentityReads(queryClient: QueryClient): void {
  for (const key of SCREENS_THAT_SHOW_A_NAME) queryClient.setQueryData(key, { seeded: true });
  queryClient.setQueryData(["session"], queryClient.getQueryData(["session"]) ?? { seeded: true });
}

export function expectIdentityReadsInvalidated(queryClient: QueryClient): void {
  for (const key of SCREENS_THAT_SHOW_A_NAME) {
    expect(queryClient.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true);
  }
  expect(queryClient.getQueryState(["session"])?.isInvalidated).toBe(false);
}
