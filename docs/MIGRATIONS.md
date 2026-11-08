# Database migrations (read this before adding one)

Written 2026-11-06. Replaces the "do not use migrate deploy" advice in
`docs/FRESH_DATABASE.md`.

## The rule

**The migrations in `prisma/migrations/` must build a complete database from an
empty one, with `prisma migrate deploy`, every time.** CI checks this on every
merge request (job `migrations:empty-db`, script `scripts/ci/check-empty-db.sh`).
If it is red, your migration is broken. Fix it before merging.

## What changed on 2026-11-06

Before, the history could not build an empty database (see section 7 of
`servers/202-acehrms.md` in ops-runbooks): the first migration has a `GO` line,
the baseline only had 34 of the tables, later migrations drop constraints that
never existed, and 109 of 196 migrations failed on an empty database. It worked
only because every live database was built by hand and the migrations were
applied with `scripts/apply-migration.mjs`, which strips `GO` and runs the file
statement by statement.

Now:

- `prisma/migrations/20261105000000_baseline/` is ONE migration that builds the
  whole database as it was on 2026-11-05 (tables, 38 sequences, 5 filtered
  indexes, 6 triggers, the 94-row `Permission` catalogue). It is built from
  `scripts/fresh-install/*.sql` by `scripts/baseline/make-baseline-migration.sh`.
- The 195 old migrations moved, unchanged, to `prisma/migrations-archive/`.
  Prisma ignores that folder. Never run them. They are history only.
- Anything newer than the baseline stays in `prisma/migrations/` as before
  (today: `20261105100000_grade_designation_mapping`).

## New client database

1. Create an empty database (collation `SQL_Latin1_General_CP1_CI_AS`,
   compatibility level 150, SIMPLE) and a login that is `db_owner` on it.
2. Run, with `DATABASE_URL` pointing at the new database:

       npx prisma migrate deploy

   It takes a few seconds. `npx prisma migrate status` must then say
   "Database schema is up to date".
3. Create the first company and admin (`scripts/seed-kun-admin.mjs`, see
   `.env.example`).

No script, no clone of another client, no `fresh-install.sh`.

## Existing databases (suki_hrms, kun_hrms, hrmsdemo, acehrms, neo-heights)

They already contain everything the baseline would create. Tell Prisma so, once
per database, BEFORE the first `migrate deploy` with this code:

    npx prisma migrate resolve --applied 20261105000000_baseline

Safety net: the first line of the baseline checks for the `Employee` table and
skips the whole file when it exists, so even if nobody runs the command above,
`migrate deploy` changes nothing and just records the baseline. Do both anyway.

The old migration rows stay in `_prisma_migrations`. That is fine:
`migrate deploy` does not mind applied migrations that are no longer on disk.
(`migrate status` may list them as "not found locally". That is expected.)

Check before and after, on each database:

    npx prisma migrate status
    -- and in SQL:  SELECT COUNT(*) FROM _prisma_migrations;   -- grows by 1

Take a backup before the first run on any live database.

## Writing a new migration

- Create it with a timestamp name later than the baseline, for example
  `20261110090000_add_x`, one folder, one `migration.sql`.
- **No `GO` lines.** `GO` is a sqlcmd word, not SQL Server. CI fails on it.
- A trigger or a statement that must be first in its batch goes inside
  `EXEC(N'...')`.
- Make it safe to run twice where you can (`IF OBJECT_ID(...) IS NULL ...`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes ...)`), as the grade mapping
  migration does.
- Dropping a column or table, changing a type or rewriting rows: put
  `-- DESTRUCTIVE` or `-- DATA REWRITE` on the FIRST line and say what is lost.
- **Never edit a migration after it has been applied anywhere.** Add a new one.
- Test it before you push:

      ADMIN_URL='sqlserver://127.0.0.1:1433;database=master;user=sa;password=...;encrypt=true;trustServerCertificate=true;' \
        bash scripts/ci/check-empty-db.sh

  You need a throwaway SQL Server, for example
  `docker run -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD=... -p 127.0.0.1:1433:1433 mcr.microsoft.com/mssql/server:2019-latest`.
  The script refuses any host except localhost and the CI service.
- Apply to a real database with `npx prisma migrate deploy` (the Ostia/Forge
  task `prisma:migrate-deploy`). `scripts/apply-migration.mjs` splits on `;` and
  cannot handle triggers; do not use it for new work.

## Rolling back the baseline change

The baseline change touches no live database by itself. To undo it in git,
revert the merge commit: the 195 folders return to `prisma/migrations/` and the
baseline folder goes. Databases that had the baseline recorded keep one extra
row in `_prisma_migrations`; delete it only if you are sure
(`DELETE FROM _prisma_migrations WHERE migration_name = '20261105000000_baseline'`),
because with the old folders back it is simply an unknown extra row and harms
nothing.

If a baseline run on a NEW database fails half way, nothing is left behind (it
is one transaction). Run
`npx prisma migrate resolve --rolled-back 20261105000000_baseline` and deploy
again.

## schema.prisma is behind the database

`prisma/schema.prisma` does not describe the live database exactly (columns,
tables and indexes were added by hand). `prisma migrate diff` between a database
built from the migrations and `schema.prisma` still shows a difference; CI prints
its size but does not fail on it. Until the schema file is brought up to date
(`npx prisma db pull` on a copy, review, commit), do not use `prisma migrate dev`
to generate migrations: it would try to "fix" the difference. Write the SQL by
hand, as today. Set `DRIFT_STRICT=1` in the CI job when the schema file is clean.
