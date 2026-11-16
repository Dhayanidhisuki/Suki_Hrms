# Reports — move / hide columns, and exports follow the screen (plan, 2026-11-14)

## What Suresh asked for
In every Reports table, the user can move a column (e.g. 1st → 2nd) and the
export (CSV / Excel / PDF) comes out in the **same order** as the screen.

## Decisions (agreed 2026-11-14)
| Question | Answer |
|---|---|
| How to move | **Drag the header** left/right, **plus a "Columns" button** (up/down arrows, Reset to default) |
| Hide columns too | **Yes.** Tick box per column in the same menu. Export = exactly what's on screen, in that order |
| Server-built exports | **Yes, change the export APIs** (read-only, one shared helper). No new parameter = file exactly as today |
| Scope | **Reports module only** (59 pages under `src/app/reports`). Learning/Recruitment report pages and other tables later, if wanted |

## Defaults I'll use (say if you want different)
- The order and hidden columns are **remembered per user, per report, in the browser**. Another PC or browser starts with the default order. (Saving it in the database would need a schema change, so not now.)
- **Pinned columns** (Emp ID / Name, which stay put while scrolling) stay first and can't be dragged. Tick-box column and row action buttons also stay fixed.
- At least one column must stay visible.
- Data, totals and sorting don't change; only the column order and which columns show.
- **Fixed-format files keep their fixed order**, because a government portal, bank or accountant expects that exact layout:
  ECR 2.0, ESI MC file, TDS 24Q, bank upload / Salary to Bank file, payslip PDF, bank letter PDF, F&F PDF, Salary JV voucher.
  Their screens can still be rearranged; only the file stays fixed. The export button will say so in a tooltip.
- Columns that exist **only in the export** (e.g. Payroll Detail's attendance days next to paid days) stay in the file, placed after the screen columns.

## Where things stand today (checked)
- 59 report pages. About 45 tables use the shared `DataTable`; a few draw their own `<table>` (Attendance Statement, Budget Comparison, Salary JV, Employee Dossier, OT 360).
- `DataTable` has **no** column move or hide today.
- Exports: about **40 are built on the server** (37 API routes: mostly CSV, a few Excel, 5 PDFs with tables), about **15 in the browser** (`exportCsv` / `exportXlsx`).
- Server CSV headers are labels (e.g. "Payable Days"), not the screen column keys, so each report needs a small key → export-header map.

## Phases

### Phase 1 — Move / hide in `DataTable` (one component, all report tables get it)
- `src/components/ui/DataTable.tsx`: new opt-in props `columnPrefsId` (turns it on + storage key) and `onColumnsChange` (tells the page the current visible order).
- Drag headers (native drag and drop, no new library), drop marker between columns.
- "Columns" button next to the search/filters: list with tick box, ↑ / ↓, "Reset to default".
- Small hook `useColumnPrefs(reportId, columns)` in `src/hooks/`: reads/writes browser storage safely (works if storage is blocked), ignores columns that no longer exist, adds new columns at their default place.
- Turn it on through the Reports layout so every report `DataTable` gets it without editing each page's table.

### Phase 2 — Browser-built exports follow the screen (~15 pages)
- Shared helper `orderExportRows(rows, visibleOrder, keyToHeader)` in `src/lib/`.
- Each page that calls `exportCsv` / `exportXlsx` passes its rows through it.

### Phase 3 — Server-built exports follow the screen (~40 exports, 37 routes) — approved API change
- Shared helper in `src/lib/reportColumns.ts`: `applyColumnOrder(headers, rows, colsParam)` — reorders and drops columns by header label; unknown names are ignored, so nothing can be injected.
- Each export route: read optional `cols` from the URL and call the helper just before building the CSV / Excel / PDF table. **No `cols` = today's file, byte for byte.** No auth, query, data or response-shape change.
- Each page adds `cols=` (its screen order mapped to export headers) to the export URL.
- The 5 table PDFs (Leave Summary, Comp-off, Performance Incentive, Leave, register PDFs) get the same treatment; fixed-format files above are skipped.

### Phase 4 — Reports with their own `<table>`
- Attendance Statement, Budget Comparison, Employee Dossier, OT 360: move onto `DataTable` where the layout allows, so they get Phase 1–3. Salary JV stays as the fixed voucher layout.

### Phase 5 — Check
- Typecheck + existing tests.
- In the app (needs you logged in on the Browser pane): on about 8 reports across Payroll, Statutory, Finance, Attendance, Employee, Visitor — move and hide columns, reload (order kept), Reset, export CSV/Excel/PDF and open them to confirm the order matches.
- Export with no changes = identical to today's file (compare against a file saved before the change).
- Fixed-format files unchanged.

## Order of work
Phase 1 → 2 → 3 (in batches by area: Payroll, Statutory, Finance, Attendance, Employee/Business/Visitor/Performance) → 4 → 5. Nothing committed until you say so.

## Progress (2026-11-14, nothing committed)

**Phase 1 — done** (typecheck + lint; in-app check skipped at Suresh's request).
- Found that every report already had a **Columns** button for hiding (`src/components/ui/ReportColumnPicker.tsx`, wraps all reports in `src/app/reports/layout.tsx`). Ordering was added to it rather than building a second picker.
- `ReportColumnPicker.tsx`: ↑ / ↓ per column, **Reset** (order + hidden), "Pinned" tag, tip line. Order saved in browser storage `report-column-order:<path>`; hidden stays in `report-columns:<path>` (old saved choices still work — the table key is built from the default order via `data-col-index`).
- `DataTable.tsx`: reads the order through `useReportColumnOrder()` (null outside Reports → no change elsewhere); header drag with a drop marker; tags headers with `data-col-id` / `data-col-index` / `data-col-pinned`.
- Limits: only `DataTable` tables can be reordered (plain `<table>` reports hide only — Phase 4). A report with no filter row gets no Columns button (unchanged rule), so it can't be rearranged either.

**Phase 2 — done** (typecheck, lint no new errors, 11 new helper tests, all 960 unit tests pass).
- New `src/lib/reportExportOrder.ts` (+ test): matches file columns to screen columns by name (case/punctuation ignored, repeated names like BASIC matched in turn, per-page aliases). File-only columns travel with the column on their left; leading ones (Sl No) stay first. **Until the user moves a column the file keeps its own order** and only hidden columns are dropped — so an untouched report exports exactly as before.
- `useReportExportOrder()` (in the picker file) → `table()` for CSV header+rows, `objects()` for Excel row objects, `sheet()` for register sheets (moves widths, number formats, totals; keeps the TOTAL label first).
- Wired (13 reports): Attrition, Bonus, Budget, Arrears, Salary Revision / Increment / Revised Salary, Employee Summary / Birthday / KYC, F&F (Excel), Performance Incentive (Excel), Goal Coverage (Excel), Leave Summary (CSV + Applications/Balances sheets), Comp-off (Summary sheet), Salary Statement (CSV + Excel), OT & Other Incentive (CSV + Excel, all 3 views).
- Not wired, on purpose: Arrears "Arrear Sheet (KUN)" and every other server download (Phase 3); Comp-off Transactions and Leave "By Leave Type" sheets (no matching screen table).
- Limit: on a tabbed page (Leave Summary) a sheet follows its table only while that tab is on screen; the other tab's sheet keeps its default order.

**Phase 3 — done** (typecheck, lint no new errors, 15 helper tests, all 964 unit tests pass; route integration tests can't run — TESTCO tenant not seeded in this DB).
- Page adds `?cols=<json>` (screen layout of customised tables only) via `useReportExportOrder().url(href, { table? })`; nothing customised → URL unchanged. Route reads it with `screenTablesFrom(searchParams)` (size-capped, type-checked, malformed → ignored) and arranges with `arrangeTable` / `arrangeIndexes` (TOTAL rows move with their columns) / `arrangeList` (PDF column lists). No `cols` → same arrays, same joins → same file.
- Wired (route + page): Attendance Summary; Comp-off summary CSV + PDF; Leave Summary PDF; Overtime summary CSV; OT Justification; OT Comparison (+ Grand Total); Exceptions; Payroll Detail (summary + full); Double Machine (summary + detail); OT (summary + detail); PT Slab; Reconciliation; Cost Centre, General Ledger, Salary Overhead, Unpaid Salary & OT; Budget Comparison; Project Cost (3 views); Comparison Statement; Department-wise Salary; Salary Comparison; PF / ESI / ESI Return / LWF / TDS registers; ESI & PF Comparison (FY); Quarterly TDS.
- Kept fixed, on purpose: ECR, ESI MC, LWF filing, TDS 24Q, Salary to Bank, Salary JV, payslip / bank letter / F&F PDFs, Arrear Sheet (KUN), Performance Incentive PDF (hand-positioned register layout), Comp-off / Overtime per-day detail files (no matching screen table).
- Skipped for now: **ATM List** (waits on the F6 decision — is it a payout list or a payment file?), Payroll Summary (Metric/Amount list + plain table), Headcount (API shared with dashboards).

**Phase 4 — done** (typecheck, lint clean, 964 unit tests pass; not seen in the app).
- Only real candidate was **OT 360** (`src/components/reports/OtDetail360.tsx`, shown on Attendance → Overtime): "OT by employee" and "OT day by day" are now DataTables (same colours, row click still opens the person), so they can be moved / hidden. `OtDayTable` is also used inside the HR table's expanded rows; there it's a nested table, which the Columns picker deliberately ignores, so it just shows in the shared table style.
- Left as they are:
  - **Budget Comparison** — the plain table is the budget *entry form* (inputs), not a report table.
  - **Attendance Statement** — the main table was already a DataTable; its CSV is the per-day detail, which has no matching on-screen table, so the file keeps its order.
  - **Employee Dossier** — a one-employee statement laid out like the legacy dossier sheet: six small sections with columns that change per employee (salary heads by year) and a multi-sheet Excel. Not converted; can be done if wanted.
  - **Salary JV** — fixed voucher layout.

## Still open from earlier (not part of this plan)
The reports pay-rule decisions (Gross/ESI wages, TN PT, LWF, ATM list, flat deductions, JV mapping, posted-run guards, leavers) — see Part 7 of `REPORTS_AUDIT_TRAIL_2026-11-14.md`. Paused when this request came in.
