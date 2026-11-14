# Prompt — Complete demo HRMS seed, phase by phase (SWE-2, high effort)

> Paste everything below the line into a new session. Final version, 2026-10-30.

---

## Goal

Build one re-runnable seed that makes the demo database a **complete, clickable
HRMS** across every module: Admin → Masters → Biometric → 20 employees →
Time Office → Payroll → Statutory → Lifecycle → Recruitment → Performance →
Learning → Visitor → ESS/Approvals → Email → Reports/Dashboards.

Done means:
- **No page in the app shows an empty table** (except the 61 unbuilt
  `[...slug]` placeholders in `docs/MISSING_PAGES_2026-09-28.md` — skip those).
- **Payroll runs cleanly for all 20 employees**, with OT, LOP and benefits included.
- Every approval queue has rows in every status (pending, approved, rejected).
- Real emails are sent (to a test inbox only) by real flows.

**This task is explicitly authorized to write seed scripts and demo data.**
It overrides the CLAUDE.md "UI only" scope for this task only. Still do NOT
change API routes, Prisma schema, RBAC, auth or migrations. If a phase can't be
filled without one of those, stop that phase, write down why, and move on.

## Hard rules

1. **DB safety.** Every script uses the `assertDemoDatabase()` guard from
   `scripts/seed-demo-full.mjs` (refuses any DB not named `hrmsdemo`). `.env`
   currently points at `acehrms`, so **ask Suresh which DB is the demo target
   before the first run.** Never touch `suki_hrms` or `kun_hrms`.
2. **Never `prisma db push`.** No schema changes. No `git reset/checkout/clean/restore`.
3. **Idempotent.** Upsert or find-then-create everywhere. A second run gives the
   same data with no duplicates.
4. **Fully dynamic.** No hard-coded IDs. Every foreign key is looked up by
   code/name from rows seeded earlier. Payroll numbers come from structures +
   attendance through the real engine. Never type in final amounts.
5. **Use real code paths for workflows.** Requests that go through approvals
   use the workflow engine (`createDraft` + `submit`, as
   `seed-demo-lifecycle-requests.mjs` does), so `WorkflowSlot` rows exist and
   inboxes find them. Payroll uses the app's own calculate/finalize.
6. **Reuse what exists.** 22 `scripts/seed-demo-*.mjs` scripts already target
   company code `DEMO` (companyId 1) on `hrmsdemo`. Read them first. The
   orchestrator should call or fold them in, in the phase order below, and
   fix gaps. Don't write a second copy of the same upsert.
7. **Fake data only.** Indian names, `@demo-hrms.test` emails (except the one
   test inbox Suresh gives for real mail), and PAN/Aadhaar/UAN/bank numbers
   that are clearly test values.
8. **Phase gate.** After each phase: run its check, print counts, and fix
   empties before starting the next phase. Don't run ahead with a broken base.

## Phase 0 — Audit (read-only, do first)

- List every `page.tsx` under `src/app` (≈ 400 pages: masters 77, reports 58,
  learning 35, ess 31, approvals 30, payroll 29, employees 25, workforce 21,
  recruitment 19, admin 16, visitor 15, dashboard 14, performance 10,
  compliance 7, documents 3).
- For each page, find the API it fetches and the Prisma model(s) behind it.
- Write `scripts/check-demo-coverage.mjs`: for the demo company it counts rows
  per model, grouped by module/page, and prints every page whose backing
  model has 0 rows. **This script is the acceptance test for the whole task.**
  Run it now as the "before" baseline and save the output to the doc.
- Read existing docs for known gaps: `BRD_STATUS_AUDIT_2026-08-22.md`,
  `COMBINED_GAP_ANALYSIS_TIME_OFFICE_PAYROLL_2026-09-11.md`,
  `ESS_GAP_ANALYSIS_2026-09-17.md`, `TIME_OFFICE_FLOW_AUDIT_2026-09-25.md`,
  `RECRUITMENT_BRD_GAPFILL_2026-10-22.md`.

## Phase 1 — Platform & Admin

Existing: `seed-company-and-org.mjs`, `seed-platform-permissions.mjs`,
`seed-user-scopes.mjs`, `seed-*-permissions.mjs`, `seed-platform-notification-events.mjs`.

- Company profile, branch configuration, utility settings, salary logic.
- Roles: Super Admin, HR Admin, HR Executive, Payroll, Manager, Employee,
  Security Desk, Trainer. Role permissions + page permissions + user scopes.
- Email configuration (`MailSettings` from `SMTP_*` in `.env`; never print the
  values), WhatsApp config (disabled, placeholders), document templates,
  announcements.
- Org chart renders from the employee tree (comes from Phase 4).

## Phase 2 — Masters, in hierarchy order (all 77 pages)

Seed parents before children so every dropdown on a child page has options.
Every page below must show rows.

**2a. Org structure:** units → sites/locations → gate-locations → departments →
sub-departments → cost-centres → projects → levels → designation-levels →
grades → designations / designations-grades → JD master (+ jd-upload) →
reporting-structure → employee-types → **categories → sub-categories (per
employee type)** → employee-id-config → dropdown-master → common-logic.

**2b. Time office:** shift-masters → shift-rotation-plans → holidays →
attendance-policy → mispunch-policy → comp-off-policy → lom-config →
attendance-bonus-config → ot-plans → ot-incentive-slabs → leave-masters
(incl. an unpaid LOP type) → leave-encashment-config → sla-config.

**2c. Pay & statutory:** salary-components (earnings, deductions, PF, ESI, PT,
LWF, TDS, OT, arrears, bonus, incentives, loan EMI, leave encashment,
comp-off encash) → deduction-rates → benefit-rates (per employee type) →
bonus-rates → pf-rates → esi-rates → lwf-rates → professional-tax-slabs →
state-pt-configs → income-tax-slabs → tds-slabs → tds-regime-config →
gratuity-policies → full-and-final-config → loan-types → rounding-config →
payroll-validation-config → payroll-workflow-config → payroll-display-config →
bank-file-templates.

**2d. Recruitment & joining:** sourcing-channels → recruitment-status →
recruitment-approval → interview-types → interview-levels → interview-criteria
→ interview-scores → interview-panel → interview-process → bgv-steps →
offer-templates → appointment-templates → joining-approval →
other-joining-doc-types → checklist-master → document-types →
internship-policies.

**2e. Performance & other:** kra → kpi → goal-templates → performance-cycles →
asset-masters → email-templates → approval-chain.

Existing: `seed-org-hierarchy.mjs`, `seed-dropdown-masters.mjs`,
`seed-salary-components.mjs` + the other `seed-*-salary-component(s).mjs`,
`seed-bank-templates.mjs`, `seed-demo-statutory-recruitment.mjs`,
`seed-demo-tier3-polish.mjs`, `seed-demo-tier6-*` scripts.

Note: some org/statutory masters are global (no `companyId`). Seed them
globally. Do not start a tenant-scoping migration.

## Phase 3 — Biometric (demo only)

There's **no device-IP master**. Sync reads `BIOMETRIC_API_URL` /
`BIOMETRIC_API_KEY` (`src/app/api/biometric/sync/route.ts`). **Do not** point
it at a random public/"open" IP, because that would be someone else's device.

- Build `scripts/mock-biometric-server.mjs` (local, e.g. port 4010) that
  returns punches in the exact shape `sync/route.ts` expects, generated from
  the Phase 5 scenario plan.
- Set `BIOMETRIC_API_URL=http://localhost:4010` in `.env.local` (ask first).
- Map each employee to a biometric user ID (see
  `generate-biometric-employee-template.mjs`).
- Run the real sync (and the `?test=1` connection check) so `BiometricSyncRun`
  and `BiometricAttendanceImport` rows come from the real code path. Include
  one failed run and one partial run so the history shows each status.
- Double-machine entries (`DoubleMachineEntry`) for 3–4 operators.

## Phase 4 — 20 employees, hierarchy-wise

Existing `seed-demo-full.mjs` creates ~24 and tier7 adds 5. **Ask Suresh
whether to reshape those to exactly 20 or keep them and make 20 "featured" ones
complete.** Don't hard-delete without asking.

- Tree: 1 MD → 3 department heads → 4–5 managers → staff. Every employee has a
  reporting manager except the MD (`seed-manager-hierarchy.mjs`,
  `backfill-reporting-history.mjs`).
- Spread: ≥4 departments, ≥2 locations/sites, every employee type and
  sub-category (permanent, probation, contract, trainee, intern, consultant),
  ≥3 grades, ≥3 shifts, ≥2 PT states.
- Each one's full profile: personal, family/dependents, address, KYC, education,
  experience, bank, PF/ESI/UAN, documents, assets issued, nominee.
- Each one: salary structure with components (CTC-based, different grades),
  benefits enrolled, shift assigned, leave balances opened for the year, login
  user with a role. The shared password goes in the script header, not in chat.
- Mix of states: some ESI-eligible (gross ≤ 21k), some not; some old/new tax
  regime; one on loan; one on notice; one separated (for F&F).

## Phase 5 — Time Office / Workforce (2 closed months + current month to date)

Data comes from the mock biometric feed + real request flows. Follow the
memory note "Time Office decisions 2026-09-25": leave/punch validation at
submission, HR queue for punch-on-leave, OT ceiling by punch-out, comp-off by
half-day policy, WFH from app punches, RM → HR chain.

Scenarios across the 20 employees:
- present on time, late-in within grace / beyond grace (LOM), early-out, short day
- **OT**: within ceiling, over ceiling, holiday/weekly-off OT → OT approval
  queue, plus some OT → comp-off conversion (`OtConversionRequest`)
- **mispunch**: missing out, missing in, single punch → `MispunchCorrection`
  pending / approved / rejected
- leave: full day, half day, approved / pending / rejected / cancelled, leave
  conflicts, LOP
- comp-off request + approval, permission (hours), on-duty, WFH, shift-change
  request, bulk shift upload, shift plan
- holidays and weekly offs, holiday worked
- regularization summary, monthly attendance, time-office final lock

Existing: `seed-demo-attendance.mjs`, `seed-demo-workforce-requests.mjs`,
`seed-demo-leave-balance-holidays.mjs`, tier6/7/8/9. Extend these and make
sure the punches flow through Phase 3 sync, not raw inserts.

## Phase 6 — Payroll & statutory

For each closed month, in order:
1. Lock attendance → `MonthlyAttendanceSummary`.
2. Additions/deductions, ad-hoc bulk, loans EMI, arrears (incl. manual),
   salary revision with arrears, bonus, leave encashment, PMS incentive,
   double-machine and other incentives, petrol claims, project allocations.
3. Run salary processing through the app's own engine → `PayrollRun`,
   `PayrollLine`, `PayrollLineComponent` for **all 20**.
4. Approve/finalize through the payroll workflow.
5. Outputs: payslips (single + bulk), bank file, bank transfer, bank letters,
   bank statement, salary statement, reconciliation, summary, OT comparison.
6. Statutory: PF, ESI, PT, LWF, TDS (declarations + annual summary).
7. Gratuity + full & final for the separated employee.

Write `scripts/check-demo-payroll.mjs`. It prints per employee per month:
paid days, LOP, OT hours/pay, gross, each deduction, and net. It flags anyone
missing, any net ≤ 0, and any month where the gross ≠ the sum of earnings.

Existing: `seed-demo-payroll-run.mjs`, `seed-demo-incentives.mjs`,
`seed-demo-payroll-performance.mjs`, tier4/5/6 stragglers.

## Phase 7 — Compliance

Forms 15, 21, 22, 25, 25B, 25C and the ASI return must render with data from
Phases 4–6. Seed only what the forms need beyond that (e.g. accident/register
entries, if a form reads its own model).

## Phase 8 — Employee lifecycle & letters

Through the workflow engine, with some requests pending and some approved:
confirmation, designation change, increment, promotion, transfer, separation
(exit form, exit interview, no-due, relieving). Generate one of each letter:
bonafide, confirmation, designation change, increment, internal transfer,
internship acceptance/completion, promotion, service, show-cause, warning.
Employee activity log is populated. Existing: `seed-demo-lifecycle-requests.mjs`,
`seed-lifecycle-workflow.mjs`, `backfill-employee-lifecycle.mjs`.

## Phase 9 — Recruitment

Requisition → job posting → applicants (every pipeline stage) → interviews
(scores, override) → final selection → hiring approval → offer / offer letter
→ joining form, checklist, PF/ESI/gratuity/insurance forms, other docs →
appointment order → joined (ideally one candidate becomes one of the 20).
Internship track too. Existing: `prisma/seed-recruitment-full.ts`,
`seed-demo-recruitment-learning-visitor.mjs`, `seed-recruitment-email-templates.ts`.

## Phase 10 — Performance

A cycle with goal templates → goal assignment → my goals → self assessment →
team (manager) assessment → HR finalization → team incentive → goal coverage.
Employees spread across every stage. Existing: `seed-demo-payroll-performance.mjs`,
`seed-performance-goals-demo.mjs`.

## Phase 11 — Learning

All 35 pages: masters (methods, venues, providers, trainers, skill levels,
question bank, policies), training needs → plan → monthly plan → calendar →
programs → nominations (pending/approved) → attendance → assessments →
certificates/certifications → effectiveness → IDP, mentors, OJT, induction,
skill matrix, competency, budgets, compliance, audit. Existing:
`seed-demo-learning-depth.mjs`, `seed-demo-tier6-learning-depth.mjs`,
`seed-learning-dropdowns.mjs`.

## Phase 12 — Visitor & gate

Settings, approval rules, watchlist, vendors, visitor requests → passes
(every status) → security desk check-in/out → current inside → register →
gate audit; material inward/outward; GNR register + routing. Existing:
`seed-demo-tier6-visitor-notification-workflow.mjs`, `seed-visitor-*.mjs`.

## Phase 13 — ESS, approvals, notifications, email

- Log in as an employee, a manager and HR. ESS pages (31) all show that
  person's data: dashboard, attendance punch, payslip, OT slip, leave,
  comp-off, mis-punch, permission, WFH, on-duty, shift change, loans, F&F,
  benefits, documents, team, trainings, interviews, visitor request/approval,
  visit log, remote field, chat, announcements, holiday calendar.
- Approvals (30 queues): each has pending + approved + rejected, plus history.
  Delegation and escalation rows exist.
- Notifications: events + per-user notifications (read/unread).
- **Email:** trigger real flows that send mail: welcome, leave apply/approve,
  mispunch, OT approval, payslip release, offer letter, visitor pass, training
  nomination. **Ask Suresh for the test inbox and ask before sending.** If SMTP
  fails, log what would have been sent and say so.

## Phase 14 — Reports & dashboards (verify only)

- All 58 report pages return rows for the seeded months with default filters.
- Dashboards: **look but don't edit**. Suresh's rule is never to touch his
  dashboards. Only check that they render non-zero numbers and note the ones
  that don't.

## Deliverables

1. `scripts/seed-demo-complete.mjs`: one orchestrator that runs Phases 1–13 in
   order (calling existing scripts where they fit), with `--phase=N` to run one
   phase and a summary of counts per phase.
2. `scripts/mock-biometric-server.mjs`
3. `scripts/check-demo-coverage.mjs` (whole app) and `scripts/check-demo-payroll.mjs`
4. `docs/DEMO_SEED_2026-10-30.md`: how to run it, which DB, logins per role,
   what each phase creates, before/after coverage output, and anything still
   empty with the reason.
5. Browser proof (Suresh logs in on the Browser pane; pages settle slowly
   after a cold reload): one screenshot per module. That's a masters page,
   the employee list + org chart, biometric sync history, attendance with
   OT/mispunch, the payroll run with 20 lines, a payslip, an approvals inbox,
   ESS dashboard, recruitment pipeline, and a report.

## Report back

Keep it short and plain. For each phase: done or partly done, with row counts.
Include the final `check-demo-coverage` output (should list zero empty pages)
and the `check-demo-payroll` summary. List anything not filled, with the reason.
Non-seed problems go under "Noted, not fixed", one line each.
