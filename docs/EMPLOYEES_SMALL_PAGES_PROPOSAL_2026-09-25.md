# Employee Activity, Confirmation, Exit Form — critique and proposal

**Status: built and committed** — `59842ed` (Employee Activity — shell
pass), `116f2cb` (Pending Confirmations — restyle only, workflow
untouched), `3bca07c` (Exit Form — confirm before Record Separation, live
clearance status). This doc was never updated to say so at the time;
recorded here so it stops reading as open work.

Combined round for the three small Employees pages, per
`docs/UI_REDESIGN_MASTERS.md`. Screenshots (light and dark) sent alongside
this proposal — all three are effectively empty on this dev database (no
activity logged yet, no pending confirmations, no recorded separations),
so the critique is built from the source plus the empty states shown.

**Workflow-action review, as asked:** every action on Confirmation and
Exit Form is catalogued below with what happens today. One gap found —
Exit Form's "Record Separation" has no confirmation step despite being
irreversible. Everywhere else, restyle only; no proposed change to what
a button does, its payload, or its API call.

## Employee Activity (104 lines)

Read-only chronological log across all employees. No workflow actions at
all — the whole page is Search + a table.

**Current:** plain `<h1>`/`<p>` header, default (non-`"card"`) `DataTable`
variant, no icons, no filters beyond the existing search box.

**Proposal:**
- `PageHeader` (eyebrow "Employees · Profile", the existing description
  line).
- `SectionCard` + `DataTable variant="card"`, matching every other
  redesigned list.
- Nothing else — it's a 6-column read-only log; no icons needed beyond
  what `DataTable variant="card"` already provides, no KPI row (a "how
  many changes today" count isn't a useful health-check the way
  Inactive/Missing-file counts are elsewhere), no filters beyond search
  (module/activity-type filters would be reasonable additions but weren't
  asked for and the table is small — flagging as optional, not proposing
  it).

## Confirmation — "Pending Confirmations" (451 lines + a 353-line dialog
component)

Queue of employees whose probation ended, awaiting a decision.

**Actions catalogued:**
| Action | What happens today | Confirmed already? |
|---|---|---|
| Approve | Opens `ConfirmationActionDialog` (mode="approve") — employee card, probation details, an explicit "Are you sure you want to confirm this employee?" notice, optional remark, Cancel/Confirm & Approve buttons. Only on submit: `POST .../confirmation/approve`, sets status Confirmed. | **Yes** — already a full confirm step. |
| Extend | Opens `FormModal` — new probation end date (min = tomorrow) + optional remarks, Cancel/Extend. Only on submit: `POST .../confirmation/extend`. | **Yes** — `FormModal` is itself the confirm step. |
| Reject | Opens `ConfirmationActionDialog` (mode="reject") — same card/notice, a required reason dropdown, optional remark, Cancel/Reject Confirmation. Only on submit: `POST .../confirmation/reject`, sets status resigned. | **Yes.** |
| Export | Client-side CSV of the current filtered/paginated list — no server call, nothing to confirm. | N/A |

No gap here — all three write actions already require an explicit,
separate confirmation step before anything happens. Proposing **restyle
only**, logic and payloads untouched:

- `PageHeader` (eyebrow "Employees · Lifecycle") replacing the hand-rolled
  header; `Export` becomes a `Button`.
- `FilterSelect` (native `<select>`) → `SearchableSelect` for Department/
  Designation/Type, matching every other filter row.
- `DateRangePicker`'s hand-drawn SVGs → `<Icon>`; tokens are already
  correct (all `var(--…)`), so only the icon swap is needed.
- The three hand-rolled `ActionButton`s (Approve/Extend/Reject) → `Button`
  (`variant="success"` for Approve, `variant="danger"` for Reject; Extend
  has no matching semantic variant in the shared `Button` — propose
  `variant="secondary"` with a warning-tone `style` override, same pattern
  `Button` already supports).
- `ConfirmationActionDialog`'s 8 hand-drawn SVGs → `<Icon>` (adding
  `check`, `alert-circle` is already there, a couple more small additions
  to `NavIcons`' map). Structure, copy, and the confirm/cancel flow stay
  exactly as-is — it already does the job a `ConfirmDialog` would.
- `SectionCard` wrapping the table, `DataTable variant="card"`.

## Exit Form (312 lines)

Records a separation (one per employee, API-enforced — a second attempt
for the same employee gets a 409) and flips the employee's status to
resigned/terminated. Two independent action surfaces:

**1. "Record Separation" — the gap.** Fills a form, clicks one button,
and the separation is recorded immediately: no confirmation step, no
review screen, nothing between the click and the `POST
/api/employees/{id}/exit` that changes the employee's status and can't be
undone from this UI (the API itself blocks a second submission for the
same employee). This is exactly the case flagged in the brief — same
shape as Run Credit before that page got a confirm step.

**Proposal:** add a `ConfirmDialog` between the button and `submit()`.
Summarize what's about to happen — employee name, exit type, exit date,
approved last working day — the same fields already collected, nothing
new asked of HR. `submit()`'s body and the API call are untouched; the
dialog only gates *when* it fires, the same way Leave Master's Run
Credit was handled.

**2. Clearance chips (MANAGER/IT/FINANCE/HR).** Click toggles that one
department's clearance between `PENDING` and `CLEARED` immediately, no
confirmation. Unlike Record Separation this is freely reversible (click
again to flip it back) and low-stakes — proposing to leave it as an
immediate toggle, no `ConfirmDialog`, consistent with how a plain
status toggle is handled elsewhere in the app. Restyle only: the
hardcoded hex colors (`#dcfce7`/`#166534` cleared, `#fef9c3`/`#854d0e`
pending) become `StatusBadge` tones (`success`/`warning`).

**Everything else, restyle only:**
- `PageHeader` (eyebrow "Employees · Separation") replacing the plain
  `<h1>`.
- The "Record a Separation" panel becomes a `SectionCard`; its 9 fields
  keep their current two-column grid (already matches the two-column
  convention) — not converting to `Field`/`FormModal`, since it's a
  working inline form and that would be a bigger rewrite than a UI pass
  needs.
- Exit Type's native `<select>` → `SearchableSelect`, matching Employee
  already using it.
- `SectionCard` + `DataTable variant="card"` for "Recorded Separations".
- Gratuity link and status text already themed correctly — untouched.

## Shared across all three
`eslint` baseline: one `react-hooks/set-state-in-effect` finding per page
(`activity` 1, `confirmation` 1, `exit-form` 1) — the same tracked,
pre-existing pattern as every other page in this redesign; not new, not
addressed here. `tsc` clean.

Waiting for a decision before writing any code.
