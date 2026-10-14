# Status tabs inventory — 2026-10-14

Goal: every table with a status/lifecycle gets filter tabs that match the statuses it really contains
(with counts), instead of nothing or Active/Inactive only.

## Shared pieces (new)

- `useStatusTabs(rows, getStatus, { statuses, labels, tones, hideAll, includeUnknown, initial, serverCounts })`
  — `src/hooks/useStatusTabs.ts`. One tab per status + live count + "All"; returns `{ items, value, setValue, filtered, counts }`.
  Matching is case-insensitive. Statuses seen in data but not listed still get a tab (`includeUnknown`).
  For server-paged tables pass `serverCounts`: the hook then does NOT filter rows, the page sends `value` as `status` to the API.
- `<StatusFilterTabs tabs={tabs} />` — `src/components/ui/StatusFilterTabs.tsx` (wraps `StatusPillTabs`).
- Reference page: `/payroll/loans`.

## Rules

- UI only. No API route changes; the one allowed exception (allowlisted `status` filter on a GET list) is used only where noted.
- Status vocabulary comes from the API handlers / schema, not from guesses. Two-stage chain: `pending_manager → pending_hr → approved | rejected` (+ `cancelled` for leave/mispunch).
- Approval queues that are single-status by design (e.g. "Pending Manager" card) stay as they are; the history/all-status lists get tabs.
- Pages with mock data or a constant status are skipped.

## ESS / Approvals-Workforce / Workforce / Manager

### ESS

| Route | Statuses (lifecycle order) | Today | Mode | Proposed tabs |
|---|---|---|---|---|
| `/ess/leave` | pending_manager, pending_hr, approved, rejected, cancelled | status `<select>` | client | All, Pending Manager, Pending HR, Approved, Rejected, Cancelled |
| `/ess/mis-punch` | pending_manager, pending_hr, approved, rejected, cancelled ("Withdrawn") | none | client | same, cancelled labelled Withdrawn |
| `/ess/on-duty` | pending_manager, pending_hr, approved, rejected | none | client | All + 4 |
| `/ess/wfh` | same 4 | none | client | All + 4 |
| `/ess/permission` | same 4 | none | client | All + 4 |
| `/ess/ot-request` | same 4 (leave the small OT-conversion panel table alone) | none | client | All + 4 |
| `/ess/comp-off` | merged: pending, pending_manager, pending_hr, approved, rejected, cancelled | none | client | All, Pending (collapses pending/pending_manager/pending_hr), Approved, Rejected, Cancelled |
| `/ess/approval-history` | pending_manager, pending_hr, draft, returned, approved, rejected, cancelled | select + module chips | server-filtered (limit 200, no counts) | keep select; no change (no counts from API) |
| `/ess/documents` | Uploaded, UnderVerification, Verified, Rejected, ReuploadRequired, Expired, Withdrawn, Revoked | none | client | All + those present |
| `/ess/leave-encashment` | SUBMITTED, APPROVED, QUEUED_FOR_PAYROLL, PAID, REJECTED, CANCELLED, LAPSED_ON_EXIT (hide DRAFT) | none | client | All + those |
| `/ess/loans` | pending, approved, active, closed, rejected, written_off | none | client | All + 6 |
| `/ess/visit-log` | CHECKED_IN, CHECKED_OUT | none | client | All, Checked In, Checked Out |
| `/ess/visitor-request` | DRAFT, PENDING_APPROVAL, RETURNED, APPROVED, CHECKED_IN, CHECKED_OUT, COMPLETED, REJECTED, CANCELLED, EXPIRED | none | client | All + those present; extend `STATUS_TONE` for the missing ones |
| `/ess/my-trainings` | Nominations: PENDING, NOMINATED, APPROVED, REJECTED, CANCELLED, RETURNED. Requests: SUBMITTED, RETURNED, APPROVED, PLANNED, REJECTED | none | client | tabs on the Nominations and Requests tables |
| `/ess/attendance`, `/ess/team/[id]` | day status: Present, Absent, HalfDay, Leave, WeeklyOff, Holiday, LOP, OnDuty, MissingPunch, Permission | none | client | All + day statuses (hide zero-count) |
| `/ess/shift-change` | pending, approved, rejected (card list) | none | client | optional All + 3 |
| skip | `/ess/ot-slip` (mock data), `/ess/visitor-approval` (constant PENDING_APPROVAL), `/ess/payslip` (low value), `/ess/team`, `/ess/profile`, `/ess/holiday-calendar`, `/ess/dashboard`, `/ess/announcements`, `/ess/fnf` | | | |

### Approvals — Workforce (history card needs tabs; the pending cards are single-status by design)

| Route | History statuses | Proposed |
|---|---|---|
| `/approvals/workforce/leave` | pending_hr, approved, rejected, cancelled | All + 4 |
| `/approvals/workforce/mispunch` | pending_hr, approved, rejected, cancelled (add label for cancelled) | All + 4 |
| `/approvals/workforce/on-duty`, `/wfh`, `/permission`, `/overtime` | pending_hr, approved, rejected | All + 3 |
| `/approvals/workforce/overtime` OT-conversion table | hard-coded `status=pending`; API accepts `status` | Pending (default), Approved, Rejected (server `status`) |
| `/approvals/workforce/leave-conflicts` | pending HR decision, `present`, `keep_leave` | Pending (default), Counted as present, Leave kept |
| `/approvals/workforce/lom` | pending/approved/rejected | already has tabs — leave |

### Workforce

| Route | Statuses | Today | Proposed |
|---|---|---|---|
| `/workforce/attendance/daily` | day statuses | clickable legend, complete | leave |
| `/workforce/attendance/time-office-final` | OPEN, FINALIZED, FROZEN, READY_FOR_PAYROLL | non-clickable count badges | All + 4 (counts already computed) |
| `/workforce/attendance/biometric` | import rows Matched/Unmatched | none | All, Matched, Unmatched |
| `/workforce/attendance/overview` (company table) | derived Excellent/Normal/Attention/High OT | search + dept select | All + 4 (client-derived) |
| `/workforce/benefits` | PENDING, APPROVED, REJECTED | Pending/All toggle | Pending (default), Approved, Rejected, All |
| `/workforce/benefits/other-incentives` | draft, process, submitted, complete, hold | select + counts strip; server-paged, API returns `statusCounts` | pills using `serverCounts`; keep sending `status` |
| `/workforce/benefits/performance-incentive` | API buckets draft/process/hold/complete; raw pending_admin etc. | select; server-filtered, no counts | needs API counts — **not changed, report** |
| `/workforce/bulk-shift-upload` | ok/error | Errors / All | Errors (default), Applied, All |
| `/workforce/comp-off-request` | pending/approved/rejected | complete | leave |
| `/workforce/leave/approval` | pending_manager, pending_hr | none | Pending (all, default), With Manager, With HR |
| `/workforce/leave/entry`, `/workforce/leave/history` | pending_manager, pending_hr, approved, rejected, cancelled | none | All + 5 |
| `/workforce/mispunch` | scope `mine`: all 5 | scope tabs only | status pills when scope is `mine` |
| `/workforce/shift-change-request` | pending/approved/rejected | none | "My Requests": All + 3 |
| skip | `/workforce/attendance/monthly` (period status per employee is optional), `regularization-summary`, `shift-plan`, `shift-notifications`, `permission` | | |

### Manager

| `/manager/dashboard` team table | Present, OnDuty, HalfDay, Permission, Absent, LOP, Leave, WeeklyOff, Holiday, MissingPunch, Not Marked | none | All, Present, Absent, LOP, Leave, Missing Punch, Not Marked |

## Payroll

| Route | Statuses | Today | Mode | Proposed tabs |
|---|---|---|---|---|
| `/payroll/loans` | pending, approved, rejected, active, closed, written_off | none | client | **done** (reference page) |
| `/payroll/processing/salary` (PayrollLine.status) | OK (shown "Pending"), HOLD, PROCESSED | search only | client | All, Pending, On Hold, Processed |
| `/payroll/processing/arrears` | CALCULATED, APPLIED | none | client | All, Calculated, Applied |
| `/payroll/processing/manual-arrears` | PENDING, APPROVED, REJECTED, APPLIED | none | client | All, Pending (default), Approved, Applied, Rejected |
| `/payroll/processing/bonus` | CALCULATED, APPROVED, HOLD, REJECTED, NOT_ELIGIBLE, PROCESSED (PENDING never written) | select (re-fetches) | client | All, Calculated, Approved, Hold, Rejected, Not Eligible, Processed — fetch once, filter locally |
| `/payroll/processing/gratuity` | CALCULATED, APPROVED, HOLD, PAID, REJECTED, NOT_ELIGIBLE | select (re-fetches) | client | All + 6 |
| `/payroll/processing/leave-encashment` | SUBMITTED, APPROVED, QUEUED_FOR_PAYROLL, PAID, REJECTED, CANCELLED, LAPSED_ON_EXIT (+ virtual `open`) | pills without counts, server `status` | server-filtered (limit 200) | add Cancelled + Lapsed tabs; counts only if cheap |
| `/payroll/processing/revision` | DRAFT, SUBMITTED, PENDING_MANAGER, PENDING_HR, APPROVED, REJECTED, HOLD, CANCELLED | select, 6 of 8 | client | All + all 8 |
| `/payroll/fnf` (+ `/payroll/processing/full-and-final`) | pending, calculated, pending_manager, submitted, approved, finance_verified, paid, completed, rejected, cancelled, reopened, on_hold | none | client | All, In progress, Awaiting approval, Approved, Paid/Completed, Rejected/Cancelled (grouped) |
| `/payroll/tds/declarations` | pending_hr, approved, rejected | none | client | All, Pending HR (default), Approved, Rejected |
| `/payroll/statutory/{pf,esi,lwf,tds}` | OK, HOLD, PROCESSED | none | client | All, Payable (OK + Processed), On Hold |
| `/payroll/project-allocations` | derived Allocated / Partial / Not allocated | none | server-paged | **needs API param + counts — report only** |
| `/payroll/processing/salary/bulk-adhoc` | ready, applying, applied, failed | none | client | optional All, Ready, Applied, Failed |
| skip | additions-deductions, outputs/*, tds/annual-summary, arrears redirects | | | |

## Approvals — Payroll / Employees / Recruitment

| Route | Statuses | Today | Proposed tabs |
|---|---|---|---|
| `/approvals/payroll/loans` | pending, approved, rejected, active, closed | hard `?status=pending`, hard-coded badge | Pending (default), Approved, Rejected, All — drop hard filter/badge. **(built by me this session)** |
| `/approvals/payroll/salary-processing` | DRAFT, CALCULATED, VALIDATED, SUBMITTED, APPROVED, LOCKED, POSTED | client filter to the 3 pending ones | Pending Approval (CALCULATED+VALIDATED+SUBMITTED, default), Approved, Locked, Posted, All |
| `/approvals/payroll/salary-revision` | DRAFT, SUBMITTED, PENDING_MANAGER, PENDING_HR, APPROVED, REJECTED, HOLD, CANCELLED | hard `?status=SUBMITTED` | Pending (SUBMITTED+PENDING_*, default), Hold, Approved, Rejected, All — do NOT change which rows get Approve/Reject buttons |
| `/approvals/payroll/full-and-final` | queues: pending_manager, submitted, approved | three stacked tables | tabs per queue with counts |
| `/approvals/payroll/other-incentives`, `/performance-incentive` | server `?tab=` (awaiting/hold/history) | History merges Approved/Returned/On hold | **needs API `tab` values — report only** |
| `/approvals/employees/{transfer,promotion,designation-change}` | inbox = Pending Approval only | none | inbox only — **report only** |
| `/approvals/recruitment/joining` | approvalStatus Pending / Approved / Rejected | client filter to pending | Pending (default), Approved, Rejected, All (key on approvalStatus) |
| `/approvals/recruitment/offer` | Sent, Accepted, Rejected, Expired, Closed | client filter (Closed vanishes) | Sent (default), Accepted, Rejected, Expired, Closed, All |
| `/approvals/recruitment/hiring`, `/final-selection` | Pending/Open/Rejected; Draft/Pending Offer/Rejected | hard server filter, hiring capped at 20 rows | **API-limited — report only** |

## Employees

| Route | Statuses | Today | Proposed tabs |
|---|---|---|---|
| `/employees` | status: active, on-leave, terminated, resigned | select in URL, server-paged (15/page) | pills without counts (`hideCounts`), keep server `status` param & URL sync |
| `/employees/lifecycle/{transfer,promotion,designation-change}` (`LifecycleRequestPage`) | Draft, Submitted, Validation Failed, Pending Approval, Returned, Approved, Rejected, Cancelled, Reopened | pills built only from statuses present | fixed `statuses` list + includeUnknown so empty states still show |
| `/employees/lifecycle/increment` | 8 salary-revision statuses | InlineSelect | All + 8 pills |
| `/employees/separation/exit-form`, `/exit-interview` | clearanceStatus PENDING, CLEARED | none | All, Pending, Cleared |
| `/employees/bulk-upload` | blocked, ready, running, imported, partial, failed | none | optional |

## Recruitment

| Route | Statuses | Today | Proposed tabs |
|---|---|---|---|
| `/recruitment/applicants` | REGISTERED, SCREENING, INTERVIEW, DOC_VERIFICATION, SELECTED, OFFERED, JOINED, REJECTED | stage select (server) | All + 8 pills (API caps at 200) |
| `/recruitment/internship` | Applied, Accepted, Active, Completed, Terminated, Converted, Closed | search only | All + 7 |
| `/recruitment/offer-joining?tab=offer` | Draft, Pending Offer, Generated, Sent, Accepted, Rejected, Expired, Closed | none | All + those |
| `/recruitment/offer-joining?tab=appointment` | Draft, Sent, Accepted, Declined, Expired, Closed | none | All + 6 |
| `/recruitment/job-postings`, interviews scheduling/my-interviews | server-paged, no counts | | status pills without counts (`hideCounts`), server `status` param (already accepted) |
| skip | verification tab, reports, forms/detail pages, redirects | | |

## Noted, not fixed (non-UI)

- **Salary-revision lifecycle is broken in the middle**: create-with-submit writes SUBMITTED, the draft "Submit" button writes PENDING_MANAGER, and `/api/payroll/revisions/[id]/approve` only accepts PENDING_MANAGER/PENDING_HR (409 for SUBMITTED) — while both revision pages offer actions on SUBMITTED rows. Pick the canonical path before relying on those tabs.
- `/approvals/recruitment/hiring` shows only the first 20 pending rows (API default limit, page sends none).
- Incentive approval queues cap at 1000 rows (history 150).
- `OfferLetter` "Rejected" is used by both final selection and candidate rejection; "Pending Offer" is outside the documented set.
- Statuses vary in case (UPPER in payroll, lower in loans/TDS, Title in recruitment) — `useStatusTabs` matches case-insensitively; filter values sent to an API must keep their original case.

## Learning (`/learning/*`, `/approvals/learning/nominations`)

All learning list APIs accept `?status=`; server-paged ones (20/page) keep server filtering with `hideCounts`; full-list ones filter client-side with counts.

| Route | Statuses (lifecycle order) | Today | Mode | Proposed tabs |
|---|---|---|---|---|
| `/learning/nominations` | PENDING, NOMINATED, RETURNED, APPROVED, REJECTED, CANCELLED | select | server-paged | pills, Pending default |
| `/approvals/learning/nominations` | same | select (4 of 6), default PENDING | client (limit 200) | Pending (default), Returned, Approved, Rejected, Cancelled, All |
| `/learning/training-needs` | DRAFT, SUBMITTED, PENDING, RETURNED, APPROVED, REJECTED, PLANNED, RESOLVED | select (6 of 8) | server-paged | pills + the 2 missing |
| `/learning/training-plan` (lines) | DRAFT, SUBMITTED, APPROVED, SCHEDULED | select | server-paged | pills |
| `/learning/monthly-plan` | DRAFT, SUBMITTED, UNDER_REVIEW, APPROVED, SCHEDULED, IN_PROGRESS, COMPLETED, POSTPONED, CANCELLED | select | server-paged | pills (Draft default) |
| `/learning/training-calendar` (list view) | PENDING, SCHEDULED, IN_PROGRESS, COMPLETED, CANCELLED | select (no IN_PROGRESS) | server-paged | pills; leave the calendar-grid views alone |
| `/learning/external` | PLANNED, SUBMITTED, UNDER_REVIEW, APPROVED, IN_PROGRESS, COMPLETED, RETURNED, REJECTED, CANCELLED | none | client | All + those (In Review = Submitted + Under Review) |
| `/learning/idp` | ACTIVE, ON_HOLD, COMPLETED, CANCELLED | select | client | All, Active (default), On Hold, Completed, Cancelled |
| `/learning/induction` | PENDING, IN_PROGRESS, COMPLETED, CANCELLED | none | client | All + 4 |
| `/learning/ojt` | IN_PROGRESS, COMPLETED, CANCELLED | none (API ignores status) | client | All, In Progress (default), Completed, Cancelled |
| `/learning/resources` | AVAILABLE, BOOKED, MAINTENANCE, RETIRED | none | client | All + 4 |
| `/learning/compliance` | NOT_STARTED, PENDING, OVERDUE, COMPLIANT, NOT_COMPLETED, EXEMPTED (derived) | select | client | pills |
| `/learning/skill-matrix` | critical, open, met (derived gapStatus) | select | client | All, Critical, Open, Met |
| `/learning/budgets`, `/policies`, `/checklists`, `/methods` | Active / Inactive via DataTable built-in select | select | client | StatusPillTabs All/Active/Inactive (policies: optionally Draft/Approved) |
| `/learning/certificates` | derived: Valid, Expiring Soon (≤30d), Expired, No Expiry | none | client | All + 4 |
| `/learning/mentors` | derived Active / Ended | none | client | All, Active, Ended |
| report only | `skill-levels`, `competency` (server-paged, no isActive param) | | | needs API param |
| skip | dashboard, audit, reports, documents, trainers, providers, training-venues, training-programs, question-bank, recommendations, certifications, assessments, effectiveness | | | |

## Performance

| Route | Statuses | Today | Proposed |
|---|---|---|---|
| `/performance/goal-assignment` | DRAFT, PENDING_ACCEPTANCE, RETURNED, ACCEPTED, then assessment phase (SELF_ASSESSMENT, MANAGER_ASSESSMENT, REVIEWER_ASSESSMENT, HR_FINALIZATION, ASSESSMENT_RETURNED), COMPLETED | select with 4 | All, Draft, Pending Acceptance, Returned, Accepted, In Assessment (group), Completed; also add the missing badge labels/tones (use `ASSESSMENT_STATUS_LABEL/TONE` from `src/lib/performance/assessmentWorkflow.ts`) |
| `/performance/goal-templates` | DRAFT, ACTIVE, INACTIVE | select | pills. **Bug noted:** page shows only first 20 (API default limit, page sends none) |
| `/performance/team-assessment` | MANAGER_ASSESSMENT, REVIEWER_ASSESSMENT, ASSESSMENT_RETURNED | none | All + 3 |
| `/performance/team-incentive`, `/workforce/benefits/performance-incentive` | buckets draft, process, hold, complete (API) | select | needs API counts — report only |

## Visitor / Documents / Dashboard

| Route | Statuses | Today | Proposed |
|---|---|---|---|
| `GatePassList` (visitor/pass, approvals/visitor/pass, gate-inward, gate-outward) | DRAFT, PENDING_APPROVAL, RETURNED, APPROVED, CHECKED_IN, CHECKED_OUT, REJECTED, CANCELLED (COMPLETED/EXPIRED never written) | `FilterSelect`, per-page default | pills with `hideCounts`, server `status`, keep per-page defaults |
| `GNRList` (visitor/gnr, gate-inward/outward material tab) | GNR_CREATED, AUTHORIZED, INWARD_RECORDED, OUTWARD_RECORDED, ACKNOWLEDGED, REJECTED (+ COMPLETED, CANCELLED) | select | pills with `hideCounts` |
| `/visitor/overview` | PENDING_APPROVAL, APPROVED, CHECKED_IN, CHECKED_OUT, REJECTED, CANCELLED, RETURNED | search only | All + those (client) |
| `/visitor/approval-rules`, `/visitor/gnr-routing` | Active/Inactive | none | All/Active/Inactive |
| `/documents` (`DocumentRepositoryPage`) | Uploaded, UnderVerification, Verified, Rejected, ReuploadRequired, Expired, Withdrawn, Revoked, Superseded; derived "expiring ≤30d" | native select (7) | pills; existing API `counts` for badges |
| `/documents/types` | Active/Inactive | none | All/Active/Inactive |
| `/dashboard/payroll-processing-status`, `/dashboard/pending-salary` | PayrollRun status DRAFT…POSTED; attendance period OPEN/FINALIZED/FROZEN/READY_FOR_PAYROLL | none | status pills |

## Admin / Masters

| Route | Today | Proposed |
|---|---|---|
| `/admin/announcements` | pills All/Draft/Published/Archived | add Scheduled (derived: DRAFT with scheduledAt) |
| `/admin/document-templates` | group pills only | add status filter (Custom / Uploaded · inactive / Built-in) |
| `/admin/email-configuration` | none | All/Active/Inactive + module filter |
| `/admin/users`, `/admin/roles`, `/superadmin/companies` | search only, server-paged, no `status` param | **needs API param — report only** |
| `SimpleMasterPage` (35 masters) | All/Active/Inactive pills without counts | add counts; add an optional categorical filter prop (`filterColumns`) and wire cost-centres (department), grades (designation), levels (grade), sub-departments (department), units (company) |
| `SlabPage` (12 masters) | DataTable built-in native All/Active/Inactive select | pills All, Current (default), Upcoming, Expired, Inactive (derived from effectiveFrom/To + isActive); categorical filter on income-tax-slabs (regime), lwf-rates (state), state-pt-configs (state), bonus-rates, deduction-rates, bank-file-templates |
| `/masters/approval-chain` | none | module filter + Active/Inactive |
| `/masters/interview-process`, `/masters/benefit-rates` | none | All/Active/Inactive (+ calcMode filter on benefit-rates) |
| `/masters/jd-master` | none | All / With file / No file |

## More non-UI findings

- `/performance/goal-templates` shows only the first 20 templates (API default limit, page sends no page/limit).
- `/performance/goal-assignment` renders blank badges for assessment-phase rows (label/tone maps lack those statuses).
- `DataTable`'s built-in `statusFilterKey` select only renders when `clientPaging` is on and only handles a boolean field.
- `?stats=1` on GatePassList/GNRList/announcements applies the active status filter to its own counts, so per-tab counts there need an API change.

## Outcome (2026-10-14)

Converted: ESS (16 pages), Approvals-Workforce (7) + OT-conversion table, Workforce (11), Manager dashboard, Payroll (11), Approvals-Payroll (4), Employees (5) + lifecycle component, Approvals-Recruitment (2), Recruitment (9 pages/tabs), Learning (19), Performance (3), Visitor (GatePassList, GNRList, overview, approval-rules, gnr-routing), Documents (repository + types), Dashboard (2), SimpleMasterPage (≈35 masters: counts + optional `filterColumns`, wired on 5), SlabPage (12 masters: Current/Upcoming/Expired/Inactive, `filterColumns` wired on 3), Admin (document-templates, email-configuration), Masters (approval-chain, interview-process).

Server-paged tables use pills **without counts** (the server filters); full-list tables show counts.

### Still needs an API change (not done — outside the UI-only scope)

| Page | Needed |
|---|---|
| `/workforce/benefits/performance-incentive`, `/performance/team-incentive` | per-status counts |
| `/approvals/payroll/other-incentives`, `/performance-incentive` | `tab`/`status` values to split History into Returned / Approved |
| `/payroll/project-allocations` | `allocation` param + counts |
| `/admin/users`, `/admin/roles`, `/superadmin/companies`, `/learning/skill-levels`, `/learning/competency` | `status`/`isActive` param |
| `/masters/benefit-rates` | `status` + calcMode params |
| `/masters/jd-master` | file-present param |
| `/admin/announcements` | derived "scheduled" filter |
| `/approvals/recruitment/hiring` (20-row cap), `/final-selection` (hard Draft filter), `/approvals/employees/*` (inbox only) | status param / history source |

### Other non-UI findings from the pass
- `approvals/payroll/salary-revision` reads `employee.employeeCode` / `effectiveDate`; the revisions API appears to return `oldEmployeeCode` / `effectiveFrom` — columns may show wrong values.
- `OfferLetterTab` / `AppointmentTab` fetch `limit=50`, so tab counts cover 50 rows.
- DataTable "Clear filters" resets only its own search, not `filterColumns` selects.
- `useStatusTabs` `tones` keys must be lower-case.
