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

## Cross-module

### (g) Deleting a department doesn't handle records that still reference it

**Context:** Department id 1 has now shown up twice as a soft-deleted
department that other records still point at without any visible warning
that anything is wrong: a `DepartmentWeeklyOff` config (found during the
Holiday Master pass — see (d) above) and an Interview Process record's
`departmentId` (found during the Interview Process pass — its Department
dropdown showed blank until this pass's `SearchableSelect` fix started
labeling it "Unknown (id 1)"). Two independent records pointing at the
same deleted department, found in two unrelated modules, is a pattern —
not two separate one-off bugs. Department is a widely-referenced FK
(employees, attendance, weekly-off config, interview processes, likely
payroll and reporting too), so soft-deleting one without reassigning or
flagging what still references it probably has a broader blast radius than
these two examples.

**Ask:** What's supposed to happen to records referencing a department
when it's deleted — block the delete if references exist, cascade/null the
FK, or something else? Worth a data audit across modules (Employees,
Attendance, Payroll, Reporting Structure, Masters) for how many other
records currently point at deleted departments, not just the two found so
far.

## JD Master

### (h) Is the JD `status` field (Draft / Active / Archived) meant to be used?

**Context:** `JobDescription` carries a `status` column typed as
Draft / Active / Archived, and there is a dedicated status API route for
it. The JD Master page never shows it — not in the table, the View drawer,
the Add/Edit form, or the filters — and nothing in the UI sets it. So HR
can't tell a draft JD from a live one, or archive one without deleting it,
even though the data model appears built for that. This UI pass left it
untouched (no column, no filter, no form field) rather than guess at the
intended lifecycle.

**Ask:** Is the Draft → Active → Archived lifecycle a BRD requirement? If
yes, which of these should the page expose — a status column/badge, a
status filter, an Archive action instead of (or alongside) Delete — and
who is allowed to change it? If no, the field and its API route are dead
weight to be removed in a later data-model pass.

## Employees

### (i) A new admin account with no data-scope row sees zero employees

**Context:** `GET /api/employees` applies the BRD §20 data-scope filter
(`visibleEmployeeWhere`) — a user with no active `UserScope` row and no
linked own `Employee` record sees nothing, by design (§20's default is
restrictive, not permissive). Found 2026-09-25: 4 of 14 `company-admin`/
`hr-admin` users on the dev database had no scope row, including the
account this session was testing with — the Employees list showed 0 rows
while the KPI row (unscoped) showed 11, and nothing in the UI explained
why. `scripts/seed-user-scopes.mjs` already exists to backfill a COMPANY
scope for exactly this case and was run today to fix the dev accounts,
but the script is manual and not part of any automated flow — the same
gap will happen on the client's real system the first time a new HR/
company admin account is created without someone remembering to run it,
and it will look exactly like a broken app ("Employees shows nobody") to
whoever hits it.

**Ask:** Should creating a `company-admin`/`hr-admin` user (via
`/admin/users`, or however accounts are provisioned) automatically create
its COMPANY `UserScope` row at the same time, so this can't happen by
omission? If not, `scripts/seed-user-scopes.mjs` needs to be a named step
in the go-live checklist, run after every batch of admin accounts is
created, not just once at initial rollout.

### (j) `GET /api/stats/employees` ignores the data-scope filter the list applies

**Context:** Found alongside (i). The Employees list KPI row calls
`GET /api/stats/employees`, which counts `Employee.count({ where:
{ companyId, isActive, deletedAt: null } })` — company-wide, no BRD §20
scope filter — while the list itself (`GET /api/employees`) correctly
scopes to what the logged-in user may see. For an HR admin with company-
wide scope the two agree by coincidence; for anyone scoped to one
department, unit, or the reporting tree, the KPI row would show the whole
company's headcount while the table beneath it shows only their slice —
more than a cosmetic mismatch, since it exposes a company-wide number to
someone whose access is meant to be restricted.

**Ask:** Confirm the fix should be `GET /api/stats/employees` (and any
other `/api/stats/*` endpoint with the same pattern) applying
`visibleEmployeeWhere`/the equivalent scope filter for its module, so a
KPI card can never show a number the underlying list can't. This is an
API/permissions change, not a UI one — logged here, not fixed now; pick
it up with the permissions work.

### (k) Bulk employee import is not transactional — a failure after Basic leaves a half-created employee

**Context:** `/employees/bulk-upload` writes each employee through the
same section APIs the profile page uses: `POST /api/employees` (Basic),
then `PUT /job-profile`, `POST /ctc`, `POST /salary`, `PUT /kyc` in
parallel, then the optional sheets — many independent requests per
employee, from the browser, with no server-side transaction across them.
If Basic succeeds and a later sheet fails (a validation error, a timeout,
the user closing the tab), the Employee row already exists with missing
child records; the page reports it as PARTIAL and the 2026-09-25 UI pass
added a confirmation stating this, live progress, a leave-page guard while
the batch runs, and a per-row result CSV naming the failed sheets. That
surfaces the problem; it can't remove it. Two consequences the UI can't
fix: a partially created employee is visible everywhere immediately (list,
payroll eligibility, reports) before HR has fixed the missing sheets, and
re-uploading the corrected row is an *update* path (Basic `PUT`), not a
retry, so the fix depends on HR noticing the result and acting on it.

**Ask:** Should bulk import be made transactional per employee on the
server — one endpoint that takes an employee's full set of sheets and
either commits all of them or none (Prisma `$transaction`), returning
per-sheet errors — so a failed import never leaves a half-created record?
Recommended. Until then, the go-live checklist should say that a PARTIAL
result in the bulk-upload report must be fixed the same day.

### (l) Should Aadhaar, PAN, and bank account numbers be masked in view mode?

**Context:** Found during the Employee Profile KYC tab restyle
(2026-09-25). The KYC & Statutory tab's view mode shows PAN and Aadhaar
already masked (`XXXXX1234F` style, via `maskValue`) with a separate
"reveal" permission gating the real value — but the bank account number is
returned and displayed in full, with no masking or reveal gate at all. The
edit form for PAN/Aadhaar already has the right shape for a masking
decision: a disabled "on file" field showing the masked value plus a
separate "new value" field the user types into to replace it, and the
save payload was confirmed (code review + a live before/after payload
capture) to never send the masked string back — so masking bank account
number the same way is a display-and-schema change, not a save-path risk.

**Ask:** Should the bank account number be masked in view mode the same
way PAN/Aadhaar are (show last 4 only, gated behind a reveal permission)?
Aadhaar masking in particular is a common compliance expectation in India.
This pass didn't add masking anywhere — logged here as a product decision,
not implemented.

### (m) Monthly Attendance fetches the whole company's month in one call — paginate when headcount grows?

**Context:** `GET /api/workforce/attendance/monthly?year&month` returns
every employee's full month (one row per employee, 30+ day-columns each)
with no limit/offset, and the page renders all of it in a custom
sticky-column grid. At KUN's current size (22 employees) this is fine —
verified during the 2026-09-25/26 restyle — but at hundreds of employees
the single fetch and the un-paged render both become a scaling problem.
The CLAUDE.md UI-redesign exception covers `sortBy`/`sortDir`/filter
params only; real pagination (limit/offset + a pager on the grid) is a
bigger change than the exception authorizes, so it was deliberately left
out of the Batch E restyle.

**Ask:** Approve adding `limit`/`offset` (or cursor) pagination to that
endpoint plus a pager row on the grid when headcount makes it necessary?
Not urgent at current scale — logging so the constraint is on record.
If approved later: same rules as the existing exception (default behavior
unchanged when params are absent, no write-endpoint changes).

<!-- Add new questions below, in the same format: page/module heading,
one-paragraph context, and a direct "Ask:" line. -->
