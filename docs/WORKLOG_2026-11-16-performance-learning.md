# Work log — 2026-11-16 (Performance & Learning)

All work is on hrmsdemo (the demo database in `.env`), **uncommitted**, on top of the
86 files that were already modified in the tree.

## 1. Start
- Pulled `origin/main`: already up to date (7c3ff3f4).
- Dev server on port 3000 with the `hrms-recruit-test` profile (schedulers off, because the
  database is shared).
- Reviewed the Performance and Learning code and the HR BRD folder (KUN training calendar,
  TNI form, Stores skill matrix, PMS incentive registers), explained both flows, listed gaps.

## 2. Gaps fixed — round 1
**Performance**
- Goal Assignment: **Start assessment** (per row and bulk) — sets were stuck at Accepted.
- Team Assessment: **Skip self-assessment** after the deadline; Send Back hidden on returned rows.
- HR Finalisation: **Send back to manager**; warning when no rating bands exist.
- Cycle form: approval chain, self-assessment days, achievement caps.
- New **Rating Scale** tab (bands, overlap check, suggested 5 bands) + HR-only API.
- New **KPI Revisions** page (HR approve / reject) + **Revise target** on Goal Assignment.

**Learning**
- Training Calendar: **Close session** / **Save & Close Session** use the gated close
  (history + certificates); COMPLETED can no longer be set by hand; closing twice blocked.
- ESS My Trainings: feedback opens once the session has happened (removed the deadlock).
- Scheduler: reminders and expiry alerts sent once (fixed ids), not hourly; Learning
  certificates now raise expiry alerts too (30 and 7 days).
- Nomination approval badge counts only what the viewer can approve.

## 3. Gaps fixed — round 2
- Training session edit checks the company.
- Approval with no chain configured: only HR / admin or the reporting manager (needs, plans,
  nominations, external training).
- Monthly plan: approve / review / return / cancel HR-only, submitter cannot approve
  (maker-checker), delete past draft HR-only.
- Cycle Overview: one tile per assessment stage, Results card, sent-back and overdue
  self-assessments in Needs Action.

## 4. Demo logins (hrmsdemo)
- Linked Ramesh Reddy (DEMO011) → `roshiniv@sukisoft.com`.
- Created `perf.manager` (Suresh Babu), `perf.employee` (Bala Murugan), `perf.operator`
  (Gopi Nath), `ld.hrexec` (HR Executive), `ld.payroll` (Payroll Officer) — all
  `@demo-hrms.test`, demo password.
- Fixed: **Team Assessment** missing from an Employee-role manager's menu; the manager's own
  goal set no longer shows in his team list.

## 5. Performance — Manufacturing / IT enhancement (migration `20261116150000_performance_industry`)
- Research (Keka, Darwinbox, Zoho, OEE / DORA benchmarks) → `docs/PERFORMANCE_INDUSTRY_ENHANCEMENT_2026-11-16.md`.
- **KPI library**: 6 manufacturing + 5 IT role packs → KRAs, KPIs and Active goal template.
- **Cycle presets**: Manufacturing 80 : 20, IT 70 : 30, competency lists, chain.
- **Monthly KPI Entry** (Performance → Tracking): manager / HR enter monthly actuals; month score.
- Monthly actuals **pre-fill** the appraisal (average / total / latest per KPI).
- **Competency ratings** at self / manager / reviewer; final score = KPI × w + competency × w.
- **Calibration** panel + projected score in HR Finalisation; rating **guideline %** (10/20/40/20/10).
- PMS incentive screen shows the KPI month score and a suggested Individual %.
- Fix: lower-is-better KPI with actual 0 now scores the cap.

## 6. Three noted fixes
- Employee-role managers can request a **KPI target revision** from Monthly KPI Entry.
- `/api/ess/location` no longer 403s for logins without an employee record (console errors gone).
- Performance Incentive page uses `<Link>` (lint error).

## 7. Learning — Manufacturing / IT enhancement (no schema change)
- Research → `docs/LEARNING_INDUSTRY_ENHANCEMENT_2026-11-16.md`.
- **Industry Setup**: level scale (ILUO / 1-5), skills per department, mandatory trainings
  with validity (from the KUN calendar), learning-hours target.
- **Skill gap → training need**, **approved needs → plan lines** (program picker),
  **plan line → session** with approved nominations, **certificate expiry → re-training**
  (button + scheduler), **Skill Coverage** page, **appraisal → training need**.
- Fix: Training Plan list opened empty (year "2026" vs "2026-27").

## 8. Courses & manager access (migration `20261116180000_learning_courses`)
- **Courses** (video / document / link / text / quiz modules), **Learning Paths**,
  employee **My Courses** with course player; completion → history, certificate, skill level.
- Skill Matrix and Coverage in the menu for Employee-role managers, scoped to their team.
- Security fix: the Skill Matrix API returned the whole company to any signed-in login.
- Reporting managers can rate their own direct reports' skills.

## 9. Editable KPI library (migration `20261116200000_kpi_library_packs`)
- **+ Add role pack** and **Copy** a built-in pack; "Your company's packs" with Edit / Remove;
  imports like the built-in packs; server checks weights, codes and targets.

## Checks run
- Scoped type-check (with a planted error to prove it ran), lint, 110 security tests,
  40 Performance unit tests (9 new).
- End-to-end runs through the API as HR / manager / employee for every feature, plus
  browser checks of the new screens. Test data deleted by exact id afterwards; changed demo
  values restored.

## Open
- Nothing committed.
- The three migrations are on **hrmsdemo only** — apply them to every other database before
  deploying (`node scripts/apply-migration.mjs <name> --apply`).
- Not clicked through: the PMS incentive suggestion screen.
- Not built: check-ins / 360 / PIP (Performance); SCORM upload, OJT dual sign-off, skill
  level drop on expiry, bond tracking (Learning).
- The user's own manual test data from the Performance guide (CNC pack import, cycle
  setup) is still in hrmsdemo.
