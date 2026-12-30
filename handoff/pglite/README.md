# In-memory database harness

Runs `api/tests/integration` and the golden fixtures on PGlite, an in-memory Postgres, built from the real files in `api/migrations`. It exists so that a builder or reviewer can run the integration suite **without any database address**. It is not part of the product and lives only on this handoff branch.

## Set up, once

From a checkout of the branch you are working on, with `npm ci` already run at the repository root:

```bash
git fetch origin docs/session-handoff-2026-12-30
git worktree add ../fs-handoff origin/docs/session-handoff-2026-12-30
(cd ../fs-handoff/handoff/pglite && npm install)
```

Keeping it in a separate worktree stops these files from being committed to a feature branch by accident.

## Run

Stand in the checkout you want to test:

```bash
../fs-handoff/handoff/pglite/run.sh                                          # whole suite, about 10 minutes
INC=tests/integration/trip.test.ts ../fs-handoff/handoff/pglite/run.sh       # one file; comma-separate for more
../fs-handoff/handoff/pglite/golden.sh                                       # golden fixtures
```

- The suite's expected result is **every test passing except one**: `gap-billing-period-seq-concurrency.test.ts` needs two connections and always fails here.
- The golden run must end `RESULT: 39/39 assertions passed`. The figures 134,000, 15,000 and 7,500 must not move.

## What it cannot prove

PGlite has one connection, so every transaction queues. A test with two people writing at once, a lock, or a deadlock passes here whether the code is right or not. CI's `verify` job on real Postgres is the authority for those, and for every merge.

## How it works

- `neon-shim.mjs` stands in for `@neondatabase/serverless`; `vitest.config.mjs` aliases the real package to it and sets two placeholder addresses that are never dialled.
- `gold/_connect.py` and `gold/bridge.mjs` stand in for the fixture's own connection module; `golden.sh` copies the repository's `golden.py` beside them unchanged.
- `FS_REPO` (the checkout under test) defaults to the git top level of the current directory. `FS_NODE_MODULES` overrides where `vitest` and `@neondatabase/serverless` are found, and `MIGRATIONS_DIR` which migrations are applied (useful for proving a migration is safe on rows that existed before it).
