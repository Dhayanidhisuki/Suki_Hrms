# Filter dropdowns for table pages — brief (2026-10-14)

Goal: every table page that lists employee- or period-bound data gets the dropdown filters a user would
expect (Month, Year, Department, Designation, Employee Type, Shift, Leave Type, …; and for attendance:
Late, Early Out, LOM, OT, Missing Punch). The status pills from `docs/STATUS_TABS_INVENTORY_2026-10-14.md`
already exist — dropdowns sit **next to** them and compose with them.

## Shared pieces (already built — do not modify)

- `src/hooks/useTableFilters.tsx` — `useTableFilters(rows, defs)` → `{ filtered, controls, activeCount, reset }`.
  - Value filter: `{ key, label, get: row => string, format?, sort?: 'asc'|'desc', options?: string[] }`. Options are the distinct values in the rows ("All <label>" first).
  - Predicate filter (overlapping flags): `{ key, label, options: [{ value, label, test: row => boolean }] }`.
  - Helpers: `monthKey(date)` → 'YYYY-MM', `formatMonthKey`, `yearKey`. Month filter = `{ key:'month', label:'Months', get: r => monthKey(r.date), format: formatMonthKey, sort: 'desc' }`.
  - Chain after `useStatusTabs`: `const f = useTableFilters(tabs.filtered, DEFS)`; feed `f.filtered` to the table; render `f.controls`.
  - Define `DEFS` at module level, or `useMemo` if it closes over state (the hook re-derives options when `defs` identity changes — an inline array literal every render is wasteful, avoid it).
- `src/hooks/useEmployeeDirectory.ts` — `const dir = useEmployeeDirectory()`; `dir.byId.get(employeeId)` / `dir.byCode.get(code)` → `{ department, designation, employeeType, unit, name }`. Use it when a row carries only an employee id/code (most do) so Department / Designation / Employee Type filters work without API changes. Fetch is cached app-wide; it returns empty maps if the user can't list employees (the dropdowns then simply have no options — hide a dropdown whose options are empty is NOT automatic; if `dir.byId.size === 0` and loading is done, skip those defs).
- `src/components/ui/StatusFilterTabs.tsx`, `src/hooks/useStatusTabs.ts` — status pills (already placed on most pages).
- `SearchableSelect`, `PageHeader`, `DataTable` (its `filters`/`filtersLead` props render extra controls in the table toolbar — use `filters={f.controls}` if the page's DataTable toolbar is the natural home; otherwise a `flex flex-wrap items-center gap-2` row directly above the table, same row as the status pills).

## Standard dimension set — pick what the table's data really supports

| Dimension | When to add |
|---|---|
| Month / Year | the list spans several months and the page has no period picker that already scopes it; derive from the row's date. If the page already has a month/year picker, do NOT add another. |
| Department / Designation / Employee Type | rows are per-employee (have employeeId or employee code or `employee{}`) — via the directory (or from the row if the row already has them). Skip on self-service (ESS) pages — the rows are all the user's own. |
| Shift, Site/Location, Unit | row has a shift/site/unit |
| Leave Type, Permission type, Request type, Loan Type, Incentive type, Payee type, Visitor Type, Gate, Training Program, Cost Centre, Component, etc. | the row has a categorical column with ≥ 2 values worth slicing |
| Attendance flags | tables of daily attendance rows: predicate dropdown "Exceptions": Late (`lateMinutes > 0`), Early Out (`earlyOutMinutes > 0`), LOM (`lomMinutes > 0`), OT (OT minutes > 0), Missing Punch (in or out missing), Manual override (`metricsManual`) — use the real field names on that page. |

Rules of thumb: 2–5 dropdowns max per table; skip a dimension that has a single value across all rows; skip tiny/one-row tables, forms, calendars/grids, dashboards' KPI tiles, detail pages.

## Data mode

- **Client (full list loaded):** use `useTableFilters`, with the directory for org dims.
- **Server-paged (page/limit):** filtering client-side would silently cover one page only. Only wire a dropdown if the API **already accepts** a param for it (e.g. `/api/employees` takes departmentId, designationId, employeeTypeId, unitId; check each GET route). Then send the param, reset to page 1, and populate options from the org-options source the page or a sibling page already uses (`/api/org-options`, `/api/masters/departments`, …). If the API has no such param, SKIP and record it as "needs API change" in your report.

## Rules

- UI only. Do NOT edit API routes, Prisma, auth, `src/lib/**`, `src/proxy.ts`, or the shared hooks/components above. (If a shared piece needs a change, report it.)
- No git commands. Do not start servers or log in.
- Keep existing behaviour: selection/bulk-action handlers must only act on rows that are visible after filtering where they previously acted on "all rows shown"; export buttons should export the filtered rows if they exported the displayed rows; KPI tiles keep their meaning (say what you chose).
- Don't duplicate a filter the page already has (month/year/department selects that already refetch stay as they are; you may add only the missing dimensions).
- Keep the existing code style and comment density; no unrelated refactors.
- Hooks must be called unconditionally at the top of the component (before early returns).

## Verify

`npx tsc --noEmit -p . 2>&1 | grep -v '^\.next/'` — no errors in files you touched (ignore `.next/` generated errors and other agents' in-progress files).
`npx eslint <files you touched>` — pre-existing `react-hooks/set-state-in-effect` errors on existing fetch effects are not yours; fix any new problem you introduce.

## Report (concise)

A table: page → dimensions added (and from what source: row / directory / server param) → client|server → skipped dims and why. Then: pages skipped entirely (why), anything needing an API change, files touched.

## Outcome (2026-10-14)

Shared: `useTableFilters`, `useEmployeeDirectory`, plus module helpers `components/payroll/orgFilterDefs.ts`, `components/approvals/useApprovalFilters.ts`, `hooks/employeeOrgFilters.ts`.

Added dropdowns (all client-side over loaded rows, composing with the status pills; server-paged lists only use params their API already accepts):

- **Workforce / Manager (19 files):** daily attendance (Department, Designation, Employee Type, Shift, Exceptions: Late / Early Out / LOM / OT / Missing Punch / Manual override), monthly, overview (individual + company), time-office-final, biometric, regularization-summary, leave entry/approval/history, mispunch, permission, shift-change, comp-off, bulk shift upload, shift plan, benefits, performance incentive, manager dashboard.
- **ESS (~20 pages):** Month on request lists, Leave/Loan/Document/Visitor/Training dimensions; attendance + team pages get Shift and the Exceptions filter.
- **Approvals (~25 pages):** Department/Designation/Employee Type + Month + type dimensions on every queue and history card; bulk actions act on visible rows only.
- **Payroll + Dashboard (21 files):** loans, salary, arrears, bonus, gratuity, revision, F&F, TDS, statutory registers, reconciliation, six dashboard tables.
- **Employees + Recruitment (12 files):** lifecycle, increment, separation, letter logs, pipeline, scheduling, job postings, offers, appointments, internship, reports.
- **Learning / Performance / Visitor / Documents / Admin (36 files).**
- **Reports (~30 pages + 5 shared components).**

### Still needs an API change

| Where | Needed |
|---|---|
| `/workforce/benefits/other-incentives` | designation / employee-type params (paged 50) |
| `/payroll/processing/leave-encashment` | leaveMaster / department / designation / employeeType params (200-row server cap) |
| `/payroll/project-allocations` | allocation + org params |
| Statutory register rows | state field |
| `/recruitment/interview-schedules` | level, month, department |
| `/recruitment/job-postings` | department, designation |
| `/recruitment/applicants` | month, source |
| `/employees/activity` | month, type (+ list of types) |
| `/learning/training-plan` | program / department |
| `GatePassList` | visitor type, purpose, host department |
| `/admin/users`, `/admin/roles`, `/superadmin/companies`, `/learning/skill-levels` | role / active / status |
| `/admin/announcements` | priority |
| `/api/visitor/audit` (gate-audit Actions / QR tabs) | actor, gate, action |
| `manager/dashboard` | API caps the team list |

### Caveats
- Department / Designation / Employee Type dropdowns come from the employee directory and only appear for logins allowed to list employees.
- Server-generated exports (CSV/Excel buttons that call an API) still export the whole report; page-built exports follow the filters.
- Not verified in a browser (no usable login in this environment): type check and lint only.
