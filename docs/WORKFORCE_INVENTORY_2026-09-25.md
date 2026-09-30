# Workforce module — inventory and batch plan

No code. Employees module is done (Batches A–E on the profile page, plus
the Activity/Confirmation/Exit Form small-pages proposal, plus the list/
wizard/bulk-upload pages — all already committed). This is the map for
Workforce, the next module per `CLAUDE.md`, built the same way the
Employees profile inventory was: read everything first, batch the work,
one critique-and-commit round per batch.

## The 16 pages

A prior, partial pass already touched roughly a third of this module —
most pages already import `PageHeader`/`SectionCard`/`ui/Button` and some
already have `DataTable variant="card"`, `FormModal`, `KPICard`/`KPIGrid`.
None of the 16 pages do server-side pagination today — every table is
fetch-all-then-render, which is only a real problem for the
org-wide/whole-month attendance tables (see the sort/filter section below).

| # | Page | Lines | State | Notes |
|---|---|---|---|---|
| 1 | `leave/approval` | 330 | **Done** | `DataTable`, `ConfirmDialog` ×2 (approve + bulk), `FormModal`, tokens clean bar a few leftovers. Reference page for the rest of the module. |
| 2 | `shift-change-request` | 280 | **Done** | `DataTable variant="card"` ×2, `FormModal`, `MasterGroupTabs`. Reference alongside #1. |
| 3 | `comp-off-request` | 274 | Near-done | Deliberate card-list (not `DataTable`) already on `PageHeader`/`SectionCard`/`FormModal`/`KPICard`. Old-token + one inline-SVG cleanup only. |
| 4 | `benefits` | 166 | Near-done | `PageHeader`/`SectionCard`/`KPICard`/`StatusBadge`/`EmptyState` already in. Token + one inline-SVG cleanup only. |
| 5 | `bulk-shift-upload` | 282 | Near-done | Most primitives already in (`Stepper`, `KPICard`, etc). **Gap:** bulk apply has no `ConfirmDialog` before writing overrides for potentially hundreds of employee/date rows. |
| 6 | `shift-notifications` | 221 | Near-done | Primitives already in. Token + 2 inline-SVG cleanup only. |
| 7 | `permission` | 218 | Near-done | Primitives already in. **Gap:** `saveAllowance()` commits a company-wide monthly allowance value on one click, no confirm — closest Run-Credit analogue in this module. Plus 1 native `<select>` → `SearchableSelect`, token cleanup. |
| 8 | `mispunch` | 225 | Near-done | Primitives already in, missing `variant="card"`; minor token residue. No new gap (Reject already goes through a reason `FormModal`, same as elsewhere). |
| 9 | `leave/entry` | 335 | Near-done | Primitives already in, missing `variant="card"`. **Gap:** its own bulk-upload writes leave entries for potentially many employees with no confirm step — same shape as #5. |
| 10 | `leave/history` | 141 | Near-done | Primitives already in (read-only). 1 native `<select>` + token cleanup. |
| 11 | `attendance/regularization-summary` | 176 | Near-done | Already has `PageHeader`/`SectionCard`/`KPICard` (furthest along of the Attendance pages). 1 native `<select>` + token cleanup (read-only). |
| 12 | `attendance/time-office-final` | 200 | Light pass | `DataTable` used but no `variant="card"`; hand-rolled `<h1>`; native `<select>`; old tokens (read-only). |
| 13 | `attendance/overview` | 887 | Needs full pass | Partial start (`SearchableSelect`/`Tabs`/`StatusBadge` already used) but no `PageHeader`/`SectionCard`; heavy old-token use; one inline SVG. Per-employee data (not org-wide), so no pagination decision needed. |
| 14 | `attendance/daily` | 738 | Needs full pass | Hand-rolled `<h1>`, 2 native `<select>`s, old tokens throughout; `DataTable` used without `variant="card"`. One row per employee for the selected day — bounded today, grows with headcount. |
| 15 | `attendance/monthly` | 764 | Needs full pass | **The one org-wide table**: one row per employee per month, company-wide, entirely client-fetched today. Hand-rolled header, 4 native `<select>`s, heavy old tokens. Two unlabeled `POST`s (recalc-type actions) to read before deciding if they need a confirm. This is where the CLAUDE.md sort/filter exception actually matters. |
| 16 | `attendance/biometric` | 969 | Needs full pass | Largest file — device sync + CSV import + viewer, all mixed with hand-rolled UI (old tokens, native `<select>`, inline hex badges, plain `DataTable`). "Reopen" already gated behind a `FormModal` reason field. |
| 17 | `shift-plan` | 472 | Needs full pass | Calendar-grid page (not `DataTable`), heavy old-token use in the grid cells, hand-rolled `<h2>` in the override modal. **Gap:** `handleDeleteOverride` fires a `DELETE` straight from an icon click (`stopPropagation`, no confirm, no reason) — the clearest Run-Credit-style gap in the module. |

(17 rows for 16 pages because `attendance/daily`/`attendance/monthly` are
both counted individually above — no duplicate.)

## Confirm-dialog gaps to fix (3, genuinely irreversible/company-wide —
not the routine per-row Approve pattern already accepted app-wide)

1. **`shift-plan`** — `handleDeleteOverride`: direct-click `DELETE`, no
   confirmation, no reason captured.
2. **`permission`** — `saveAllowance()`: one-click company-wide monthly
   short-leave allowance change, no confirmation.
3. **`bulk-shift-upload`** and **`leave/entry`**'s bulk-upload: a CSV
   applies writes across potentially many employees/dates at once, with
   no final confirmation step before it fires.

Single-row Approve buttons on `mispunch`, `comp-off-request`,
`shift-change-request`, `leave/approval` are **not** flagged — Reject
already goes through a reason `FormModal` there, which is itself the
confirmation step, consistent everywhere else in the app.

## Sort/filter query-param exception (CLAUDE.md, already names Attendance)

Applies to **`attendance/monthly`** (org-wide, one row per employee per
month) and, as headcount grows, **`attendance/daily`**. Per the existing
rule: sort fields from a fixed per-endpoint allowlist only, no schema
changes, no write-endpoint changes, defaults unchanged when the new params
are absent. Does **not** apply to the queue-style pages (`leave/approval`,
`mispunch`, `shift-change-request`, `comp-off-request`, `permission`) —
those lists are small and scoped; `clientPaging`/`sortable` is fine as-is.

## Batch plan

Ordered cheapest/lowest-risk first, same rationale as the Employees
batches — shared-pattern cleanup before the two riskiest full-rewrite
pages.

**Batch A — light cleanup pass (9 pages, mostly mechanical). Done.**
`comp-off-request`, `benefits`, `shift-notifications`, `mispunch`,
`leave/entry`, `leave/history`, `attendance/regularization-summary`,
`attendance/time-office-final`, `permission`. Leftover
`--foreground`/`--surface`/`--border`/`--accent`/etc → current tokens on
all 9; inline SVGs → `<Icon>` (`comp-off-request`, `shift-notifications`);
native `<select>` → `SearchableSelect` (`leave/history`,
`attendance/regularization-summary`, `attendance/time-office-final`,
`permission`); `DataTable` → `variant="card"` where missing
(`mispunch`, `leave/entry`, `leave/history`, `attendance/time-office-final`,
`permission`); two hand-rolled fixed-overlay dialogs → `ui/OverlayModal`
(`benefits`'s enrolled-employees dialog, `comp-off-request`'s create-request
dialog); `attendance/time-office-final` additionally got a full
`PageHeader`/`KPICard`/`KPIGrid` treatment (was still on a hand-rolled
`<h1>` + 4 manual stat divs). No behavior changes — verified via
`eslint`/`tsc` (baseline unchanged, 1 pre-existing `set-state-in-effect`
per file, 0 new) and live checks (`benefits`'s employee dialog, `leave/
history`'s balances table) including a dark-mode computed-style check.

**Batch B — the 3 confirm-dialog gaps. Done.** All four write paths now
gate behind a `ConfirmDialog` naming what's about to happen:
- `permission`'s `saveAllowance()` — shows old vs. new allowance value.
  Verified live: dialog fires with the exact before/after text.
- `shift-plan`'s `handleDeleteOverride` — names the employee and date,
  explains the employee reverts to automatic rotation. Not live-clicked
  (no override rows exist in the current dev dataset to test against) —
  verified by code review + `eslint`/`tsc` clean.
- `bulk-shift-upload`'s upload-and-apply — names the file, warns it can't
  be bulk-undone. Also got its outstanding token/inline-SVG cleanup in the
  same pass (added an `upload` entry to `NavIcons`' registry, reusing the
  existing `Upload` lucide import already backing `export`).
- `leave/entry`'s bulk-upload Import step — names the file and the
  approved-vs-pending row split from the validation summary that already
  ran.

None of the four change what the write actually does — only when it
fires. `eslint`/`tsc` unchanged from baseline on all four files (0 new
problems), `bulk-shift-upload` actually has none of the tracked baseline
pattern at all (no polling `useEffect`).

**Batch C — `attendance/daily`. Done.** Was already further along than the
inventory scan suggested — `OverlayModal` (the "Why" panel and the bulk
apply dialog), `FormModal`, `ModuleKpiRow`, and icon-style row actions were
already in place. What was left: hand-rolled `<h1>` → `PageHeader`; the
status-filter and bulk-status native `<select>`s → `SearchableSelect`;
the "+ Mark Attendance" button and the bulk bar's Apply/Clear buttons and
the bulk modal's Cancel/Confirm buttons → `ui/Button`; `DataTable` →
`variant="card"`; full token sweep. `CircleHelp`/`ExternalLink` stayed as
direct `lucide-react` imports — matches the accepted pattern used for
one-off decorative icons elsewhere (KPICard icons across several already-
done pages do the same), not a violation of the `<Icon>` registry rule
(that rule is for reusable shared-component glyphs). Verified live:
loaded real data for a real date, the "Why LOP?" overlay opened with
correct content, row selection + bulk-action bar rendered correctly, and
a dark-mode computed-style check confirmed the card background/border
tokens resolve to the dark palette. `eslint` shows 2 pre-existing
`set-state-in-effect` findings (two separate fetch effects, both
pre-existing, neither touched) — same baseline as before, 0 new.

**Batch D — `attendance/overview`. Done.** Hand-rolled `<h1>` →
`PageHeader` (with the "Back to monthly grid" link moved into
`description`, which needed widening from `string` to `ReactNode` —
a safe, additive change to the shared component); prev/next month
`<button>`s → `Icon name="chevron"` (rotated for prev); the month
`<select>` → `SearchableSelect`; full token sweep across the page and
its `CompanyOverviewDashboard` sub-component (the default view when no
employee is selected). The dense day-by-day table's specific hex colors
(amber for late/early, red for punch issues, green for payable OT, blue
for Sunday) were left as-is — an established semantic-color pattern
already used elsewhere (the CTC breakdown tables' category dots), not a
new violation. `CircleHelp`-style direct `lucide-react` icon imports
were not present here; N/A.

Verified live (in a fresh tab — the original tab had gone stale from
repeated navigation/HMR during this session and needed a fresh one):
both the no-employee `CompanyOverviewDashboard` view and a real
employee's full month (Table and Calendar views, `SearchableSelect`s,
6-month trend charts, KPI stat tiles, summary lists) all render
correctly with real data, in light and dark mode. No pagination
decision needed here — this page is scoped to one employee's month,
not org-wide.

**Batch E — `attendance/monthly`. Restyle done; the sort/filter
question is open (see below).** Hand-rolled `<h1>` → `PageHeader`; all
6 native `<select>`s (month, the header-row status filter, the
filter-row Status/Verification, and the reusable `FilterSelect` behind
Department/Designation/Type) → `SearchableSelect`; every hand-rolled
button (Export CSV, Finalize, Freeze, Reopen, Verify Month, Unverify
Month) → `ui/Button` with a semantic variant (`danger` for Freeze,
`success` for Verify); the reopen-info banner's hardcoded hex colors →
`--color-warning`/`--color-warning-bg`/`--color-warning-text`; full
token sweep. No API/write-endpoint changes. `eslint`/`tsc` unchanged
from baseline (1 pre-existing `set-state-in-effect`, plus 1 pre-existing
unused-var warning on `classNames`, neither touched).

Verified live: real org-wide data (22 employees × 30 days), sticky
columns, KPI row, `Button` variants, and the warning-toned reopen
banner all render correctly in light and dark mode.

**Noted, not fixed** (pre-existing logic quirk, found while restyling,
left untouched): the header row's status filter and the filter row's
own "Status" filter are two different controls bound to the *same*
`statusFilter` state — one offers month-status values
(OPEN/FINALIZED/FROZEN/READY_FOR_PAYROLL), the other offers day-status
values (present/absent/lop/...), so picking one silently makes the
other's own filter comparison meaningless. Pre-existing, not introduced
by this restyle; fixing it would change filtering behavior, out of
scope for a UI pass.

**Sort/filter query-param exception — not applied, holding for a
decision.** Unlike the Masters `DataTable`/`clientPaging` case this
exception was written for, this page never used `DataTable` — it's a
fully custom table, and it already fetches the complete month for
every employee in one call (`GET .../attendance/monthly?year&month`,
no pagination), so today's client-side search/department/designation/
type/status/verified filtering is filtering the real, complete dataset
— not silently under-counting a paginated slice. The actual scaling
risk is different: for a company with hundreds/thousands of employees,
that one fetch returns every employee's full month and renders one
`<tr>` with 30+ `<td>`s each, all at once, with no paging at all. Real
pagination (limit/offset) is a bigger change than what the CLAUDE.md
exception text authorizes ("sortBy/sortDir and filter query
parameters") — asking before building it.

**Batch F — `attendance/biometric`. Done.** The page's own hand-rolled
`Icon` map (8 inline SVGs), `Pill`, and `Card` components removed:
`PageHeader` for the header strip (date picker, month-status
`StatusBadge`, Reopen `Button` in `actions`); `SectionCard` for the three
cards (Device Sync, Bulk Upload, Latest Updated); `StatusBadge` for every
pill including the two hex-coloured table badges (Unmatched → `danger`,
BIOMETRIC source → `info`); `ui/Button` for all six hand-rolled buttons
(Test Connection / Sync Now / Reopen / View All / Download Template /
Parse & Import — `loading` spinners replace the "…ing" text swaps);
choose-file label → shared `FilePicker`; Source Tag `<select>` →
`SearchableSelect`; full token sweep (`--foreground`/`--surface`/
`--border`/`--accent`/`--success(-soft)`/`--danger(-soft)` → current
tokens). 969 → 844 lines.

The three write paths are untouched: `POST /api/biometric/import` (device
push + bulk-upload reshape, including the per-month `intime`/`outtime`
call split), the connection test `GET`, and the reopen `POST` (still
gated behind its `FormModal` reason field — unchanged). `eslint`/`tsc`
unchanged from baseline (2 pre-existing `set-state-in-effect` findings —
the two fetch effects, neither touched).

**Batch G — `shift-plan`'s grid restyle. Done.** Token sweep across the
calendar grid, toolbar, KPI strip and modal (`--foreground`/
`--surface(-muted,-hover)`/`--border`/`--accent(-soft)`/`--warning`/
`--danger`/`--background` → current tokens); the ‹/› text-glyph nav
buttons → `Icon name="chevron"` (rotated for prev, same as Batch D's
overview nav); the override-badge `✕` character → `Icon name="close"`;
the hand-rolled fixed-overlay edit modal → `ui/OverlayModal` (gains the
shared backdrop/Escape/close-button + sticky footer). Per-shift-code HSL
colors and `MoonIcon` kept — the shift-color system is a semantic-color
pattern (same call as Batch D's day-cell hexes), and there is no moon in
the icon registry. No write-path changes: the override POST/DELETE and
the Batch B `ConfirmDialog` are untouched. `eslint`/`tsc` unchanged from
baseline (1 pre-existing `set-state-in-effect`, the fetch effect).

## Verification

Same as Employees: `tsc`/`eslint` baseline check per batch, light+dark
mode check on the dev server, payload comparison (fetch stub, nothing
saved) for any write path whose request shape changes, and a live
round-trip on a throwaway/test record for anything with a confirm-dialog
added.
