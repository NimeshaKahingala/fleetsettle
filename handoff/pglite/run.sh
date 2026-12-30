#!/usr/bin/env bash
# Run api integration tests on an in-memory Postgres (PGlite) built from api/migrations.
#   handoff/pglite/run.sh                         the whole suite
#   INC=tests/integration/trip.test.ts handoff/pglite/run.sh     one file (comma-separated for more)
# First time: (cd handoff/pglite && npm install)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# The checkout under test is the one you are standing in, not the one this script lives in.
export FS_REPO="${FS_REPO:-$(git rev-parse --show-toplevel)}"
[ -d "$HERE/node_modules/@electric-sql/pglite" ] || { echo "run: (cd $HERE && npm install) first" >&2; exit 2; }
cd "$FS_REPO/api"
exec npx vitest run --config "$HERE/vitest.config.mjs" --maxWorkers=3 "$@"
