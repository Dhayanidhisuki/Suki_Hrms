# Performance — Manufacturing & IT enhancement (2026-11-16)

## Why
The module is sold to manufacturing plants (KUN Aerospace: CNC, quality, maintenance,
stores) and to IT companies. Research (vendor docs: Keka, Darwinbox, Zoho People;
manufacturing KPI guides; DORA / QA / support benchmarks) showed the gaps that matter most:

| Gap | Manufacturing | IT |
|---|---|---|
| Ready KPI library per role (units, direction, targets) | High | High |
| Monthly actuals entered by HOD, rolled up into the appraisal | **High** (KUN scope: "monthly PMS KPIs updated by HODs") | Medium |
| Monthly score → PMS incentive % | **High** | Low |
| Competency / behaviour section + goal:competency blend | High (80:20) | High (70:30) |
| Calibration view with a soft distribution guideline | Medium | **High** (10/20/40/20/10, warn only, ≥15 people) |
| Check-ins, 360, PIP, OKRs | later | later |

Facts used: operators carry 3-5 KPIs (OEE, FPY, scrap, output vs plan); maintenance PM
compliance ≥ 95 %, MTTR; stores IRA ≥ 98 %; behaviour weight ~20 % for workmen;
IT 70:30 goals:competencies; DORA metrics are team-level so stay out of individual KPIs;
OKRs are not rated (Doerr). Zero is the best result for lower-is-better KPIs (scrap 0 %).

## What was built
1. **Industry library** — `src/lib/performance/industryLibrary.ts`: 6 manufacturing and
   5 IT role packs (KRAs → KPIs, Model A weights) and two presets (blend, competencies,
   chain, self-assessment days, distribution). Import: Masters → Performance Setup →
   **Industry Setup** (`/masters/performance-library`) creates KRAs, KPIs and an Active
   goal template per role; idempotent by code.
2. **Cycle setup** — same page: industry preset, KPI % / competency % blend and the
   competency list per cycle (`PerformanceCompetency`). Copied onto each goal set at
   start-assessment (`GoalSetCompetency`, blend snapshot on `EmployeeGoalSet`).
3. **Monthly KPI Entry** — `/performance/kpi-tracking` (Performance → Tracking): manager /
   HOD (either reporting line) or HR enters each month's actual (`KpiPeriodActual`). Never
   the employee for themselves. Month score = capped achievement %, weighted, over KPIs
   entered that month; SUM-type KPIs are left out of a single month.
4. **Roll-up into the appraisal** — `Kpi.aggregation` (AVERAGE / SUM / LATEST, KPI master
   "Monthly Roll-up"). The goal-set detail API returns `trackedActual`; self / manager
   screens pre-fill it when nothing has been typed.
5. **Competency ratings** — 1-5 per competency at self, manager and reviewer stages; submit
   blocked until all are rated. Final score (`src/lib/performance/finalize.ts`):
   `overall = kpi × kpi% + competency × comp%`, competency = Σ(weight × latest-stage rating)/5.
   Stored: `kpiScorePct`, `competencyScorePct`, `overallScore` (band from overall).
6. **Calibration** — `/api/performance/calibration`; HR Finalisation shows band distribution
   (finalised + projected) against `RatingScale.guidelinePct` and a projected score column.
   Rating Scale page: guideline % per band + "Use 10/20/40/20/10".
7. **PMS link** — Workforce → Benefits → Performance Incentive shows a KPI Score column and,
   in the edit dialog, "suggested Individual % = month score × 50 % share" with Apply.
   Assumption: Individual % is the employee's half of the PMS % (field is capped at 50).
8. Fix: lower-is-better KPI with actual 0 now scores the cap (was "no score").

## Editable KPI library (added later the same day)
HR adds the company's own role packs next to the built-in ones: Masters → Performance
Setup → Industry → KPI library → **+ Add role pack** (role, industry Manufacturing / IT /
Other, template code, KRAs with weights, KPIs with unit / direction / target / weight /
frequency / monthly roll-up / data source), or **Copy** a built-in pack (codes prefixed
`C-`) and change it. Packs list under "Your company's packs" with Edit / Remove and import
exactly like built-in packs (KRAs, KPIs, Active goal template). Validation (server):
KRA weights = 100, KPI weights per KRA = 100, unique codes, valid targets, template code
not used by a built-in or another pack. Table `KpiLibraryPack` (migration
`20261116200000_kpi_library_packs`, hrmsdemo only); logic `src/lib/performance/libraryPacks.ts`,
editor `src/components/performance/RolePackEditor.tsx`, API `/api/performance/kpi-library-packs`.

## Mail + in-app notifications (added 2026-11-17)
Every goal-set move tells whoever acts next (`src/lib/performance/notify.ts`, platform
notification service): goals assigned → employee; accepted / returned → manager;
self-assessment open → employee (due date); manager / reviewer (second reporting manager)
/ HR finalisation due; sent back → the stage it returns to; completed → employee + manager
with score and grade. KPI target revision requested → HR; approved → employee + requesting
manager; rejected → requesting manager. Events `PMS_*` (module PERF) are registered in
`event-registry.ts` and listed under **Performance** in Masters → Mail Templates. Wording:
`scripts/seed-performance-learning-mail.mjs` (dry run by default, `--apply` to write; never
overwrites a company's own wording). **Until it is applied on a database, these events
register switched off and nothing is sent there.**

## Database (additive only)
Migration `prisma/migrations/20261116150000_performance_industry/migration.sql`:
new tables `PerformanceCompetency`, `GoalSetCompetency`, `KpiPeriodActual`; new columns
`PerformanceCycle.industryPreset/kpiWeightPct/competencyWeightPct`,
`EmployeeGoalSet.kpiWeightPct/competencyWeightPct/kpiScorePct/competencyScorePct`,
`Kpi.aggregation`, `RatingScale.guidelinePct`.
**Applied to hrmsdemo only (2026-11-16).** Apply to every other database
(`node scripts/apply-migration.mjs 20261116150000_performance_industry --apply`) before
deploying this code there, or the Performance screens will error.

## Tests
`tests/unit/performance-industry.test.ts` (library weights, roll-up, month score, blend),
`tests/unit/performance-goals.test.ts` (zero for lower-is-better), security route coverage
passes (new routes use `checkPerformanceHrPermission` / `checkPerformanceUserPermission`).
End-to-end run on hrmsdemo (import → setup → assign → accept → monthly entry → start →
self → manager → calibration → finalise): KPI 103.6 %, competency 76 %, final 98.08 % = A+,
as computed by hand. Test rows deleted afterwards.

## Next (not built)
Check-ins / continuous feedback and PIP (IT), 360 peer feedback, Excel import of monthly
actuals, attendance % pulled automatically from HRMS attendance, skill-matrix link (Learning).
