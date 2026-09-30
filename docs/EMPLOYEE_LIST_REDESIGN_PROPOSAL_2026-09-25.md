# Employee Master (list page) — critique and proposal

No code changes yet. This is the first Employees page, following the
Masters critique → decisions → commit flow (see
[UI_REDESIGN_MASTERS.md](UI_REDESIGN_MASTERS.md)). Screenshots below are
from the real page at `/employees`, light and dark.

## What I found while reviewing it

**A pre-existing data bug, unrelated to the UI — flagging, not fixing.**
The page currently shows **0 employees** in the table while the KPI row
says **11 Total / 11 Active**. `GET /api/employees` applies the BRD §20
data-scope filter (`visibleEmployeeWhere` — a user with no `UserScope` rows
sees only their own employee record); `GET /api/stats/employees` counts by
`companyId` alone, with no scope filter. The logged-in `hr@hradmin.suki.hrms`
account apparently has no scope rows and no linked employee record, so the
list is correctly empty for them while the KPI count is company-wide and
inconsistent with it. This is a data/permissions issue, not a rendering
one — out of scope for this pass. **Noted, not fixed.** It does mean I
can't screenshot a populated table today; the critique below is built from
the column/filter code plus the real empty-state screenshots.

## Current state

Screenshots (light and dark) sent alongside this proposal.

- Plain `<h1>` + `<p>` header, no `PageHeader`, no eyebrow, no `Icon`
  (5 inline hand-drawn SVGs instead of `<Icon name="…">`).
- 3-card KPI row (Total / Active / Inactive) — the exact generic
  Total/Active pair Masters retired everywhere else, plus Inactive.
- Toolbar: Export CSV, Bulk Upload, Add Employee — all hand-rolled
  `<a>`/`<Link>` styled as buttons, not `ui/Button`.
- Filters: Department, Designation, Type, Status — a hand-rolled
  `FilterSelect` (plain `<select>`), not `SearchableSelect`. No Branch/Unit
  filter despite `Unit` already being an allowed `org-options` table (same
  one JD Master already uses for Department/Designation).
- Search box wired directly to `DataTable`'s `onSearchChange` — **fires a
  request on every keystroke**, no debounce (JD Master and others already
  debounce at ~400ms; this page doesn't).
- 10 columns: Employee Code, Reference Code, Name (+ Inactive badge),
  Company/Unit, Department, Designation, Type, Reporting Manager, Second
  Manager, Status, Docs — plus an Actions column (View, Open in new tab).
  That's 11 columns total; nothing is pinned, so Actions scrolls off-screen
  on a laptop-width viewport, same problem Masters' critique flagged and
  fixed with `Column.stickyWidth`.
- Pagination is real (server `page`/`limit`), but **sort is not** —
  `GET /api/employees` has a fixed `orderBy: { createdAt: 'desc' }`.
- **No URL sync at all.** Every filter, the search text, and the page
  number are plain `useState` — a filtered list, opened employee, and
  pressed Back loses every filter and returns to page 1, unfiltered. This
  is the complaint you called out specifically.
- Tokens are actually fine here (`var(--foreground)`, `var(--accent)`,
  etc. throughout, no hex) — this page just predates `PageHeader`/`Icon`/
  `SearchableSelect`/sticky columns, not the token pass.

## Proposal

### 1. Shell
`PageHeader` (eyebrow "Employees · Profile", title "Employee Master",
`actions` = `Button`s for Export CSV / Bulk Upload / Add Employee) +
`SectionCard` + `DataTable variant="card"`, same as every redesigned
Masters page. `<Icon>` replaces the 5 inline SVGs (`export`/`document`,
a `+`-shaped icon for Add, `edit`/existing `eye`-equivalent for row
actions — `NavIcons` doesn't have an eye glyph yet; I'd add one, small
addition to the icon map, same as Masters did for `close`/`edit`/`delete`).

### 2. KPI row
Keep Total/Active/Inactive for now (unlike a Masters page, this *is* a
meaningful health-check row for a 2,000-row table — "how many are
inactive" answers a real question at a glance) but source both from the
same query as the list, once the scope bug above is fixed, so the numbers
never disagree with what's on screen. Not proposing a KPI change beyond
that; flag if you'd rather cut Inactive or add something like "Joined this
month."

### 3. Server-side pagination + sorting
`DataTable` already supports server pagination (`pagination`/
`onPageChange`, already wired here) — only sorting is missing. Proposed
`GET /api/employees` change, under the CLAUDE.md exception:

- New optional params: `sortBy`, `sortDir` (`asc` | `desc`, default `asc`
  if `sortBy` given and `sortDir` omitted).
- **Allowlist** (`Record<string, Prisma.EmployeeOrderByWithRelationInput>`,
  never the raw client string passed into `orderBy`):
  ```ts
  const SORT_FIELDS: Record<string, Prisma.EmployeeOrderByWithRelationInput> = {
    name: [{ firstName: 'asc' }, { lastName: 'asc' }],   // direction applied per-field below
    employeeCode: { employeeCode: 'asc' },
    createdAt: { createdAt: 'asc' },
    status: { status: 'asc' },
  };
  ```
  Department/Designation/Unit are **not** in the allowlist — `jobInfos` is
  a to-many relation (`effectiveTo: null` filtered), and Prisma can't order
  a to-many relation's scalar field directly without a raw query or a
  schema change (e.g. a current-job-only view). Flagging as a possible
  follow-up, not doing it now — the four allowlisted fields cover the
  columns HR sorts by most (name, code, join-adjacent date, status).
- `orderBy: sortBy && SORT_FIELDS[sortBy] ? applyDir(SORT_FIELDS[sortBy], sortDir) : { createdAt: 'desc' }`
  — unknown/absent `sortBy` falls straight back to today's exact default,
  so every existing caller of this endpoint (if any besides this page) is
  unaffected.
- Nothing else in the route changes: same `where`, same scope filter, same
  `include`, same response shape. `DataTable.Column.sortable` already
  exists client-side for the opt-in click-to-sort header UI; wiring it to
  a server call (instead of client-side sort) is the only new client
  logic needed.

### 4. Filters
Add **Branch/Unit** as a fifth filter (`org-options?table=Unit`, exactly
JD Master's pattern), swap the hand-rolled `FilterSelect` for
`SearchableSelect` (typeahead, consistent with every other redesigned
page), keep Department/Designation/Type/Status. Department → Designation
stays independent here (unlike JD Master) since the API already filters
on `jobInfos.some` across all four independently — no dependent-dropdown
narrowing needed unless you want it for consistency; flagging as a small
open question rather than assuming.

### 5. Debounced search
Same ~400ms `setTimeout` debounce already used on JD Master and others —
type, pause, one request, instead of one request per keystroke.

### 6. Filters survive Back — the URL-sync fix
Read initial filter/search/page/sort state from `useSearchParams` on
mount, and push every change to the URL via `router.replace` (not `push`,
so typing in the search box doesn't spam browser history) with
`{ scroll: false }`. Opening an employee (`Link href="/employees/{id}"`)
is a normal navigation; pressing Back restores the URL the list already
had, and the page re-reads those params on mount — no extra state
plumbing, no session storage, just the URL as the source of truth. This
also makes a filtered view shareable/bookmarkable, which HR doesn't have
today.

### 7. Sticky Actions column
`Column.stickyWidth` on Employee Code (leading) and a `stickyWidth` +
right-alignment on Actions (trailing), matching the pattern already used
elsewhere in the app for wide tables.

## What I'd leave alone
Export CSV (already server-side, already respects filters via
`exportQuery`) and Bulk Upload (separate page, already reviewed in the
Employees inventory) — no changes proposed to either beyond the button
becoming a `Button` component.

## Open questions for you
1. Cut the Docs column (document-expiry indicator) to make room for
   Branch/Unit, or add Branch/Unit and let the table scroll (with sticky
   Actions, that's now a "row cost," not a "click cost")?
2. Department → Designation dependent, like JD Master, or independent, as
   today?
3. OK to add one `eye`-equivalent icon to `NavIcons`' `IconName` union for
   the View row-action (small, same precedent as adding `close`/`edit`)?

Waiting for a decision before writing any code.
