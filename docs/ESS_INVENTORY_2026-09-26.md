# ESS (Employee Self-Service) module — inventory and batch plan

No code. Reports is done (all 18 real pages, Batches R-A–R-D). ESS is
the final module — the only surface left. Different audience from the
admin modules: these are the pages *employees* use daily, so
confirm-dialog discipline here is about protecting employees' own
requests (cancel/withdraw/delete), not admin money-flow.

## Nav leaves vs. pages on disk

~23 nav leaves across ESS home/services/profile/visitors groups.
**22 page files exist, ~6,840 lines.** No missing-page gaps worth
noting — ESS nav is nearly all `ready`.

## Module character

- Employee-facing; page chrome likely differs from the admin shell
  (no `PageHeader` at all module-wide except `fnf`) — the inventory
  pass and batch work should adapt the pattern (PageHeader without an
  admin eyebrow, or a lighter header) rather than force admin chrome.
- **Zero `ConfirmDialog` module-wide** with 21 write endpoints across
  ~13 pages — but most writes are *request submissions* behind
  forms/modals (self-gating). The real gaps are the bare destructive/
  negative actions:
  - `leave` — `confirm('Cancel this leave application?')` → `ConfirmDialog`
  - `visitor-approval` — `confirm('Approve this visitor pass?')` + a
    reject POST → `ConfirmDialog` (+ reason capture if the API takes one)
  - `documents` — bare `POST /withdraw` one-click → `ConfirmDialog`
  - `profile` — bare `DELETE` emergency-contact one-click → `ConfirmDialog`
- ~450 old-token/hex hits; 10 native `<select>`s.
- 2 pages already use `PageHeader` (`fnf` — the closest-to-done page).

## Per-page state

| Page | Lines | ui | PageHeader | tok/hex | `<select>` | writes | Notes |
|---|---|---|---|---|---|---|---|
| `fnf` | 92 | 2 | yes | 3 | 0 | 0 | Mostly done |
| `benefits` | 123 | 1 | no | 11 | 0 | 0 | Read-only |
| `wfh` | 141 | 1 | no | 7 | 0 | 1 | Request form is the gate |
| `on-duty` | 150 | 1 | no | 7 | 0 | 1 | Request form |
| `shift-change` | 159 | 1 | no | 14 | 0 | 0 | |
| `payslip` | 159 | 1 | no | 9 | 0 | 0 | |
| `holiday-calendar` | 159 | 1 | no | 18 | 0 | 0 | |
| `permission` | 191 | 1 | no | 15 | 0 | 1 | Request form |
| `visitor-approval` | 230 | 1 | no | 16 | 0 | 2 | **native confirm + reject** |
| `announcements` | 239 | 1 | no | 14 | 0 | 1 | mark-read POST is routine |
| `attendance` | 245 | 1 | no | 32 | 1 | 0 | |
| `ot-slip` | 249 | 1 | no | 20 | 2 | 0 | |
| `comp-off` | 261 | 1 | no | 18 | 0 | 1 | Request form |
| `documents` | 264 | 1 | no | 24 | 1 | 2 | **bare withdraw** |
| `profile` | 304 | 1 | no | 18 | 0 | 3 | **bare emergency-contact DELETE** |
| `loans` | 333 | 1 | no | 25 | 1 | 1 | Request form |
| `leave-encashment` | 336 | 1 | no | 31 | 1 | 1 | Request form |
| `visitor-request` | 336 | 1 | no | 30 | 0 | 1 | Request form |
| `leave` | 357 | 1 | no | 23 | 1 | 2 | **native confirm on cancel** |
| `income-tax` | 427 | 1 | no | 32 | 1 | 2 | Declaration submit + proof upload |
| `mis-punch` | 428 | 1 | no | 27 | 0 | 1 | Request form |
| `dashboard` | 791 | 0 | no | 67 | 2 | 0 | Biggest ESS page, no ui imports |
| `my-trainings` | 867 | 1 | no | 55 | 1 | 7 | Check-in/enroll/drop flows |

## Sort/filter query-param exception

Exception text names Payroll — **does not apply.** Client-side
filtering stays client-side.

## Baselines

- `eslint src/app/ess`: **28 problems** (26 errors, 2 warnings).
- `tsc --noEmit`: clean apart from the known stale `.next/types`
  `daily/verify` reference.

## Batch plan

- **E-A — confirm gaps (4 pages). Done.** `leave`: cancel →
  `ConfirmDialog` naming leave type + dates + day count (native
  `confirm()` gone). `visitor-approval`: full conversion —
  `PageHeader` (eyebrow "Self Service"), `DataTable variant="card"`,
  `STATUS_TONE` → `BadgeTone`, Button row actions, approve →
  `ConfirmDialog` naming pass no + visitor + date, the hand-rolled
  reject modal → `FormModal` reason field (same `{reason}` payload).
  `documents`: withdraw → `ConfirmDialog` naming type + filename.
  `profile`: emergency-contact DELETE → `ConfirmDialog` naming the
  contact. Module eslint 28 → **26**; tsc clean; `confirm()`/
  `window.prompt` in src/app/ess: 0.
- **E-B — light pages (8). Done.** `fnf` (polish), `benefits`, `wfh`,
  `on-duty`, `shift-change`, `payslip`, `holiday-calendar`,
  `permission` — `PageHeader` eyebrow "Self Service", `DataTable
  variant="card"`, hex maps → `BadgeTone`, `KPICard` tiles, `Spinner`.
  visitor-approval was completed inside E-A's full conversion.
- **E-C — mid pages (10). Done.** `announcements`, `attendance`,
  `ot-slip`, `comp-off`, `documents`, `profile`, `loans`,
  `leave-encashment`, `visitor-request`, `leave` — same treatment;
  comp-off/leave-encashment modals → `OverlayModal` (form+onSubmit
  verbatim via `form=` attr); expandable tables retokened in place.
- **E-D — large pages (4). Done.** `income-tax` (SectionCard panels,
  `FilePicker` proof upload — `fileRef`→`file` state swap required by
  the component API, request body identical), `mis-punch` (OverlayModal
  request form, Alert info/warning panels), `dashboard` (zero→full
  ui bring-up: 8 `.card` panels → `SectionCard`, 6 stat tiles →
  `KPICard`, 2 selects → `SearchableSelect`, tab strips → `Tabs`),
  `my-trainings` (gate audit: all 7 write flows are routine
  self-service actions — enroll/check-in/feedback/eval/request — no
  destructive actions exist, correctly stays at 0 `ConfirmDialog`s).
  **ESS module complete — all 22 pages on the shared pattern; module
  eslint 28 → 26; tsc clean; zero old tokens/selects/hex remain;
  `confirm()`/`window.prompt` count: 0.**

ESS page-chrome guidance for batch agents: keep the existing page
layout shell — `PageHeader` is welcome where the page has a hand-rolled
h1, but do NOT force admin-style eyebrows ("Payroll"/"Approvals") onto
employee pages; use a plain title + description instead.

## Explicitly out of scope

- `/ess/profile` 403 — RBAC, noted not fixed.
- `src/app/ess/visitor-approval` — it IS in scope here (it's the
  visitor-side approval page inside ESS; the `/approvals/visitor/pass`
  wrapper is a different leaf).
- `/api/**` — no endpoint changes.

## Verification

Same as before: `tsc`/`eslint` vs per-file baselines, both color modes,
new `ConfirmDialog`s verified by **cancelling**, never completing the
write.
