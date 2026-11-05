#!/bin/bash
# Regenerate scripts/fresh-install/*.sql from a LIVE, up-to-date HRMS database (read-only on it).
# Run inside the app image (or anywhere with node_modules and DATABASE_URL set to the SOURCE):
#   DATABASE_URL='sqlserver://...;database=suki_hrms;...' bash scripts/fresh-install/regenerate-snapshot.sh
# Then review `git diff`, run the install test (docs/FRESH_DATABASE.md), commit.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${DATABASE_URL:?set DATABASE_URL to the source database}"
OUT=scripts/fresh-install
node scripts/fresh-install/regenerate-snapshot.mjs "$OUT"
./node_modules/.bin/prisma migrate diff --from-empty --to-url "$DATABASE_URL" --script > "$OUT/structure.sql"
# Prisma writes the generating DB name nowhere in the script, but keep a header for humans.
{ echo "-- Table structure (tables, columns, PKs, uniques, indexes, FKs, defaults) of the snapshot database."; echo "-- Generated $(date -u +%F) by regenerate-snapshot.sh (prisma migrate diff --from-empty --to-url). Do not edit by hand."; cat "$OUT/structure.sql"; } > "$OUT/structure.sql.tmp"
mv "$OUT/structure.sql.tmp" "$OUT/structure.sql"
wc -l "$OUT"/*.sql "$OUT/applied-migrations.txt"
