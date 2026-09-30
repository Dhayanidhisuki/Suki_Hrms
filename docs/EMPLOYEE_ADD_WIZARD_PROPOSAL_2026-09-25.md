# Add Employee wizard (`/employees/new`) — critique and proposal

No code changes yet. Per `docs/UI_REDESIGN_MASTERS.md`. Screenshots (light
and dark, step 1) taken during this review; steps 2–5 can't be reached
without filling the required fields, so they're critiqued from the source.

## What it is

A 5-step wizard over the same ~27 "Basic Details" fields the profile's
Basic tab uses (`buildBasicFields` in `lib/employee-form-fields.ts`, split
into steps by field-name lists — the profile page is untouched by the
split). Steps: Basic Details (9) → Organization (8) → Role & Team (5) →
Employment Terms (8) → Benefits (a checkbox list, 0 form fields).
"Create & Continue" on the last step POSTs once and redirects to the new
profile. The docstring still says 4 steps — Benefits was added later.

**Action review:** one write action, "Create & Continue", at the end of
the last step, clearly labelled, no ambiguity about what it does. It's the
natural submit of a create form — not proposing a confirm step on it.

## Already on pattern
- Fields render through the shared `Field` component (tokens, hint/error
  styling, `SearchableSelect` for every lookup) — nothing hand-rolled.
- Step strip is the shared `Stepper`, with per-step field counts.
- Live-computed Probation End Date, Grade → Level narrowing, the biometric
  "fetch name from device" helper, and the single-company default all
  work and are logic, not UI — untouched.
- No hardcoded hex anywhere; tokens are the legacy aliases (`--foreground`,
  `--border`, `--accent`) which still resolve.

## Problems, in priority order

1. **Cancel throws away up to 27 fields silently.** `Cancel` is a plain
   `router.push('/employees')` — no check, no prompt. On a 5-step form
   that's the same failure `FormModal` was fixed for on 2026-09-25, but
   worse, because more has been typed. Same for the browser Back button
   and the sidebar (no guard is possible for a full navigation without
   `beforeunload`, which I'm not proposing).
2. **Validation is a toast, not the field.** A missing required field
   produces a warning toast listing labels ("Please fill in: First Name,
   Company") and nothing on the field itself. `Field` already supports an
   `error` prop and `FormModal` already focuses the first invalid field;
   the wizard uses neither.
3. **Step strip overflows.** `Stepper` is a non-wrapping flex row; at the
   review viewport (~1024px with the sidebar open) the fifth step is
   clipped to "B…". No scroll affordance, so a user doesn't know a Benefits
   step exists until they reach it.
4. **Shell.** Hand-rolled `<h1>`/`<p>` header and four hand-rolled buttons
   (Cancel / Back / Next / Create & Continue) instead of `PageHeader` +
   `Button`; the biometric-import box and the benefits chip list use the
   legacy token aliases; the step card repeats the step label the strip
   already shows.
5. **Benefits step shows a "0" badge** — its count is the number of form
   fields (none), which reads as "nothing here".
6. Field grid goes to 4 columns at `xl` — denser than the two-column
   convention, but on a wizard whose whole point is short screens, 3-up is
   probably the right cap rather than 2; flagging, not insisting.

## Proposal (UI only — `buildBasicFields`, `applyEmployeeFieldChange`,
the POST payload, and the redirect are untouched)

- **Discard guard:** `Cancel` opens a `ConfirmDialog` ("Discard this new
  employee? Nothing has been saved yet.") when any field beyond the
  defaults (`status: 'active'`, the auto-selected company) has a value;
  closes straight away when nothing has been entered. Same rule
  `FormModal` uses. Browser Back / sidebar navigation stays unguarded
  (flagging as a known gap rather than adding `beforeunload`).
- **Inline validation:** on Next / Create with missing required fields,
  set `error` on those `Field`s ("First Name is required") and focus the
  first one, keeping the toast as a secondary signal. Errors clear as the
  field is edited. Validation rule itself (required && !disabled && empty)
  unchanged.
- **`Stepper` overflow:** allow the strip to scroll horizontally with the
  active step scrolled into view, and shorten labels on narrow widths
  (`StepDef` gets an optional `short`, same idea as `NavLeaf.short`). Shared
  component change, opt-in, no other caller affected.
- **Shell:** `PageHeader` (eyebrow "Employees · Profile", the existing
  description) with Cancel / Back / Next / Create as `Button`s in
  `actions`; `SectionCard` for the step body (title = step label, so the
  duplicate `<h2>` goes); biometric-import box and benefits chips on the
  tools tokens; benefits chips as a `StatusBadge`-toned selectable card.
- **Benefits count:** pass `count` only for steps that have form fields, so
  Benefits shows no badge instead of "0".
- Cap the field grid at 3 columns.

Not proposing: any change to which fields are in which step, the required
set, or moving Benefits into `buildBasicFields`.

Lint: clean (0 findings) — the wizard doesn't have the fetch-in-effect
pattern. `tsc` clean.
