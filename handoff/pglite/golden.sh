#!/usr/bin/env bash
# Run the golden fixtures (docs/engineering/fixtures/golden.py) on the in-memory database.
# Expect "39 of 39" with 134,000 / 15,000 / 7,500 unchanged.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
# The checkout under test is the one you are standing in, not the one this script lives in.
export FS_REPO="${FS_REPO:-$(git rev-parse --show-toplevel)}"
[ -d "$HERE/node_modules/@electric-sql/pglite" ] || { echo "run: (cd $HERE && npm install) first" >&2; exit 2; }
# golden.py is the repository's own file, unchanged; only its _connect module is replaced.
cp "$FS_REPO/docs/engineering/fixtures/golden.py" "$HERE/gold/golden.py"
exec python3 "$HERE/gold/golden.py" "${MIGRATIONS_DIR:-$FS_REPO/api/migrations}"
