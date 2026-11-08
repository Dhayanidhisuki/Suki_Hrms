#!/bin/bash
# SUPERSEDED 2026-11-06. A new client database is now built by the migrations alone
# (prisma/migrations/20261105000000_baseline + anything newer): see docs/MIGRATIONS.md.
# This wrapper is kept so old runbooks still work. It refuses a database that is not empty,
# then runs `prisma migrate deploy` and `prisma migrate status`.
#   DATABASE_URL='sqlserver://host:1433;database=NEWDB;user=...;password=...;encrypt=true;trustServerCertificate=true;' \
#     bash scripts/fresh-install/fresh-install.sh
# The SQL files next to this script are the SOURCE of the baseline (scripts/baseline/make-baseline-migration.sh);
# they are not run by this script any more.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${DATABASE_URL:?set DATABASE_URL to the NEW empty database}"
PRISMA=./node_modules/.bin/prisma
NAME=$(printf '%s' "$DATABASE_URL" | sed -n 's/.*[;?]database=\([^;]*\).*/\1/Ip')
[ -n "$NAME" ] || { echo "refusing: cannot read database= from DATABASE_URL"; exit 1; }
case "$NAME" in master|model|msdb|tempdb|suki_hrms) echo "refusing: $NAME is not a new client database"; exit 1;; esac
EMPTY=$(mktemp); cat > "$EMPTY" <<'SQL'
IF EXISTS (SELECT 1 FROM sys.tables) OR EXISTS (SELECT 1 FROM sys.sequences)
  THROW 50000, 'refusing: the database is not empty', 1;
SQL
"$PRISMA" db execute --url "$DATABASE_URL" --file "$EMPTY" >/dev/null; rm -f "$EMPTY"
"$PRISMA" migrate deploy
"$PRISMA" migrate status
echo "DONE: $NAME built. Next: create the superadmin (docs/MIGRATIONS.md)."
