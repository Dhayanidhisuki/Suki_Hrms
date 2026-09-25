# Product Questions

Running list of questions that came up during the Masters UI redesign but
aren't UI decisions — they touch the data model, the BRD, or existing
business logic, so they need a client/BA answer before any code changes.
Not a task list: nothing here gets built until an answer lands and turns it
into planned work.

## Holidays (Holiday Master)

### (a) Consolidating Declared Holidays and the Yearly Leave Calendar

**Context:** Declared Holidays and the Yearly Leave Calendar are two tabs
over overlapping data — a date can only be edited from whichever tab
created it, and the Declared Holidays table already merges both sources to
display them together. A single unified calendar-plus-list view would be
simpler for HR, but it means merging two data sources (and possibly two
API endpoints), not a styling change.

**Ask:** Does the client want these two consolidated into one, or is the
split intentional (e.g. two different owners/workflows)?

### (b) Branch/state-specific holidays

**Context:** `Holiday` is scoped to `companyId` only — there's no
branch/unit or site scoping, even though the app already has Branch/Unit
and Site masters. If KUN has locations in different Indian states,
state-wise holidays are a common real requirement (e.g. a state government
holiday that only applies to one office).

**Ask:** Does the BRD call for per-branch or per-state holidays? If yes,
this is a data-model change (a new FK or join table on `Holiday`), not UI.

### (c) Is the Leave Type master a BRD requirement?

**Context:** The Yearly Leave Calendar lets HR create custom "Leave Types"
(name, code, color) independent of the four fixed Holiday Types
(Company/Festival/Government/Other) used on Declared Holidays. This looks
like it could be redundant with the four fixed types, but Indian companies
commonly need restricted/optional holiday categories that a fixed 4-value
enum wouldn't cover.

**Ask:** Check the BRD before touching this. Don't remove a
client-requested feature on design grounds.

### (d) Stale weekly-off config pointing at a deleted department

**Context:** The "With Weekly Off Set" KPI on Department Weekly Off counts
5 departments, but only 4 appear in the actual department list — department
id 1 has a `DepartmentWeeklyOff` row but isn't returned by
`/api/masters/departments`, which suggests it's been soft-deleted or made
inactive while its weekly-off config row was never cleaned up.

**Ask:** Someone should check whether this stale config affects attendance
or OT calculations for that department's former employees — a frozen
weekly-off day tied to a department that no longer resolves could silently
change comp-off/OT eligibility logic. This is a data-integrity check, not
a UI fix.

## Leave Masters

### (e) Is Run Credit safe to run twice for the same year?

**Context:** The Annual Leave Credit button (`POST /api/workforce/leave/accrual`)
credits every active employee's leave balance for the selected year in one
click, with no visible confirmation of what happened last time it ran for
that year. The UI now asks for confirmation before the click, but that only
guards against an accidental click — it doesn't answer whether the endpoint
itself is idempotent for a repeat run.

**Ask:** If HR runs the credit for 2026, then runs it again for 2026 later
in the year (e.g. after adding a new leave type), does it double-credit
existing leave types, or is it protected against that? The copy under the
button already claims "safe to re-run" — confirm that's actually true at
the API level, not just written as reassurance.

### (f) Should HR Viewers see the Run Credit button?

**Context:** Run Credit is a write action with company-wide effect (it
changes every active employee's leave balance for a year), sitting on a
page that otherwise follows the view/edit split enforced by the masters
permission system (`hr-viewer` gets `.view`, `hr-admin` gets `.view` +
`.edit`). Whether an HR Viewer should be able to trigger it wasn't
addressed by this UI pass — it's currently visible to whoever can reach
the page, this pass didn't add or change any gating around it.

**Ask:** Should this button be gated behind the same `masters.*.edit`
permission the rest of the page's write actions use, so an HR Viewer sees
it read-only or not at all?

<!-- Add new questions below, in the same format: page/module heading,
one-paragraph context, and a direct "Ask:" line. -->
