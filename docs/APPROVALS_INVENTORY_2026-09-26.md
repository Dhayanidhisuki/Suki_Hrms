# Approvals module — inventory and batch plan

No code. Payroll is done (all 18 pages, Batches P-A–P-D). Approvals is
the next module per the agreed ordering — it also owns the 3
`/approvals/payroll/*` pages deferred out of the Payroll pass, so this
batch closes the last cross-module inconsistency.

## Nav leaves vs. pages on disk

~21 nav leaves under Approvals (Recruitment 4, Employees 5, Workforce 7,
History 1, Payroll 3, Visitor Pass 1, Learning 1). **18 page files
exist, ~3,190 lines.** Employee transfer/promotion/designation-change/
increment have no page (out of scope — nothing to restyle).

The module is healthier than Payroll was: most pages already import
from `@/components/ui` and most approval actions already go through a
`ConfirmDialog` or a remarks `FormModal` (an earlier partial pass).
Work is therefore light cleanup + a small confirm-gap batch, not
wholesale restyles.

## Per-page state

| Page | Lines | ui imports | Old tokens | `<select>` | ConfirmDialog | Writes | Gate state |
|---|---|---|---|---|---|---|---|
| `employees/confirmation` | 222 | 1 | 1 | 0 | yes | 2 | Gated |
| `history` | 257 | 1 | 9 | 1 | — | 0 | Read-only |
| `learning/nominations` | 161 | 2 | 3 | 1 | no | 1 | **Bare PATCH approve/return/reject/resubmit on row buttons** |
| `payroll/full-and-final` | 153 | 1 | 1 | 0 | no | 1 | **Bare manager-approve/approve/finance-verify one-clicks** — the same transitions Payroll P-B gated on `payroll/fnf`. Reject already collects a reason. |
| `payroll/salary-processing` | 159 | 1 | 1 | 0 | yes | 1 | Gated |
| `payroll/salary-revision` | 190 | 1 | 1 | 0 | yes | 2 | Gated |
| `recruitment/final-selection` | 130 | 1 | 1 | 0 | yes | 2 | Gated |
| `recruitment/hiring` | 133 | 1 | 1 | 0 | yes | 2 | Gated |
| `recruitment/joining` | 105 | 1 | 1 | 0 | no | 1 | Remarks `FormModal` is the gate — OK |
| `recruitment/offer` | 98 | 1 | 1 | 0 | no | 1 | **Bare PATCH "Close & Enable Joining" / "Mark Expired"** |
| `visitor/pass` | 5 | 0 | 0 | 0 | — | 0 | Thin wrapper on shared `GatePassList` — no work |
| `workforce/leave` | 311 | 1 | 3 | 0 | yes | 2 | Gated |
| `workforce/lom` | 354 | 1 | 3 | 0 | yes | 4 | Gated |
| `workforce/mispunch` | 276 | 1 | 3 | 0 | yes | 2 | Gated |
| `workforce/on-duty` | 252 | 1 | 3 | 0 | yes | 2 | Gated |
| `workforce/overtime` | 528 | 1 | 11 | 0 | yes×2 | 4 | Gated |
| `workforce/permission` | 326 | 1 | 5 | 0 | yes | 2 | Gated |
| `workforce/wfh` | 248 | 1 | 3 | 0 | yes | 2 | Gated |

## Confirm-dialog gaps (Batch A-B candidates)

1. `payroll/full-and-final` — `manager-approve`, `approve`,
   `finance-verify` fire on one click; these are the *same* transitions
   gated in `payroll/fnf` during P-B. Highest-priority gap for
   cross-module consistency. Reject keeps its existing reason capture.
2. `learning/nominations` — bare `APPROVE`/`RETURN`/`REJECT`/`RESUBMIT`
   row buttons; gate the negative transitions (`RETURN`/`REJECT`) at
   minimum, all four for consistency with sibling pages if cheap.
3. `recruitment/offer` — bare PATCH status changes; "Close & Enable
   Joining" unlocks a downstream workflow, "Mark Expired" ends the
   offer — confirm both.

## Sort/filter query-param exception

Exception text names Payroll, not Approvals — **the exception does not
apply here.** Do not add `sortBy`/`sortDir`/filters to approval
endpoints without asking first.

## Baselines

- `eslint src/app/approvals`: **24 problems** (16 errors, 8 warnings).
  Per-file: full-and-final 3, offer 2, joining 2, history 2, overtime 2,
  nominations 0 (measured at inventory time).
- `tsc --noEmit`: clean apart from the known stale `.next/types`
  `daily/verify` reference.
- Old tokens are thin (1–11 per file); only 2 native `<select>`s remain
  (history, nominations).

## Batch plan

- **Q-A — confirm gaps (3 pages). Done.** `payroll/full-and-final`:
  manager-approve/approve/finance-verify → `ConfirmDialog` naming the
  employee (same copy as `payroll/fnf`'s P-B gates); reject's
  `promptText` → `FormModal` reason field (same payload).
  `learning/nominations`: all four bare transitions (APPROVE/RETURN/
  REJECT/RESUBMIT) → `ConfirmDialog` naming employee + training; hex
  row buttons → `Button` variants, status → `StatusBadge`, `<select>` →
  `SearchableSelect`, error → `Alert`, `PageHeader`, `variant="card"`.
  `recruitment/offer`: both status PATCHes → `ConfirmDialog` ("Close &
  Enable Joining" names offer + candidate; "Mark Expired" explains the
  consequence); status pill → `StatusBadge`, `PageHeader`,
  `variant="card"`. eslint module total unchanged at 24; tsc clean;
  `window.prompt`/`confirm` in src/app/approvals: 0.
- **Q-B — light cleanup (14 pages). Done.** `PageHeader` on every page
  missing it (eyebrow "Approvals"); all `DataTable`s `variant="card"`;
  every `HIST_TONE`/`STATUS_TONE` hex map → `BadgeTone` maps +
  `StatusBadge` with original color semantics preserved
  (`pending_hr`→info, `cancelled`→neutral); hex row-action buttons →
  `Button` variants (or retokened link-style where sibling pages use
  that pattern); history's `<select>` → `SearchableSelect`; error/
  filter banners → `Alert`; unused `refetch`/`ConfirmDialog` imports
  dropped. Overtime's `SettlementPicker` radio-card `<button>` kept
  deliberately (role="radio"; `Button`'s centered flex would break it).
  Module eslint 24 → **19** (dead warnings cleared); tsc clean; zero
  old tokens / `<h1>` / `<select>` remain.
  **Approvals module complete — all 18 pages on the shared pattern;
  `window.prompt`/`confirm` count: 0.**

## Explicitly out of scope

- `src/app/workforce/leave/approval` — Workforce module's own page,
  already restyled in the Workforce pass.
- `src/app/ess/visitor-approval` — ESS module.
- `/api/**` — no endpoint changes.
- `masters/{approval-chain,recruitment-approval,joining-approval}` —
  Masters module, already done.
- 4 employee nav leaves with no page — nothing to restyle.

## Verification

Same as Payroll: `tsc`/`eslint` vs per-file baselines, light + dark mode
on the dev server, and every new `ConfirmDialog` verified by
**cancelling**, never completing the write.
