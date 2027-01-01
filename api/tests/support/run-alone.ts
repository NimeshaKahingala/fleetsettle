/**
 * The integration files that must have the database to themselves (GAP-363).
 *
 * With `TEST_PARALLEL=1` four files share one database. Most can: each makes
 * its own business and reads only that. These cannot, for one of three reasons.
 *
 * - **The nightly job.** It works on every business in the database, as it
 *   must. Run beside another file it makes cards, rents and releases in that
 *   file's business, halfway through that file's test.
 * - **The schema.** A rule is dropped and put back. The lock that takes can
 *   deadlock with another file's transaction, and Postgres then ends one.
 * - **A count of everything.** The test is about the whole table.
 *
 * `vitest.config.ts` runs each of these alone, first, and then all the others.
 * `run-alone.test.ts` fails when a file that plainly belongs here is missing.
 */
export const RUN_ALONE: readonly { file: string; why: string }[] = [
  {
    file: "scheduled.test.ts",
    why: "nightly job: all four of its parts, with a fixed date as today",
  },
  {
    file: "day-cards-after-month-one.test.ts",
    why: "nightly job: generateDayCards, for a run of nights in late 2025",
  },
  {
    file: "day-cards-when-something-fails.test.ts",
    why: "nightly job: generateDayCards, with another write in the middle of it",
  },
  {
    file: "lease-cancel.test.ts",
    why: "nightly job: generateDayCards",
  },
  {
    file: "lease-overlap.test.ts",
    why: "nightly job: generateDayCards. Schema: a trigger on lease is switched off and on",
  },
  {
    file: "vehicle-archive-guard.test.ts",
    why: "nightly job: generateDayCards and releaseAllExpiredHolds",
  },
  {
    file: "dailyLease.test.ts",
    why: "nightly job: releaseAllExpiredHolds, which cancels every business's expired holds",
  },
  {
    file: "trip-and-hold-on-one-day.test.ts",
    why: "nightly job: generateDayCards and releaseAllExpiredHolds",
  },
  {
    file: "advance-trip-tenancy.test.ts",
    why: "schema: a foreign key between advance and trip is dropped and added back",
  },
  {
    file: "admin.test.ts",
    why: "a count of everything: INV-40, the last platform admin; session.test.ts makes one too",
  },
];

/** Vitest sorts group numbers as text, where 10 comes before 2. Four digits each, and both orders agree. */
const FIRST_GROUP = 1000;

/**
 * The integration suite as Vitest projects: each file in `alone` in a group of
 * its own, in this order, then one group with all the others. Groups run one
 * after another, and a failed test does not stop the next.
 */
export function inGroups(all: string, alone: readonly string[]) {
  return [
    ...alone.map((file, i) => ({
      name: `integration-alone-${String(i + 1)}`,
      include: [file],
      exclude: [] as string[],
      sequence: { groupOrder: FIRST_GROUP + i },
    })),
    {
      name: "integration-together",
      include: [all],
      exclude: [...alone],
      sequence: { groupOrder: FIRST_GROUP + alone.length },
    },
  ];
}
