# Employee profile (`/employees/[id]`) — inventory and batch plan

No code. `src/app/employees/[id]/page.tsx` is 2,952 lines plus five
components under `src/components/employees/` (837 lines) it delegates to.
This is the map for splitting its redesign into separately committed
batches, per `docs/UI_REDESIGN_MASTERS.md`.

## The 15 tabs

`ProfileTabForm` (in-page, lines 165–327) is the generic "view grid → Edit
→ Save/Cancel" form: fetches `fetchUrl`, renders `Field`s, `PUT`s the whole
tab's values to `saveUrl`, tracks its own `dirty` flag and reports it up
via `onDirtyChange`. `RepeatableListTab` (shared component) is the generic
list-of-rows tab: `DataTable` + `FormModal` add/edit + `ConfirmDialog`
delete, each row its own `POST`/`PUT`/`DELETE` — no page-level dirty state.

| # | Tab | Built from | Writes | Save model | Reports dirty to page? |
|---|---|---|---|---|---|
| 1 | Basic Details | `ProfileTabForm` → `/basic` | `PUT` | own Edit/Save | yes |
| 2 | Personal Details | `ProfileTabForm` ×2 (`/personal`, `/contact`) + `RepeatableListTab` (`/emergency-contacts`) | `PUT` ×2, row CRUD | two independent Saves + per-row | yes (the two forms) |
| 3 | Job Profile | `ProfileTabForm` → `/job-profile` + `JobHistorySection` (in-page, ~190 lines: job history table + `LifecycleChangeModal` → `POST /lifecycle/job-change`, `/lifecycle/transition`) | `PUT`, `POST` | own Save; lifecycle changes via their own modal | yes (form only) |
| 4 | Salary Details | `EmployeeSalaryTab` (in-page, **760 lines**, 860–1619) + `EmployeeCtcTab` (in-page, 317 lines) + `EmployeeCtcComponentsSection` (149 lines) | `POST /salary`, `POST /ctc`, `POST`/`DELETE /ctc/components/{id}`, `POST`/`DELETE /deduction-exclusions` | several independent saves, per-component rows, toggles | **no** |
| 5 | Education & Experience | `RepeatableListTab` ×2 (`/education`, `/experience`) | row CRUD | per-row modals | n/a |
| 6 | Passport | `ProfileTabForm` → `/passport` | `PUT` | own Save | **no** (`onDirtyChange` not passed) |
| 7 | Dependents | `RepeatableListTab` (`/dependents`) | row CRUD | per-row modals | n/a |
| 8 | Benefits | `EmployeeBenefitsTab` (in-page, 113 lines) — checkbox list | `PUT /benefits` | own Save | yes |
| 9 | Assets | `RepeatableListTab` (`/assets`) | row CRUD | per-row modals | n/a |
| 10 | Skill Matrix | `RepeatableListTab` (`/skills`) | row CRUD | per-row modals | n/a |
| 11 | Training | `EmployeeTrainingTab` (in-page, 60 lines) | none | **read-only** | n/a |
| 12 | KYC & Statutory | `ProfileTabForm` → `/kyc` + `KycRevealPanel` (in-page, 157 lines; masked values, `/kyc/reveal`) | `PUT` | own Save | **no** (`onDirtyChange` not passed) |
| 13 | Documents | `EmployeeDocumentsTab` (shared, 160 lines) | upload/delete via its own calls | per-document | n/a |
| 14 | KPI / KRA | `EmployeeKraTab` (shared, 221 lines) | its own | its own | n/a |
| 15 | Activity | `EmployeeActivityTab` (in-page, 31 lines) | none | **read-only** | n/a |

Also on the page, outside the tabs: the header (avatar via
`EmployeeAvatarUpload`, name, codes, `StatusPill`, `LifecycleBadge`,
prev/next `SiblingNav`), the hand-rolled tab strip, and the
`?tab=` URL param that selects the active tab on load.

**There is no shared Save.** Every editable tab saves itself; Salary has
several independent saves inside one tab. Read-only: Training, Activity.

## The existing unsaved-changes guard vs the new `FormModal` one

Page level (lines 2316–2361): `activeTabDirty` is set by whichever
`ProfileTabForm`/`EmployeeBenefitsTab` is mounted. Switching tabs while
dirty shows a native `window.confirm('You have unsaved changes on this
tab. Discard them and switch tabs?')`; a `beforeunload` handler is armed
while dirty. Inside `ProfileTabForm`, Cancel shows a second native
`window.confirm('Discard unsaved changes?')`.

Compared with `FormModal` (2026-09-25): same intent, three differences.
(1) It's a browser `window.confirm`, not the styled `ConfirmDialog` — the
only two `window.confirm`s left in the redesigned modules. (2) Coverage is
uneven: Passport and KYC forms never pass `onDirtyChange`, so leaving
those tabs mid-edit discards silently, with no prompt and no `beforeunload`;
Salary/CTC has multiple editable panels and reports nothing. (3) The
`Field`-level inline errors `FormModal` gained are absent — a failed
`PUT` surfaces the first Zod field error in a toast only.

**Proposal for the guard:** keep the mechanism (it's the right shape —
one dirty flag per mounted tab, checked on tab switch and on unload) and
swap the two `window.confirm`s for `ConfirmDialog`, then close the
coverage gap by passing `onDirtyChange` on Passport and KYC and giving
Salary's panels the same flag. That's a per-batch change, done as each
tab is touched, not one big switch.

## Batch plan — each its own critique round and commit

Ordered so the shared plumbing lands first and the riskiest, most
financially sensitive tab lands last with the most precedent behind it.

**Batch A — shell and guard (page-level only, no tab content).**
Header → `PageHeader`-style strip with the avatar, `StatusBadge` instead
of `StatusPill`/`LifecycleBadge` hex, `Button` for the actions,
`SiblingNav` on tokens; the hand-rolled tab strip → the shared `Tabs`
(keeping `?tab=` sync and the dirty-check-on-switch); both
`window.confirm`s → `ConfirmDialog`. `ProfileTabForm` gets `Field`
inline errors from a failed `PUT` (the field errors are already parsed).
Touches ~250 lines of page + `ProfileTabForm`. Verifiable on any
employee with no writes.

**Batch B — the simple form tabs: Basic, Personal, Passport, KYC.**
All `ProfileTabForm`; payload-compare each `PUT` before/after without
saving (same stub technique as the wizard). Pass `onDirtyChange` on
Passport and KYC. `KycRevealPanel` restyle (masked-value reveal is a
permission-gated read — restyle only). Two `ProfileTabForm` on Personal
+ the emergency-contacts list.

**Batch C — the list tabs: Education & Experience, Dependents, Assets,
Skill Matrix, plus Documents.** All `RepeatableListTab` — one shared
component, so this is mostly a `RepeatableListTab` pass (it already uses
`DataTable`/`FormModal`/`ConfirmDialog`; needs `variant="card"`, tokens,
`Icon`) plus `EmployeeDocumentsTab`'s two hex values. Row-modal payloads
compared on one tab as representative.

**Batch D — Job Profile + Benefits + the read-only tabs (Training,
Activity, KPI/KRA).** Job Profile is a form plus `JobHistorySection` and
`LifecycleChangeModal` — the modal drives lifecycle transitions
(`/lifecycle/transition`, `/lifecycle/job-change`), so it gets the Run
Credit treatment: catalogue what each transition does, restyle, and
confirm any that has no confirmation. Benefits is a checkbox list with
one `PUT`. The three read-only tabs are shell-only.

**Batch E — Salary Details, on its own.** 1,226 in-page lines across
`EmployeeSalaryTab`, `EmployeeCtcTab`, `EmployeeCtcComponentsSection`,
with computed previews (`computeDeductionsShared`, bonus projection) and
five write endpoints including deletes and deduction-exclusion toggles.
Restyle only; every number shown must match before/after on the same
employee; every write payload compared without saving; a `ConfirmDialog`
proposed for any delete/toggle that lacks one. Needs its own critique
round with screenshots of a real employee's salary tab.

Batches B and C are independent of each other and could go in either
order; A must come first (the `Tabs`/guard swap is what every later batch
sits inside); E last.

## Baseline
`eslint`: 10 problems — 9 are the tracked `set-state-in-effect` pattern
(one per tab fetch), 1 is the `<img>`/`next/image` warning on the avatar.
`tsc` clean. No `lucide`/`Icon` use anywhere on the page (13 `×`, 3 inline
`<svg>`; `components/employees/SectionCard.tsx` has 14 more inline SVGs);
9 hex literals on the page, 2 in `EmployeeDocumentsTab`.
