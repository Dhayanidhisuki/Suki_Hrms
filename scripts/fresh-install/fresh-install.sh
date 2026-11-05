#!/bin/bash
# Build a NEW, EMPTY HRMS database for a new client. See docs/FRESH_DATABASE.md.
#
# WHY THIS EXISTS: `prisma migrate deploy` CANNOT build this schema from an empty
# database. The migration history was never replayable (000001 contains a bare
# `GO`; 000002 drops constraints the baseline never created; ~100 of 194
# migrations fail on an empty database). Do not edit those migrations - they are
# recorded as applied on the live databases. This script builds the database from
# a checked-in snapshot of the live structure instead, records the migrations as
# already applied, and then lets `prisma migrate deploy` apply anything newer.
#
# Usage (inside the app image or anywhere with node_modules + this repo):
#   DATABASE_URL='sqlserver://host:1433;database=NEWDB;user=...;password=...;encrypt=true;trustServerCertificate=true;' \
#     bash scripts/fresh-install/fresh-install.sh
# The database must already exist (collation SQL_Latin1_General_CP1_CI_AS, compat 150)
# and be completely EMPTY; the script refuses otherwise. Creates NO company, user or
# other data - only the structure, the sequences, the triggers and the Permission
# catalogue. Create the superadmin afterwards (see docs/FRESH_DATABASE.md).
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${DATABASE_URL:?set DATABASE_URL to the NEW empty database}"
D=scripts/fresh-install
PRISMA=./node_modules/.bin/prisma
NAME=$(printf '%s' "$DATABASE_URL" | sed -n 's/.*[;?]database=\([^;]*\).*/\1/Ip')
[ -n "$NAME" ] || { echo "refusing: cannot read database= from DATABASE_URL"; exit 1; }
case "$NAME" in master|model|msdb|tempdb|suki_hrms) echo "refusing: $NAME is not a new client database"; exit 1;; esac

exec_sql() { "$PRISMA" db execute --url "$DATABASE_URL" --file "$1" >/dev/null; }

echo "== 0. refuse unless $NAME is empty"
EMPTY=$(mktemp); cat > "$EMPTY" <<'SQL'
IF EXISTS (SELECT 1 FROM sys.tables) OR EXISTS (SELECT 1 FROM sys.sequences)
  THROW 50000, 'refusing: the database is not empty', 1;
SQL
exec_sql "$EMPTY"; rm -f "$EMPTY"
echo "== 1. sequences";             exec_sql $D/sequences.sql
echo "== 2. structure (one transaction)"; exec_sql $D/structure.sql
echo "== 3. filtered indexes";      exec_sql $D/filtered-indexes.sql
echo "== 4. triggers";              exec_sql $D/triggers.sql
echo "== 5. Permission catalogue";  exec_sql $D/permissions.sql
echo "== 6. record migrations the snapshot already contains"
n=0; skipped=0
while read -r m; do
  [ -n "$m" ] || continue
  if [ -f "prisma/migrations/$m/migration.sql" ]; then "$PRISMA" migrate resolve --applied "$m" >/dev/null && n=$((n+1)); else skipped=$((skipped+1)); echo "   (not in this branch, skipped: $m)"; fi
done < $D/applied-migrations.txt
echo "   recorded $n, skipped $skipped"
echo "== 7. apply any migration newer than the snapshot"
"$PRISMA" migrate deploy
echo "== 8. status"
"$PRISMA" migrate status
echo "DONE: $NAME built. Next: create the superadmin (docs/FRESH_DATABASE.md)."
