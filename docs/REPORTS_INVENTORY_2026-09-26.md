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

- **R-A — small pages (6). Done.** `PageHeader`, `SearchableSelect`
  filters, `SectionCard` panels, `KPICard` tiles, `StatusBadge`,
  `Alert`, `Button` exports; per-file eslint at baseline.
- **R-B — mid pages (7). Done.** Same treatment; fnf + goal-coverage
  needed only selects/form-control/token sweeps; complex report tables
  retokened in place (unkeyed fragments → keyed `Fragment`s fixed
  along the way); statement's dead `onMouseEnter` handlers →
  `hover:bg-[var(--bg-hover)]`.
- **R-C — large pages (4). Done.** `double-machine`, `ot`, `comp-off`,
  `detail` — same pattern; expandable tables kept hand-rolled
  (tfoot/expandable rows don't map to `Column<T>`), hex maps →
  `BadgeTone` + `StatusBadge`, chevrons → `Icon`.
- **R-D — `payroll/ot-other-incentive` (1,018). Done.** Filter card →
  `SearchableSelect` ×4 + `form-control`, ExplainPanel modal →
  `OverlayModal lg` (z-order safe — nothing opens inside), the
  21-column register with 3 sticky pinned columns + tfoot kept
  hand-rolled (`Column<T>` can't express it — `stickyStyle` gained a
  `backgroundColor` param so pinned cells match zebra stripes),
  dept-summary + 12-month trend → `SectionCard` retokened tables,
  3 notice banners → `Alert`.
- Visitor wrappers: nothing to do.
- **Reports module complete — all 18 real pages on the shared
  pattern; module eslint 23 (baseline, all pre-existing); tsc clean;
  zero old tokens / `<select>` / `<h1>` / hex status colors remain.**
  Noted not fixed: ot-other-incentive's "How this report works" copy
  says figures are marked "\*" but renders a dot — cosmetic mismatch
  at HEAD.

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
