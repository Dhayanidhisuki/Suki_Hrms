# Payroll module — inventory and batch plan

No code. Workforce is done (all 16 pages, Batches A–G). This is the map
for Payroll, the next module per `CLAUDE.md`, built the same way as the
Employees and Workforce inventories: read everything first, batch the
work, one critique-and-commit round per batch.

## Nav leaves vs. pages on disk

25 nav leaves under Payroll (Processing 10, Statutory 5, Deductions 7,
Outputs 5 — `ready` on only 9 of them), plus two payroll pages linked
from Workforce → Benefits (`pms-incentive`, `double-machine`).

**18 page files exist, ~8,546 lines.** 13 nav leaves have **no page** —
out of scope for a UI redesign (nothing to redesign until built):
Processing's `leave-encashment` and `professional-tax`, all 5 Statutory
leaves (PF, ESI, PT, TDS, LWF), all 7 Deductions leaves, and Outputs'
`payslip-bulk`.

| # | Page (route) | Lines | Shared imports | State | Write paths |
|---|---|---|---|---|---|
| 1 | `processing/salary` | 885 | `DataTable, PageHeader, StatusBadge, SectionCard, Button, KPICard, KPIGrid, Stepper` + `PayrollDetailDialog` | Partially on pattern | `calculate`, `apply-benefit-rates`, `approve`, `lock`, `auto-payroll`, bulk `lines/bulk-status`, line `PATCH`, line `DELETE` (window.confirm), add-employee `POST` |
| 2 | `processing/additions-deductions` | 353 | 2 | Old tokens | adhoc `POST`, adhoc `DELETE` (window.confirm) |
| 3 | `processing/revision` | 768 | 4 incl. `ConfirmDialog`, `SearchableSelect` | Partial | `POST` create, `POST` `/{id}/{path}` workflow actions |
| 4 | `processing/arrears` | 318 | 2 | Old tokens, hand-rolled `<h1>`, hex status badge | `recalculate` POST per-row; `apply` POST gated by `ApplyModal` (must pick a run — already a form of confirm) |
| 5 | `processing/manual-arrears` | 164 | 2 (`FormModal`) | Old tokens | `approve` one-click; `reject` via `window.prompt`; `apply` via `window.prompt` for a raw run ID |
| 6 | `processing/bonus` | 611 | 3 incl. `ConfirmDialog` | Partial | `POST` create, `PUT` edit, `POST` `/{id}/{path}` |
| 7 | `processing/gratuity` | 453 | 4 incl. `ConfirmDialog`, `SearchableSelect` | Partial | `POST` create, `POST` `/{id}/{path}` |
| 8 | `processing/full-and-final` | 1 (re-export) | — | Re-exports `payroll/fnf` | — |
| 9 | `fnf` (F&F) | 560 | 11 | Partially on pattern | Every workflow action fires on one click: `manager-approve`, `submit`, `approve`, `finance-verify`, `mark-paid` (!), `reject`/`hold`/`reopen`/`cancel` via `window.prompt`, override `PATCH` |
| 10 | `processing/pms-incentive` | 1,391 | 1 (`useToast` only!) | Fully hand-rolled — largest gap to pattern | `saveConfig` (company-wide config), `bulkApplyCompany` (apply to whole company), `bulkAction` approve/hold, `deleteRecord` DELETE on icon click (no confirm), import upload |
| 11 | `processing/double-machine` | 1,390 | 0 | Fully hand-rolled | `bulkStatus` approve/hold/return on selected, `deleteRecord` DELETE on icon click (no confirm), `confirmImport` bulk POST (has a validate→confirm step in-page), export CSV/Excel |
| 12 | `processing/salary/bulk-adhoc` | 261 | 2 | Partial | `runUpload` — loops `POST adhoc` per CSV row (bulk write; has ready/validate status per row) |
| 13 | `outputs/payslip` | 186 | 2 (`FormModal`, `PayslipView`) | Partial | adhoc `POST`, adhoc `DELETE` |
| 14 | `outputs/bank-file` | 166 | 0 | Old tokens | None — fetch/generate only |
| 15 | `outputs/summary` | 216 | 0 | Old tokens | None — read-only summary |
| 16 | `outputs/reconciliation` | 214 | 0 | Old tokens | None — read-only |
| 17 | `loans` | 201 | 2 | Old tokens | `approve` one-click; `reject` via `window.prompt`; `disburse` POST (money write, has a ref-input step) |
| 18 | `tds/declarations` + `tds/annual-summary` | 180 + 228 | 2 + 0 | Old tokens | declarations `POST` approve/reject per-row |

## Confirm-dialog / prompt gaps (Batch P-B candidates)

Same rule as Workforce Batch B: irreversible or company-wide writes get
a `ConfirmDialog`; routine per-row Approve (already gated by a reason
`FormModal` or a workflow step) does not.

**Clear gaps — money/bulk/irreversible firing on one click:**

1. **`salary` — `auto-payroll`** generates payroll lines for the whole
   run; **`approve`** and **`lock`** change the run's lifecycle on one
   click (lock is the point of no return); **`calculate`** /
   `apply-benefit-rates` recompute every line; bulk `bulk-status` on N
   selected lines; line `DELETE` via `window.confirm`.
2. **`fnf` — `mark-paid`** marks a settlement paid (money done);
   `approve`/`reject`/`finance-verify`/`reopen`/`cancel` fire on one
   click; reasons collected via `window.prompt`.
3. **`pms-incentive` — `bulkApplyCompany`** applies incentive config to
   the whole company; **`bulkAction` approve/hold** on N rows;
   **`deleteRecord`** DELETE on a bare icon click (exactly the
   shift-plan override-delete shape Batch B fixed); `saveConfig`
   company-wide.
4. **`double-machine` — `bulkStatus`** approve/hold/return on N rows;
   **`deleteRecord`** DELETE on a bare icon click; **`confirmImport`**
   bulk POST (in-page validate→confirm exists — check whether the final
   click should name the file/count like `bulk-shift-upload` got).
5. **`manual-arrears` — `apply` via `window.prompt` for a raw run ID**
   (worst UX in the module — typing a numeric ID blind); `approve`
   one-click; `reject` via `window.prompt`.
6. **`loans` — `disburse`** (money write); `approve` one-click;
   `reject` via `window.prompt`.
7. **`additions-deductions`** — adhoc `DELETE` via `window.confirm`.
8. **`bulk-adhoc` — `runUpload`** loops `POST adhoc` across CSV rows —
   check whether Apply needs a `ConfirmDialog` naming row counts
   (same shape as `leave/entry`'s bulk import in Workforce Batch B).

**All `window.confirm`/`window.prompt` calls in the module** (all
pre-design-system; the ConfirmDialog/FormModal pattern replaces them):
`fnf` ×7 (`promptText`), `loans` ×1, `manual-arrears` ×2, `salary` ×1,
`additions-deductions` ×1.

## Sort/filter query-param exception

Payroll is named in the CLAUDE.md exception — but check per page:
`pms-incentive` already fetches with `limit=1000` + server-side
`search`/`status`/`financialYear` params (partially there);
`salary` is run-scoped (bounded by headcount per run); `double-machine`
fetches with query params already. Per-page decision during the
batches — default behavior unchanged when params absent, allowlisted
sort fields only, no write-endpoint changes.

## Baselines

- `eslint src/app/payroll`: **43 problems** (38 errors, 5 warnings) —
  overwhelmingly the same `react-hooks/set-state-in-effect` fetch-effect
  pattern tracked through every module. Record per-file counts when a
  batch touches a file; 0 new allowed.
- `tsc --noEmit`: clean apart from the known stale `.next/types`
  reference to the deleted `daily/verify` route (pre-existing, noted in
  every worklog).
- Token audit: heaviest old-token files are `pms-incentive` (~124 hits),
  `double-machine` (~101), `salary` (~59), `revision` (~55), `bonus`
  (~36), `tds/annual-summary` (~33), `arrears` (~31), `gratuity` (~31).
- Native `<select>`s: `pms-incentive` 7, `double-machine` 7, `revision`
  3, `salary` 2, `additions-deductions` 2, `bonus` 2, `bank-file` 2,
  `arrears`/`gratuity`/`reconciliation`/`summary` 1 each.

## Batch plan

Same ordering rule — cheapest/lowest-risk first, the two 1,390-line
hand-rolled pages last and separate:

- **P-A — light cleanup (11 pages). Done.** `manual-arrears`,
  `bulk-adhoc`, `outputs/payslip`, `outputs/bank-file`,
  `outputs/summary`, `outputs/reconciliation`, `loans`,
  `tds/declarations`, `tds/annual-summary`, `additions-deductions`,
  `arrears` — token sweep, `<select>` → `SearchableSelect`, hand-rolled
  buttons → `ui/Button`, `PageHeader`/`SectionCard`/`variant="card"`
  where missing, hex badges → `StatusBadge`, stat tiles →
  `KPICard`/`KPIGrid`, error boxes/banners → `Alert`, hand-rolled
  overlays → `OverlayModal` (arrears' ApplyModal + MonthDetailModal,
  tds declarations' reject dialog, loans' disburse dialog →
  `FormModal`), `FilePicker` on bulk-adhoc. The three
  `window.confirm`/`prompt` calls on these pages are gone:
  additions-deductions' adhoc delete → `ConfirmDialog`; loans' +
  manual-arrears' reject reasons → `FormModal`; manual-arrears' blind
  "type a run ID" apply → a real run-picker (`FormModal` select fed by
  `GET /api/payroll/runs`, DRAFT/CALCULATED only — same shape as
  arrears' picker). `eslint` module total unchanged at 43 (all
  pre-existing); `tsc` clean.
- **P-B — confirm-dialog gaps. Done.** `salary`: Auto Payroll,
  Approve, Lock, Recalculate, Apply Canteen/Petrol, bulk Mark
  Complete/Processed and line delete all gate through one
  `ConfirmDialog` (bulk HOLD already had its reason dialog — its gate).
  `fnf`: all `promptText` calls gone — reason-capture (reject ×3, hold,
  reopen, cancel, clearance-override, save-overrides) now flows through
  a shared `FormModal`; mark-paid got a `FormModal` with optional
  payment-reference (payload unchanged, shows net payable in the field
  label); manager-approve/submit/approve/finance-verify/complete each
  got a `ConfirmDialog` naming the employee. `pms-incentive`: 4 gates —
  bare icon-delete (names the record), bulk approve/hold (names count),
  bulkApplyCompany (names scope + period), saveConfig (names FY).
  `double-machine`: 3 dialogs — delete (names record), bulk
  approve/hold/return (names count), import (names file + row count,
  "can't be bulk-undone"). `bulk-adhoc`: Apply N rows → `ConfirmDialog`.
  `loans` disburse was already gated by P-A's `FormModal` (ref input).
  **Every `window.confirm`/`window.prompt` in `src/app/payroll` is gone.**
  eslint module total unchanged at 43; tsc clean. Writes gate only
  *when* they fire — same endpoints, bodies, and refetches.
- **P-C — `salary` + `revision` + `bonus` + `gratuity` + `fnf`. Done.**
  `salary`: hold/summary/add-employee dialogs → `OverlayModal`
  (add-employee's select → `SearchableSelect`), error banner → `Alert`,
  full token sweep; the month|year segmented picker kept as-is (a
  compact pill, not a form-field select). `revision`: `STATUS_COLORS`
  hex table → `revisionTone()` + `StatusBadge`, AddRevision +
  ReasonModals → `OverlayModal` (selects → `SearchableSelect`, inputs
  → `form-control`), row actions → ghost `Button`s, `PageHeader`.
  `bonus` + `gratuity`: same treatment — `STATUS_TONES`, all dialogs →
  `OverlayModal`, filters → `SearchableSelect`, `PageHeader`/`Alert`/
  `variant="card"`; bonus' conditional checkboxes kept (converting to
  DataTable's selectedKeys would change logic). `fnf`: token sweep on
  the detail overlay's shell — it stays hand-rolled deliberately:
  OverlayModal renders at z-[60] and the P-B ConfirmDialog/FormModal
  dialogs fire from inside it at z-50, so converting it would bury the
  confirms. Module lint unchanged at 43; tsc clean.
- **P-D — `pms-incentive` (1,391→1,264) + `double-machine` (1,390→1,369). Done.**
  Both pages' last fully-hand-rolled UI brought onto the pattern.
  `pms-incentive`: `PageHeader` (role pill → `StatusBadge neutral`),
  config card → `SectionCard` with `SearchableSelect`-backed local
  Select, the 16-column hand-rolled grid → `DataTable variant="card"`
  (selection via `selectedKeys`, actions via `renderRowActions`, the
  `sno` index preserved through a `GridRow` memo), Add/Edit + Import +
  duplicate popups → `OverlayModal` (nested layer for the popup over
  the import modal), `FilePicker`, `form-control` inputs, bucket/status
  hex maps → `STATUS_TONES`/`BUCKET_TONES` + `StatusBadge` with the
  same color semantics. `double-machine`: `PageHeader` (CSV/Excel
  exports → `Button` + `Icon`), filter card → `SectionCard` with all
  `<select>`s → `SearchableSelect`, `STATUS_COLORS` → tones, records
  table retokened in place (checkbox selection semantics can't map to
  DataTable's model), all dialogs → `OverlayModal`. Both files: zero
  fetch-line diffs, `eslint` at baseline (0 and 2), the P-B
  `ConfirmDialog` gates verbatim.
  **Payroll module complete — all 18 existing pages on the shared
  pattern; `window.confirm`/`window.prompt` count in src/app/payroll:
  0; only deliberate `<select>` left is salary's segmented month|year
  pill.**

## Explicitly out of scope

- `/approvals/payroll/*` (3 pages, ~500 lines) — belongs to the separate
  Approvals module (14 pages); restyling 3 in isolation recreates the
  inconsistency this redesign removes. Deferred to an Approvals pass.
- The 13 nav leaves with no page — nothing exists to redesign.
- `/reports/*` payroll reports — separate Reports module.
- API routes, write endpoints, schema, RBAC — unchanged per CLAUDE.md.

## Verification

Same as Workforce: `tsc`/`eslint` baseline check per batch, light + dark
mode on the dev server, payload comparison via fetch stub for any write
path whose request shape changes, and — because these are money pages —
every new `ConfirmDialog` verified by **cancelling**, never completing
the real write.
