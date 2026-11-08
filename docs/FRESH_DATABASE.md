# Building a database for a new client

> **Superseded on 2026-11-06 by `docs/MIGRATIONS.md`.** The repository now has a
> baseline migration, so a new client database is built with `npx prisma migrate deploy`
> and nothing else. This page is kept as the record of why the old route existed. The
> `scripts/fresh-install/` SQL files are still the source the baseline is built from.


Written 2026-11-05 after testing `prisma migrate deploy` against a brand-new empty
SQL Server database.

## The short answer

**Do not build a new client database with `prisma migrate deploy`.** It fails on the
second migration and the history cannot be replayed from empty. Use
`scripts/fresh-install/fresh-install.sh` instead.

`prisma migrate deploy` is still the right command for an EXISTING database
(Suki, Kun, Demo, ACE). Nothing here changes how they are deployed.

## Why migrate deploy fails from empty

Tested on SQL Server 2019 with an empty database, collation
`SQL_Latin1_General_CP1_CI_AS`, compat 150, SIMPLE.

- `000001_employee_master_redesign` fails: `Incorrect syntax near 'GO'` (line 50).
  Removing the `GO` is not enough: the next statement uses a column added in the
  statement before it, which only works in a separate batch.
- Applying every migration in order with `sqlcmd` (GO-aware, continuing after
  errors) fails in **106 of 194** migrations. `000002` drops constraints the
  baseline (`000000000000_baseline`, 2026-08-29) never created, and most later
  failures follow from that.
- `schema.prisma` alone is not enough either: the live databases have tables and
  columns the schema file lacks (for example `CandidateFollowUp`, `ExpenseReimbursement`,
  `EmployeeKraCycle`), plus 38 sequences, 6 triggers and 5 filtered indexes that
  Prisma cannot express, and the 94-row `Permission` catalogue.

Do **not** edit the old migrations to "fix" this. They are recorded as applied on
the live databases, and `20260916192131_add-recruitment-module` is destructive
(see its `DO_NOT_APPLY.md`).

## How a new database is built

`scripts/fresh-install/` holds a snapshot of the live structure:

| File | Content |
|---|---|
| `sequences.sql` | 38 sequences (restart at their original start value) |
| `structure.sql` | tables, columns, keys, indexes, foreign keys, defaults (one transaction) |
| `filtered-indexes.sql` | the 5 filtered indexes |
| `triggers.sql` | the 6 overlap-guard triggers |
| `permissions.sql` | the global `Permission` catalogue (not tenant data) |
| `applied-migrations.txt` | migrations the snapshot already contains |
| `fresh-install.sh` | runs the above, records the migrations, runs `migrate deploy` and `migrate status` |
| `regenerate-snapshot.sh/.mjs` | rebuilds the snapshot from a live database (read-only) |

Steps:

1. Create an empty database: collation `SQL_Latin1_General_CP1_CI_AS`, compat 150,
   SIMPLE, and an app login that is `db_owner` on it.
2. Run, inside the app image (or any checkout with `npm ci` done):

   ```
   DATABASE_URL='sqlserver://HOST:1433;database=NEWDB;user=...;password=...;encrypt=true;trustServerCertificate=true;' \
     bash scripts/fresh-install/fresh-install.sh
   ```

   The script refuses unless the database is completely empty. It ends with
   `prisma migrate status`: "Database schema is up to date".
3. Create the superadmin and the company in the app (no data is copied).

## Keeping the snapshot current

The snapshot is a picture of `suki_hrms` on **2026-11-05**. Migrations added to the
repo after that are not in it; `fresh-install.sh` applies them with
`migrate deploy`, so a new database is always at the current head.

Regenerate the snapshot (read-only on the source) when many migrations have
accumulated, or when a migration is not safe to apply on top of the old snapshot:

```
DATABASE_URL=<live suki_hrms> bash scripts/fresh-install/regenerate-snapshot.sh
```

then review `git diff`, rebuild a throwaway database with `fresh-install.sh`, and commit.

Two migrations were recorded on the live `suki_hrms` on 2026-11-04/05 that were
not on `main` when the snapshot was taken: `20261104100000_recruitment_flow_redesign`
and `20261105100000_offer_letter_unit`. Their effects are in the snapshot structure.
The installer skips them while the folders are missing. **When they reach `main`,
databases built earlier need**
`prisma migrate resolve --applied <name>` for each, before the next `migrate deploy`.
Databases built after they land need nothing.
