# Reports module — inventory and batch plan

No code. Approvals is done (all 18 pages, Batches Q-A–Q-B). Reports is
the next module — the last major admin-facing surface. `/ess/*` is
left for its own check (employee-facing audience, noted `/ess/profile`
403 is non-UI).

## Nav leaves vs. pages on disk

~35 nav leaves under Reports (Employee 4, Attendance 6, Payroll 12,
Performance 1, Statutory 5, Visitor 3, Business 4, Finance 1).
**21 page files exist, ~5,640 lines.** ~14 leaves have no page —
out of scope (nothing to restyle; new-build work if ever wanted).
`/recruitment/reports` and `/learning/reports` live inside those
modules, not this one.

## Module character

- **Entirely read-only** — zero write endpoints on any page. No
  confirm-dialog work at all; this pass is pure visual consistency.
- **Heavy token debt**: ~600 old-token/hex hits across the module —
  most pages were built before the shared components and never got an
  earlier partial pass (unlike Approvals).
- Only 2 pages already have `PageHeader` (`payroll/full-and-final`,
  `performance/goal-coverage` — the `ready:true` leaves got earlier
  attention).
- Native `<select>`s: 15 pages carry 1 each; `professional-tax` and
  `goal-coverage` have 3; `performance-incentive` and
  `ot-other-incentive` have 4.
- 3 visitor pages are 5-line wrappers around shared list components —
  no work.

## Per-page state

| Page | Lines | PageHeader | tok/hex hits | `<select>` | Notes |
|---|---|---|---|---|---|
| `attendance-summary` | 101 | no | 15 | 1 | Small |
| `attendance/comp-off` | 443 | no | 64 | 1 | |
| `attendance/leave-summary` | 349 | no | 47 | 1 | |
| `attendance/overtime` | 365 | no | 71 | 1 | |
| `attendance/statement` | 291 | no | 51 | 1 | |
| `exceptions` | 83 | no | 12 | 1 | Small |
| `headcount` | 75 | no | 7 | 0 | Small |
| `leave` | 127 | no | 17 | 1 | Small |
| `payroll-summary` | 132 | no | 19 | 1 | Small |
| `payroll/detail` | 538 | no | 95 | 1 | Heaviest tokens |
| `payroll/double-machine` | 391 | no | 57 | 1 | |
| `payroll/full-and-final` | 236 | yes | 5 | 1 | Mostly done |
| `payroll/ot` | 410 | no | 57 | 1 | |
| `payroll/ot-other-incentive` | 1,018 | no | 76 | 4 | **Largest file** |
| `payroll/payslip` | 206 | no | 13 | 2 | |
| `payroll/performance-incentive` | 364 | no | 17 | 4 | Mostly tokens+selects |
| `performance/goal-coverage` | 340 | yes | 4 | 3 | Mostly done |
| `statutory/professional-tax` | 312 | no | 21 | 3 | |
| `visitor/current-inside` | 5 | — | 0 | 0 | Wrapper — no work |
| `visitor/gnr-register` | 5 | — | 0 | 0 | Wrapper — no work |
| `visitor/visitor-register` | 5 | — | 0 | 0 | Wrapper — no work |

## Sort/filter query-param exception

Exception text names Payroll, not Reports — **the exception does not
apply.** Report tables that paginate or filter client-side keep doing
so; do not add endpoint params without asking.

## Baselines

- `eslint src/app/reports`: **23 problems** (23 errors, 0 warnings).
- `tsc --noEmit`: clean apart from the known stale `.next/types`
  `daily/verify` reference.

## Batch plan

- **R-A — small pages (6):** `headcount` (75), `exceptions` (83),
  `attendance-summary` (101), `leave` (127), `payroll-summary` (132),
  `payroll/payslip` (206). Standard conversion: `PageHeader`,
  `SectionCard`/`variant="card"`, `<select>` → `SearchableSelect`,
  `StatusBadge`, `Alert`, `Button`, token sweep.
- **R-B — mid pages (7):** `payroll/full-and-final` (236 — polish),
  `attendance/statement` (291), `statutory/professional-tax` (312),
  `performance/goal-coverage` (340 — polish), `attendance/leave-summary`
  (349), `payroll/performance-incentive` (364), `attendance/overtime`
  (365).
- **R-C — large pages (4):** `payroll/double-machine` (391),
  `payroll/ot` (410), `attendance/comp-off` (443), `payroll/detail`
  (538).
- **R-D — `payroll/ot-other-incentive` (1,018):** own batch — largest
  remaining page, 4 selects, likely import/export modals.
- Visitor wrappers: nothing to do.

Common work on every page: `PageHeader` (eyebrow "Reports"),
filter bar → `SearchableSelect` + `form-control`, hand-rolled tables →
`DataTable variant="card"` or retokened in place (multi-section report
tables may not map to `Column<T>` — retoken then), status pills →
`StatusBadge`, export/print buttons → `Button` + `Icon`, hex palettes
→ semantic tokens. Reports often have print/export affordances —
keep the fetch/blob/download logic untouched, restyle the buttons.

## Explicitly out of scope

- `/api/reports/*` and all report-data endpoints — read-only UI pass.
- `recruitment/reports`, `learning/reports` — other modules.
- ~14 nav leaves with no page — new build, not restyle.
- ESS — separate module decision.

## Verification

Same as Payroll/Approvals: `tsc`/`eslint` vs per-file baselines, both
color modes on the dev server, export/download flows smoke-tested
where they exist (they're GETs — safe to click).
