# Deploying Suki HRMS with Forge and Ostia

Written 2026-11-06. One code base runs once per client (Suki, Kun, Demo, ACE,
Neo Heights). Forge sets up the server, database, address, monitoring and
access. The pipeline in `.gitlab-ci.yml` builds the image and moves the
`:latest` tag of ONE client's registry path (`DEPLOY_TARGET`). A person starts
every database migration. Nothing migrates on container start.

This is the hand-in block from `ops-runbooks/ci-cd/forge-ready-checklist.md`
section 9, filled in for HRMS.

```
App name / client:        Suki HRMS (one stack per client)
Repository + default branch: git.sukierp.com/RoshiniV/suki_hrms , main
                          (ACE and Neo Heights deploy from the `ace` branch)
Public address wanted:    (set by the requester, under our domains)
Services:
  web | Dockerfile (default target "runner") | Dockerfile | . | image's own (next start -p 3000 -H 0.0.0.0) | 3000
Health URL (200, no login): /login
Database:                 SQL Server (own database per client), Prisma ORM
Tasks:                    see the table below
.env keys:                .env.example (secrets marked [SECRET], notes inline)
Sidecars:                 none
Uploads folder:           /app/uploads (bind mount; employee photos, signatures, documents)
First admin:              scripts/seed-kun-admin.mjs with SEED_COMPANY_CODE, SEED_COMPANY_NAME,
                          SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD (run once, then unset)
Starts empty or demo:     empty (see "New client database")
Maintainers:              RoshiniV (fill in the others)
Not available yet:        building a database from empty with `prisma migrate deploy`
                          (see "New client database")
```

## Tasks

Each task is one line in the host table `/etc/stack-ops/<stack>.tasks`. In GitLab
they appear as manual jobs on a pipeline started with `OPS_ONLY=1` and
`DEPLOY_TARGET=<client>`.

| Task | What it does | Changes data? |
|---|---|---|
| `status` | Stack and container state | No |
| `prisma:status` | `prisma migrate status`. Exits 1 when migrations are pending (that is a report, not a fault) | No |
| `prisma:generate` | `prisma generate` (rebuilds the client inside the container) | No |
| `prisma:migrate-deploy` | `prisma migrate deploy`: applies pending migrations to the client's database | **Yes**: structure |
| `seed:company-and-org` | Company and organisation masters (idempotent upserts) | **Yes** |
| `seed:salary-components` | Salary components | **Yes** |
| `seed:arrear-components` | Arrear components | **Yes** |
| `seed:bonus-component` | Bonus component | **Yes** |
| `seed:employee-permissions` | Employee permissions catalogue | **Yes** |
| `seed:gratuity-permissions` | Gratuity permissions | **Yes** |
| `seed:platform-permissions` | Platform permissions | **Yes** |
| `grant:mispunch-permissions` | Grants mis-punch permissions to roles | **Yes** |
| `rollback` | Retags `:previous` as `:latest` and redeploys. Reverts code only, not the database. Refuses if the database is ahead of the old image | Code only |
| `admin:reset` | **DESTRUCTIVE and stale.** Recreates `admin@suki.hrms` with a hard-coded weak password. Do not offer it | **Yes** |
| `shift:assign-default-general` | **DESTRUCTIVE.** Overwrites the shift of every employee with no usable shift | **Yes** |

Before approving `prisma:migrate-deploy`, take a database backup. Migration files
marked `-- DESTRUCTIVE` or `-- DATA REWRITE` on their first line drop columns,
change types or rewrite rows. Read them first.

Never expose: `scripts/reset-kun-demo-data.mjs`, `delete-duplicate-employees.mjs`,
`delete-mismatched-biometric-employees.mjs`, `cleanup-gratuity-test-data.mjs`,
`apply-migration.mjs` (they hard-delete rows).

## New client database

Do not build a new client database with `prisma migrate deploy` unless the
repository has the baseline migration (folder `prisma/migrations/*_baseline`).
Without it the history fails on an empty database. Use
`scripts/fresh-install/fresh-install.sh` (guide: `docs/FRESH_DATABASE.md`).

## Notes

- Set `TZ=Asia/Kolkata`. Attendance and shift times are local times.
- `DATABASE_URL`, `JWT_SECRET`, `AUTH_JWT_SECRET` and `ENCRYPTION_KEY` have no
  usable default. Generate a fresh value per client. Never reuse another client's.
- `NEXTAUTH_URL` is the client's public address. There are no localhost values
  in `.env.example` that should reach a deployment.
- `.env` on the host is rendered from OpenBao (`<stack>/env`). Change the secret
  in OpenBao, not the file.
- Biometric and ESSL sync are off until their keys are filled in.
- Differences between clients are environment settings, not branches. The
  exception is the `ace` branch, which carries ACE and Neo Heights.
- Deploys: Run pipeline with `DEPLOY_TARGET` set. `main` may deploy `suki-hrms`,
  `kun-hrms`, `hrmsdemo`, `both`, `all`. `ace` may deploy `acehrms` and
  `neo-heights-hrms`. Any other branch builds only.
