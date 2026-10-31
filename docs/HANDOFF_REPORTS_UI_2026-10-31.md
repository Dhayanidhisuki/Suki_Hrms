# Handoff — Reports UI uniformity work (2026-10-31)

Everything below is UNCOMMITTED in the working tree on `main`. Nothing was
visually verified in a browser (the in-app browser was never logged in) and
full `tsc` was never run (it runs out of memory on this repo) — verification
is the first job.

## Ground rules (from CLAUDE.md — keep following them)
- UI-only. Do not touch API routes, DB/Prisma, RBAC, auth, scripts, migrations.
- Do not change existing flows: fetches, filters logic, exports/downloads.
- Never run `git reset --hard`, `git checkout -- <file>`, `git clean`,
  `git restore` without asking; run `git status` + `git stash` first if asked.
- Next.js here has breaking changes — see AGENTS.md before writing new code.
- Report non-UI problems as "Noted, not fixed", don't fix them.

## Run it
- `.claude/launch.json` config `hrms` = `node node_modules/next/dist/bin/next dev`, port 3000.
- Port 3000 had a stale `next dev`; kill the PID owning 3000 first if it is busy:
  `Get-NetTCPConnection -LocalPort 3000 -State Listen` then `Stop-Process -Id <pid>`.
- Login is required for every `/reports/*` page (redirects to `/login`). Log in
  yourself; do not hard-code credentials.

## What was built

### 1. "Columns" filter on every report page
- `src/components/ui/ReportColumnPicker.tsx` (new) — client component.
- `src/app/reports/layout.tsx` (new) — wraps all `/reports/*` pages in it.
- How it works: a MutationObserver scans `<table>`s inside the layout, reads
  the `<th>` header text, and hides unticked columns by setting a
  `data-col-hidden` attribute on every cell of that column (CSS rule
  `[data-col-hidden]{display:none !important}`). No report code changes needed.
  - Skips tables with < 3 labelled columns, tables whose header row has
    `colSpan > 1`, and body rows whose cell count differs from the header or
    contain colSpan cells (expanded/detail rows stay untouched).
  - Blank-label header columns (e.g. the expand chevron) are not listed.
  - At least one column always stays visible. Per-table All / None, and
    "Show all". Selection persisted in `localStorage` key
    `report-columns:<pathname>` (try/catch wrapped).
  - Placement: it looks for the "filter row" (closest flex/grid `div` before
    the first table having ≥2 children that contain form controls — selector
    `select, input, textarea, [role="combobox"], [aria-haspopup]`), appends a
    host `div` (`order:9999; ml-auto`) to it and portals the button there. If no
    filter row is found it falls back to a right-aligned strip above the page.
  - Component is split `ReportColumnPicker` (reads `usePathname`) → `Picker`
    keyed by pathname so each report loads its own saved selection (avoids
    setState-in-effect).
- Exports are data-driven, so CSV/exports still contain every column.
- NOT yet verified in browser: the filter-row heuristic (Attendance Statement
  is the case the user pointed at — the button should sit right after the
  "All Exceptions" dropdown). If it lands wrong on some report, adjust
  `findFilterRow`.
- Not covered: `/recruitment/reports`, `/learning/reports` (outside `/reports`).

### 2. Report tables moved to the shared DataTable
Goal from the user: make Report pages look like the other modules
(Employees/Masters/Workforce): search box, header icons, sortable headers,
zebra rows, numbered paging. Pattern (reference = `src/app/reports/attendance/statement/page.tsx`):
- `import { DataTable, type Column } from '@/components/ui'`
- `columns = useMemo<Column<Row>[]>`: numeric columns use
  `numeric: true, numericValue`, coloured values via render spans, status via
  `StatusBadge`, blank-label chevron column with `icon: false` for expandable rows.
- `<DataTable columns data rowKey filters={tableFilters.controls} clientPaging zebra onRowClick renderExpandedRow emptyMessage />`
  inside the existing `SectionCard` (kept its title/count/actions).
- Existing `useTableFilters` controls go into DataTable's `filters` prop.
- Totals rows that used to be `<tfoot>` became a summary strip below the table.
- `clientPaging` page size defaults to 20.

**Converted (main table → DataTable)**
- Attendance: `attendance/statement`, `attendance/comp-off`,
  `attendance/leave-summary` (Applications + Balances), `attendance/overtime`,
  `attendance-summary` (By Department, Per Employee), `exceptions`.
- Payroll: `payroll/detail`, `payroll/double-machine`, `payroll/ot`,
  `payroll/payslip`, `payroll/salary-statement` (3 identity cols pinned via
  `stickyWidth` 44/72/170), `payroll/performance-incentive` (no `clientPaging`
  so "select all" still covers every row), `payroll-summary` (Hold Reasons),
  `payroll/ot-other-incentive` (Department Summary + 12-Month Trend only).
- `headcount` — the four breakdown tables (paging only when > 10 rows).

**Zebra and/or clientPaging added** to pages that already used DataTable:
`payroll/arrears`, `payroll/reconciliation`, `business/bonus`,
`finance/atm-list`, `finance/salary-comparison`, `finance/tds-24q`,
`finance/project-cost`, `attendance/ot-justification`, `payroll/pt-slab`,
`payroll/bank-letters`, `business/attrition`, `business/budget`,
`finance/comparison-statement`, `finance/department-salary`, and the report
tables on `finance/budget-comparison`, `finance/salary-jv`.

**Deliberately left hand-built**
- `payroll/ot-other-incentive` Register (21 cols, 3 pinned, tfoot, row behaviour).
- `headcount` MIS grid, `statutory/professional-tax` section C (colSpan group headers).
- `attendance-summary` "Totals" and `payroll-summary` "Totals" (label/value lists).
- `finance/budget-comparison` and `finance/salary-jv` entry tables (editable forms).
- `payroll/full-and-final`, `performance/goal-coverage` (already `variant="card"`).

**Behaviour changes to be aware of / review**
- Every converted table now has its own search box (on payslip and
  salary-statement it sits next to the page's existing search).
- `payroll/detail|double-machine|ot`: employee id/name/dept columns made sortable (not asked for).
- `attendance-summary` "Per Employee" was a `max-h-96` scroll box; now paged.
- `exceptions`: no sorting. `performance-incentive`: no paging/sort/search.
- `ot-other-incentive` Trend: "Total Amount" row is bold only (tint dropped);
  dept "Grand Total" is now a strip under the table.
- Rows with no `id` are keyed by index (`leave-summary` balances, `exceptions`).
- Fetch/expand state, export buttons and `downloadUrl` calls are unchanged.

## Remaining / next steps
1. Log in and eyeball each converted page in light + dark: header alignment,
   expand/collapse, pagination, filters in toolbar, pinned columns on
   salary-statement, totals strips. Priority: `payroll/detail` (most nested
   tables), `payroll/double-machine`, `attendance/comp-off`, `salary-statement`.
2. Verify the Columns button position on several reports and that hiding columns
   works on DataTable headers (sortable header text is read via `textContent`).
3. Type-check without OOM, e.g. `NODE_OPTIONS=--max-old-space-size=8192 npx tsc --noEmit`
   (known stale `.next/types` `daily/verify` error is unrelated), or rely on the dev compile.
4. Optionally still unconverted: the hand-built items listed above, and the
   report pages that are only 5–16 line wrappers (employee/*, finance/* wrappers,
   statutory/*, visitor/*) — they render shared components elsewhere; check
   those render the Columns button sensibly.
5. Decide commit grouping, then commit (nothing is committed). Suggested split:
   (a) ReportColumnPicker + reports/layout.tsx, (b) table conversions by area.

## Lint status
`npx eslint src/app/reports src/components/ui/ReportColumnPicker.tsx` → only the
existing `react-hooks/set-state-in-effect` error on each page's fetch effect
(`useEffect(() => { void fetchData(); }, ...)`), two pre-existing unused-var
warnings on `attendance/overtime` (`payableStatusTone`, `dayTypeColor`), and
possible "memoization could not be preserved" on `loadData` in payslip /
performance-incentive (baseline not confirmed). No new rule types introduced.

## Noted, not fixed
- Untracked `zz-*` log/smoke files in the repo root (`zz-dev-3000*.log`,
  `zz-smoke*.js`, etc.) and modified `.gitignore`, `tsconfig.json`,
  `scripts/seed-fill-attendance-oct-2026.mjs` were already dirty before this work.

## Files touched (29 modified + 2 new)
New: `src/components/ui/ReportColumnPicker.tsx`, `src/app/reports/layout.tsx`.
Modified: all under `src/app/reports/` — attendance-summary, attendance/{comp-off,
leave-summary,ot-justification,overtime,statement}, business/{attrition,bonus,
budget}, exceptions, finance/{atm-list,budget-comparison,comparison-statement,
department-salary,project-cost,salary-comparison,salary-jv,tds-24q}, headcount,
payroll-summary, payroll/{arrears,bank-letters,detail,double-machine,ot,
ot-other-incentive,payslip,performance-incentive,pt-slab,reconciliation,
salary-statement}.
Docs: `docs/WORKLOG_2026-10-31.md`, this file.
