import { expect, test } from "vitest";
import { ENTRY_NAMES, entryLines } from "./entryNames.js";

const sources = import.meta.glob<string>(["../features/**/*.{ts,tsx}", "!**/*.test.*"], {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The kinds handed on through a hook, a prop or a constant, which the patterns below cannot see named. */
const HANDED_ON = [
  "capital-contribution",
  "partner-payout",
  "loan-payment",
  "settle-vehicle-loan",
  "write-off-due",
];

test("GAP-347: every kind of entry has a name to be told by", () => {
  const kinds = new Set(HANDED_ON);
  for (const source of Object.values(sources)) {
    for (const [, kind] of source.matchAll(/\bentry(?:: \[?|=)"([a-z-]+)"/g)) kinds.add(kind ?? "");
    // `["entry", …]` is how one looks for entries already saved, by what every kind begins with.
    for (const [, kind] of source.matchAll(/mutationKey: \["(?!entry")([a-z-]+)"/g)) {
      kinds.add(kind ?? "");
    }
    for (const kind of HANDED_ON) if (source.includes(`"${kind}"`)) kinds.add(kind);
    // A hook that takes the kind as an argument: the kinds on its call sites.
    for (const [, kind] of source.matchAll(
      /use(?:Loan|Partner)Entry<[^>]*>\(\s*\{[^}]*\},\s*"([a-z-]+)"/g,
    )) {
      kinds.add(kind ?? "");
    }
  }
  expect(kinds.size).toBeGreaterThan(60);
  expect([...kinds].filter((kind) => !(kind in ENTRY_NAMES))).toEqual([]);
  expect(Object.keys(ENTRY_NAMES).filter((kind) => !kinds.has(kind))).toEqual([]);
});

test("counts each kind once, in the order they were saved", () => {
  expect(entryLines(["fuel", "expense", "fuel", "something-new"])).toEqual([
    "Fuel fill (2)",
    "Expense",
    "Other change",
  ]);
});
