import { defineConfig } from "vitest/config";
import { inGroups, RUN_ALONE } from "./tests/support/run-alone.js";

// IG §8.1's "two Vitest projects": unit needs no database and belongs in the
// plain `npm run check` gate; integration drives the real Hono app against a
// real Neon branch and only runs where one has been provisioned — locally
// against .dev.vars, or in CI against a per-PR ephemeral branch.

// Opt-in, TEST_PARALLEL=1: every integration file opens its own `Pool`
// (support/client.ts's `writer()`, pg's own default max: 10 connections)
// held open until its own `afterAll` — past ~14 concurrent files that
// exceeds a Neon branch's connection limit and queued queries start timing
// out at 20s (P7's own discovery, at 17 files, against the shared branch
// every session before this one also used). Uncapped `fileParallelism`
// could hit the identical wall on *any* branch, personal or shared — 4
// concurrent files stays comfortably under that ceiling while still being a
// real wall-clock win over one at a time.
// Only turn this on against a branch dedicated to it (CI's per-pull-request
// one, which sets it, or a fresh TEST_DATABASE_URL that no other session also
// points at) — otherwise this just relocates the same contention, it doesn't
// remove it.
const parallel = process.env["TEST_PARALLEL"] === "1";

const integration = {
  // Round-trips a real Neon branch (IG §8.1) — slower than the
  // default 5s, and worth it: this schema's correctness is largely
  // its constraints, and a mock has none of them.
  testTimeout: 20_000,
  // A hook's work is clean-up: one round trip for everything a file made
  // (`TestContext.cleanup()`), then closing the connection. Sent one at a
  // time, the longest clean-up of any file took at most about 10s beside the
  // database, so a minute is reached only by something stuck. Set
  // here once; a file that needs its own number has clean-up that waits for
  // each answer, and that is what to fix (GAP-391).
  hookTimeout: 60_000,
};
const ALL = "tests/integration/**/*.test.ts";
const alone = RUN_ALONE.map(({ file }) => `tests/integration/${file}`);

export default defineConfig({
  test: {
    // "No test files found" is checked against the root config even when
    // running a single --project, so this has to be set here too, not just
    // on the "unit" project below — nothing exists in src/**/*.test.ts
    // before domain/ does (P3).
    passWithNoTests: true,
    // `fileParallelism`/`maxWorkers` are root-only options (Vitest rejects
    // them inside a project's own `test` block) — set globally rather than
    // only for "integration", the project that actually needs bounding.
    // "unit" (small, DB-free files) pays a negligible share of
    // either setting, parallel or not.
    fileParallelism: parallel,
    // `maxWorkers`, not `poolOptions.threads`: Vitest 3 runs files in forks,
    // so a limit on threads did nothing and the number of files at once was
    // the machine's CPUs less one — one, on a two-CPU runner. The wait here
    // is the network's, not the CPU's, so four are worth it on any machine.
    ...(parallel ? { minWorkers: 1, maxWorkers: 4 } : {}),
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.ts", "tests/support/**/*.test.ts"],
        },
      },
      // One file at a time needs no order, so it stays one project. Four at a
      // time puts each file that needs the database to itself in a group of
      // its own. They go first, while the database is empty: the nightly
      // job's tests work through every business in it. The others are "all but
      // those", so no file can fall between the two.
      ...(parallel
        ? inGroups(ALL, alone).map((group) => ({ test: { ...integration, ...group } }))
        : [{ test: { ...integration, name: "integration", include: [ALL] } }]),
    ],
  },
});
