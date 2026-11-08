#!/bin/bash
# CI check: the migrations alone must build a complete, empty HRMS database.
#
# Runs on every merge request (job `migrations:empty-db` in .gitlab-ci.yml) and can be
# run by hand against ANY throwaway SQL Server (never a real client database):
#
#   ADMIN_URL='sqlserver://HOST:1433;database=master;user=sa;password=...;encrypt=true;trustServerCertificate=true;' \
#     bash scripts/ci/check-empty-db.sh
#
# It creates a database called hrms_ci_<random>, builds it with `prisma migrate deploy`,
# checks it, and drops it again. It refuses to run if ADMIN_URL does not name `master`.
# What it proves: a new client database can be built from nothing by the migrations,
# and the baseline leaves an existing database alone.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${ADMIN_URL:?set ADMIN_URL to a throwaway SQL Server (database=master)}"
PRISMA=${PRISMA:-"npx --yes prisma@6.19"}
case "$ADMIN_URL" in *database=master*) ;; *) echo "refusing: ADMIN_URL must name database=master"; exit 1;; esac
# Only a throwaway SQL Server: this script creates and DROPS a database on it.
case "$ADMIN_URL" in sqlserver://127.0.0.1:*|sqlserver://localhost:*|sqlserver://mssql:*) ;; *) echo "refusing: ADMIN_URL host must be 127.0.0.1, localhost or the CI service name 'mssql' (this script drops the database it creates)"; exit 1;; esac

fail() { echo "FAIL: $*"; exit 1; }
sql() { printf '%s\n' "$2" > "$TMPSQL"; DATABASE_URL="$1" $PRISMA db execute --url "$1" --file "$TMPSQL" >/dev/null; }
TMPSQL=$(mktemp); DRIFT=$(mktemp)
DBNAME="hrms_ci_$(date +%s)_$RANDOM"
DB_URL=$(printf '%s' "$ADMIN_URL" | sed "s/database=master/database=$DBNAME/I")
cleanup() { rm -f "$TMPSQL" "$DRIFT"; sql "$ADMIN_URL" "IF DB_ID(N'$DBNAME') IS NOT NULL BEGIN ALTER DATABASE [$DBNAME] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$DBNAME]; END" || true; }
trap cleanup EXIT

echo "== 1. lint the migration files"
bad=$(grep -l -E '^[[:space:]]*GO[[:space:]]*\r?$' prisma/migrations/*/migration.sql 2>/dev/null || true)
[ -z "$bad" ] || fail "a bare GO line is sqlcmd syntax, not SQL Server syntax. Remove it from: $bad"
grep -q 'provider = "mssql"' prisma/migrations/migration_lock.toml || fail "prisma/migrations/migration_lock.toml must say provider = \"mssql\" (Prisma's name for SQL Server)"
[ "$(ls -d prisma/migrations/*/ | wc -l)" -ge 1 ] || fail "no migrations found"
for d in prisma/migrations/*/; do [ -f "$d/migration.sql" ] || fail "$d has no migration.sql"; done

echo "== 2. wait for SQL Server"
for i in $(seq 1 60); do sql "$ADMIN_URL" "SELECT 1" 2>/dev/null && break; sleep 3; [ "$i" -lt 60 ] || fail "SQL Server did not answer in 180 s"; done

echo "== 3. create an EMPTY database ($DBNAME)"
sql "$ADMIN_URL" "CREATE DATABASE [$DBNAME] COLLATE SQL_Latin1_General_CP1_CI_AS; ALTER DATABASE [$DBNAME] SET COMPATIBILITY_LEVEL = 150; ALTER DATABASE [$DBNAME] SET RECOVERY SIMPLE;"

echo "== 4. prisma migrate deploy (all migrations, from nothing)"
DATABASE_URL="$DB_URL" $PRISMA migrate deploy || fail "migrate deploy cannot build an empty database. See docs/MIGRATIONS.md"
DATABASE_URL="$DB_URL" $PRISMA migrate status | tee /dev/stderr | grep -q "Database schema is up to date" || fail "migrate status is not clean"

echo "== 5. the result is a complete HRMS database"
sql "$DB_URL" "
IF (SELECT COUNT(*) FROM sys.tables) < 300 THROW 50001, 'fewer than 300 tables', 1;
IF (SELECT COUNT(*) FROM sys.sequences) < 38 THROW 50002, 'fewer than 38 sequences', 1;
IF (SELECT COUNT(*) FROM sys.triggers WHERE parent_class = 1) < 6 THROW 50003, 'fewer than 6 triggers', 1;
IF (SELECT COUNT(*) FROM sys.indexes WHERE has_filter = 1) < 5 THROW 50004, 'fewer than 5 filtered indexes', 1;
IF (SELECT COUNT(*) FROM dbo.Permission) < 94 THROW 50005, 'Permission catalogue is incomplete', 1;" || fail "the built database is incomplete"

echo "== 6. the baseline leaves an existing database alone"
BASE=$(ls -d prisma/migrations/*_baseline | head -1)
sql "$DB_URL" "$(cat "$BASE/migration.sql")" || fail "running the baseline on an existing database must be a no-op, but it failed"
sql "$DB_URL" "IF (SELECT COUNT(*) FROM sys.tables) < 300 THROW 50006, 'tables disappeared', 1;" || fail "baseline damaged an existing database"

echo "== 7. information only: schema.prisma against the migrations"
if DATABASE_URL="$DB_URL" $PRISMA migrate diff --from-url "$DB_URL" --to-schema-datamodel prisma/schema.prisma --exit-code >$DRIFT 2>/dev/null; then
  echo "schema.prisma matches the database"
else
  echo "NOTE: schema.prisma and the migrations disagree ($(wc -l < "$DRIFT") lines of difference). Not a failure yet; see docs/MIGRATIONS.md, section 'schema.prisma is behind the database'."
  [ "${DRIFT_STRICT:-0}" != "1" ] || fail "DRIFT_STRICT=1 and schema.prisma has drifted"
fi
echo "OK: an empty database was built from the migrations alone."
