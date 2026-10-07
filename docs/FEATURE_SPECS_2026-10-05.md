# Suki HRMS — Key Feature Specification

**Date:** 2026-10-05 · **Source:** read from the code (pages, API routes, libraries, Prisma schema), not from the BRDs.
Where older docs disagree with the code, this document follows the code.

**Status markers:** ✅ built and working · ⚠ partly built / known gap · ⛔ not built (config or scope only)

---

## 1. Product at a glance

| Item | Value |
|---|---|
| Product | Multi-company HRMS for Indian manufacturing (first client: KUN Aerospace) |
| Size | 370 pages · 711 API routes · 288 database models |
| Stack | Next.js 16.3 (App Router) · React 19 · Tailwind 4 · Prisma 6.19 · SQL Server |
| Auth | Email + password, JWT in an httpOnly cookie (24 h, or 30 days with "remember me") |
| Files | Stored on disk under `uploads/`, served only through a permission-checked API |
| Sensitive data | PAN, Aadhaar, bank numbers encrypted (AES-256-GCM), masked on screen |
| Exports | CSV, styled Excel, PDF (payslips, letters, statements), statutory files (PF ECR, ESI MC, LWF) |
| Background jobs | Biometric sync, notification dispatch, document expiry, workflow escalation, learning reminders, visitor overdue, scheduled announcements |
| Tests | Vitest integration tests against the dev DB; one Playwright end-to-end spec (F&F) |

### Modules

| # | Module | Pages | Status |
|---|---|---|---|
| 1 | Administration & Superadmin | 15 | ✅ (WhatsApp, utility settings are config only) |
| 2 | Masters | ~80 | ✅ |
| 3 | Employees | 30 | ✅ |
| 4 | Workforce (Time Office) | 18 | ✅ with open policy gaps |
| 5 | Payroll | 30 | ✅ with gaps listed in §8 |
| 6 | Approval Center | 23 | ✅ |
| 7 | ESS (Employee Self-Service) | 25 | ✅ (OT slip is mock data) |
| 8 | Recruitment & Onboarding | 17 + portal | ⚠ two candidate models, pipeline not joined up |
| 9 | Learning & Development | 35 | ✅ |
| 10 | Performance | 5 | ⚠ goal-setting only; appraisal not built |
| 11 | Visitor & Gate | 11 | ✅ |
| 12 | Compliance (Factories Act forms) | 7 | ✅ / ⚠ Form 21, 22 layouts pending |
| 13 | Reports | 58 real pages | ✅ |
| 14 | Dashboards | 13 | ✅ |
| 15 | Document Management | 3 | ✅ (no virus scan) |

---

## 2. Platform & security

### 2.1 Login and accounts
- Login by email and password; generic error on failure; inactive company blocks login.
- Forgot password: emailed link, valid 1 hour, single use. Change password from the profile page.
- Password minimum: 8 characters (self-service), 6 (admin-created) ⚠ inconsistent.
- ⛔ Not built: account lockout, rate limiting, MFA, password complexity rules, server-side logout of a stolen token.

### 2.2 Companies and modules (Superadmin)
- Superadmin creates companies, creates/resets each company's admin login, and switches modules on or off per company.
- 13 switchable modules: dashboard, masters, recruitment, employees, workforce, payroll, learning, visitor, documents, approval-center, compliance, reports, administration.
- ⚠ ESS and Performance cannot be switched off. Switching off Documents or Approval Center hides the pages but not their APIs.
- Every company's data is separated by `companyId`; cross-company access is logged. ⚠ Many global masters and the recruitment `Candidate` model have no company column.

### 2.3 Roles and permissions
- Permissions are keyed `module.submodule.page.action` (e.g. `employee.kyc.reveal`, `payroll.processing.approve`).
- Starter roles per company: `company-admin` (all), `hr-admin` (all except admin), `hr-viewer` (read-only).
- Roles are per company and editable; the permission list itself is fixed by seed scripts.
- **Data scope** per user: Global, Company, Unit, Site, Department, Sub-department, Cost Centre, Reporting Tree (direct / all, 10 levels), or a named employee list. ⚠ Only the Employees module applies it; other modules filter by company only.
- Admin pages: Users, Roles, Permissions (read-only), Page Permissions (read-only), User Scopes, Company Profile, Organization Chart (with headcount and salary cost per node), Announcements, Email Configuration.

### 2.4 Shared services

**Approval workflow engine** ✅ (used by Transfer, Promotion, Designation Change)
- Request types with approval matrices: conditions on amount, designation, department, grade, employment type, location, cost centre; most specific match wins.
- Approver by employee, role, or position (requester's manager L1/L2, department / plant / BU head).
- Quorum: all, any, or N of M. Actions: approve, reject, return, cancel, resubmit. Delegation with date range and amount ceiling.
- SLA in business days (default 2), automatic escalation (max 2 hops), then admin exception queue.
- ⚠ Other approval queues (leave, OT, payroll, recruitment…) use their own module logic, not this engine.

**Notifications** ⚠
- Events, versioned templates with placeholders, per-channel toggles, retry with back-off, in-app inbox.
- In-app delivery works. Password-reset email sends through SMTP. ⛔ All other email, SMS, push and WhatsApp sending is logged only — no transport is connected.

**Documents** ✅
- Document types with class (Public → Restricted), mandatory flags, allowed file types (default pdf/jpg/png, 5 MB), verification and expiry alerts.
- Status: Uploaded → Under Verification → Verified / Rejected / Re-upload Required → Expired / Superseded / Revoked.
- Reference numbers `DOC/<FY>/<serial>`, file hash, version chain. Repository search by category.

**Announcements** ✅ — Policy / Circular / General, draft → published → archived, scheduled publish, expiry, targeted audience, one attachment, read receipts.

**Audit** ✅ — append-only audit log with before/after values; per-employee activity log.

**Other** — 4 colour themes × light/dark; ⌘K module search; an in-app assistant that finds pages by keyword and voice (no AI, no external calls).

---

## 3. Masters

All masters share: search, sort, active/inactive filter, soft delete, read-only mode for viewers, unsaved-changes warning. Simple masters have CSV export and automatic codes (never reused). ⚠ Bulk import exists only for JD Master.

| Group | Masters |
|---|---|
| Organisation | Departments, Sub-departments (sanctioned vs current headcount), Units, Sites, Cost Centres, Projects, Gate Locations, Reporting Structure (tree, bulk manager assignment) |
| Employee classification | Employee Types, Categories, Designations (qualification, budget, linked JD), Grades, Levels |
| Attendance & time | Attendance Policy, Shift Masters (times, grace, night/snack/meal allowance), Shift Rotation Plans, OT Plans, OT Incentive Slabs, Mispunch Policy, Comp-Off Policy, LOM Config, Holidays (declared holidays, department weekly-off, yearly leave calendar) |
| Leave | Leave Masters (accrual type, carry forward, half-day, encashable), Leave Encashment Config |
| Payroll & statutory | Salary Components, Common Logic (gross split %), PF / ESI / LWF Rates, Professional Tax Slabs, State PT Config, TDS Slabs, Income Tax Slabs, TDS Regime Config, Gratuity Policies, Bonus Rates, Attendance Bonus Config, Deduction Rates, Benefit Rates, Loan Types, Rounding Config, Payroll Workflow / Validation / Display Config, F&F Config, Bank File Templates |
| Recruitment | Interview Process, Levels, Types, Criteria, Scores, Panel; Sourcing Channels; Recruitment Status; Recruitment & Joining Approval matrices; BGV Steps; Checklist; Other Joining Documents; Internship Policies; JD Master (versions, tags, bulk upload); Offer / Appointment / Email Templates |
| Performance | Performance Cycles, KRA, KPI |
| System | Approval Chain, Employee ID Config, SLA Config, Dropdown Master, Document Types, Asset Masters |

**Key defaults in code**

| Setting | Default |
|---|---|
| Full day / break | 8 h / 30 min |
| Mispunch | 60 days back-date, 15 requests per month |
| Comp-off | 4 qualifying hours, weekly-off or holiday, expires in 3 months |
| Permission | 2 free hours per month |
| PF | Wage ceiling ₹15,000; pension share 8.33% |
| Bonus | 8.33% minimum; eligibility ceiling ₹21,000; calculation ceiling ₹7,000 |
| Gratuity | 15/26 × years, minimum 5 years |
| Leave encashment | ÷26, maximum 45 days |
| TDS | New regime; cess 4%; standard deduction ₹50,000; 87A rebate ₹12,500 up to ₹5 lakh |
| F&F | Notice 30 days; calendar-day divisor; HR → Finance approval; clearance required |
| Rounding | Net pay to nearest ₹1 |

⚠ Saved but not used by the system: Common Logic (payroll doesn't read it — only pre-fills a new salary revision), Approval Chain for Leave / OT / LOM (only shift change and learning read it), Dropdown Master (employee forms use fixed lists), Income Tax Slabs, Attendance Policy (day status uses a fixed 7-hour rule), Offer / Appointment / Email templates (names only, no body editor).

---

## 4. Employees

### 4.1 List, add, bulk upload
- **List:** server-side search, sort and filters (status, department, designation, type, unit); CSV export; limited to the user's data scope.
- **Add wizard, 5 steps:** Basic → Organisation → Role & Team → Employment Terms → Benefits. Blocks the save when the department is at sanctioned strength.
- **Employee code:** generated on the server (`<prefix><number>`, e.g. RC001); never duplicated. ⚠ Recruitment uses a second, separate ID scheme.
- **Bulk upload:** Excel with 12 sheets joined by biometric Device ID; creates or updates. Validates PAN, Aadhaar, IFSC, dates, master names; PAN and Aadhaar optional. Downloadable error file. Salary/CTC is excluded.

### 4.2 Profile — 15 tabs
Basic · Personal (details, contact, emergency contacts) · Job Profile (dated job history) · Salary Details (revisions, live PF/ESI preview, CTC) · Education & Experience · Passport · Dependents · Benefits · Assets · Skill Matrix · Training (read-only) · KYC & Statutory (masked; reveal is permissioned and logged) · Documents · KPI/KRA · Activity.

### 4.3 Lifecycle
- **States:** Draft, Candidate Converted, Probation, Confirmed, On Notice, Suspended, Long Leave, Separated, Rehired — 22 allowed transitions, each logged.
- **Confirmation:** probation-due queue → reporting manager recommends (confirm / extend / reject) → HR decides → confirmation letter filed.
- **Transfer / Promotion / Designation Change:** request → manager → HR through the workflow engine; on approval a new dated job row is created. Back-dating limit 30 or 90 days.
- **Increment:** driven by payroll salary revision (§8.4).
- **Rehire detection** by PAN / Aadhaar when converting a candidate.

### 4.4 Letters (11 types + relieving)
Bonafide, Confirmation, Designation Change, Increment, Internal Transfer, Internship Acceptance, Internship Completion, Promotion, Service, Show Cause, Warning, Relieving.
- PDF on company letterhead, running reference number per type and year, filed in the document store with a register.
- ⚠ Letter wording is fixed in code; no template editor.

### 4.5 Separation
- **Exit form / interview:** exit type (resignation, termination, retirement, death, absconding, contract expiry, other), notice days required / served / waived, rehire eligibility. Deactivates the employee and moves their reports to the next manager.
- **No-Due form:** four clearances — Manager, IT, Finance, HR. All four needed before F&F (payroll can override with a remark).
- ⚠ The exit form does not move the lifecycle state to On Notice / Separated.

---

## 5. Workforce (Time Office)

### 5.1 Attendance
- **Sources:** biometric device API (first-in / last-out), mobile-app punches with GPS from the legacy ERP database, CSV import, manual entry. Sources are merged — earliest in, latest out.
- **Sync:** automatic (default every 8 h for devices), manual on demand. Never overwrites locked months or days edited by a person.
- **Day statuses:** Present, Half Day, Absent, Missing Punch, Leave, LOP, Weekly Off, Holiday, On Duty, Permission.
- **Rules:** ≥ 7 h worked = Present, less = Half Day ⚠ fixed in code, client figure pending. Late, early-out and OT minutes calculated from the assigned shift; night shifts handled.
- **Screens:** Daily, Monthly grid, Employee Overview (table/calendar, 6-month trend), Biometric sync, Regularization Summary, Time Office Final.
- **Month close:** Open → Finalized → Frozen → Ready for Payroll. Payable days = calendar days − absent − half-days × 0.5 − LOP. Reopen needs a reason. Payroll holds any employee whose month is open or unverified.

### 5.2 Shifts
Shift plan calendar, rotation plans (weekly cycle), bulk shift upload (CSV/Excel), shift change request with configurable approval chain, department weekly-off.

### 5.3 Leave
- Apply (full / half day), server calculates days excluding weekly-offs and holidays; blocks overlap and days already worked.
- **Chain:** Reporting Manager → HR. Balance deducted at HR approval. Cancel refunds the balance.
- Annual credit run (earned leave by days worked), carry forward, bulk import, leave encashment request, holiday calendar.
- **Leave conflicts:** a punch on an approved leave day goes to an HR queue (mark present or keep leave).
- ⚠ Notice period, back-date limit, min/max days and probation rules are stored but not enforced (waiting on client values).

### 5.4 Overtime, Comp-Off, LOM
- **OT:** detected from punches for OT-eligible employees → Reporting Manager → HR. HR settles as **OT pay** or **Comp-off**. Bulk approve/reject. Day factors: weekday ×1, weekly-off ×1.5, holiday ×2.
- **Comp-off:** request against a worked weekly-off/holiday; credits 1 day. ⚠ Minimum hours and 3-month expiry not enforced; no expiry job.
- **LOM (Loss of Minutes):** late + early-out minutes beyond grace, less approved permission; HR-only approval; deducted in payroll.
- ⚠ Employee-raised OT requests have no approval screen.

### 5.5 Other requests
| Request | Chain | Notes |
|---|---|---|
| Permission | RM → HR | 2 h/month; ⚠ blocks above the limit instead of converting excess to LOP at submission |
| Mispunch | RM → HR | In/out correction; one open request per date; withdraw allowed |
| On-Duty | RM → HR | Date range, location, purpose, GPS |
| WFH | RM → HR | ⚠ records 0 working minutes |
| Shift change | Configurable chain | Creates a shift override |

### 5.6 Benefits
Read-only view of benefit rates by employee type (canteen, petrol, etc.). Night allowance is paid per night-shift day from the shift master.

---

## 6. Approval Center

| Area | Queues |
|---|---|
| Workforce | Leave, Mispunch, On-Duty, WFH, Permission, Overtime, LOM, Leave Conflicts |
| Employees | Confirmation, Transfer, Promotion, Designation Change, Increment |
| Payroll | Salary Processing, Salary Revision, Full & Final |
| Recruitment | Hiring, Final Selection, Offer, Joining |
| Visitor | Visitor Pass |
| Learning | Nominations |
| Audit | Approval History (leave, mispunch, permission, on-duty, WFH — both stages with actor and time) |

- Standard workforce chain: `pending_manager → pending_hr → approved / rejected / cancelled`. Reject always needs a reason.
- Managers see only their own team's requests; HR sees the company.
- ⚠ Approval History does not include OT, LOM or comp-off.

---

## 7. ESS (Employee Self-Service)

| Feature | What the employee can do |
|---|---|
| Dashboard | Attendance flags, missing/absent entries, my requests, my approvals, leave balance, latest payslip, celebrations, announcements |
| Attendance | Month view with summary |
| Leave | Apply, preview days, track, cancel; leave encashment request |
| Requests | Permission, Mispunch, On-Duty, WFH, Shift Change, Comp-Off, OT Request |
| Payslip | List and PDF (after the run is approved) |
| Loans | Apply (interest-free), view EMI schedule |
| F&F | View settlement once approved |
| Profile | Edit contact and emergency contact; bank/KYC read-only, masked |
| Documents | Upload, view, withdraw |
| Benefits, Holiday Calendar, Announcements | View |
| My Trainings | Enrol, check in, feedback, assessments, induction |
| My Team (managers) | Team leave and attendance |
| Visitor | Request a pass; approve visitors as host |

⚠ OT Slip shows mock data. ⚠ Income-tax declaration has APIs but no ESS screen. ⚠ Manager Dashboard exists but is not in the menu.

---

## 8. Payroll

### 8.1 Monthly run
- **Stages:** Draft → Calculated → (Validated) → (Submitted) → Approved → Locked → (Posted). Bracketed stages are optional per company.
- **Calculate:** all active employees with a salary revision. Employees with an open or unverified attendance month go on **Hold**.
- **Validate:** negative net, net below minimum %, deductions above limit, OT above limit, duplicate components → Hold; plus warnings.
- **Lock:** freezes attendance for the month and files every payslip PDF in the document store.
- **Adjustments:** inline line edits, ad-hoc additions/deductions, bulk ad-hoc by CSV, line hold/release.
- One-click auto-payroll (calculate → approve → mark processed).
- ⛔ No reopen / rollback of a locked run. ⚠ Multi-stage payroll approval and cut-off day are configurable but not enforced.

### 8.2 Calculation
- **Earnings:** salary components prorated by payable days ÷ working days; daily and hourly wage types supported.
- **Automatic additions:** OT pay, OT incentive slab, attendance bonus, night allowance, shift bonus, petrol, double-machine incentive, performance incentive, arrears, bonus.
- **Automatic deductions:** PF, ESI, Professional Tax, TDS, LWF, LOM, loan EMI, canteen, health insurance, LIC, benefit-rate deductions.
- **OT pay:** hourly rate = basis (Gross / Basic / Basic+DA / Basic+DA+HRA / fixed) ÷ working days ÷ 8 × multiplier × day factor, with daily cap and rounding slab.
- **Net** = gross + other earnings − statutory − other deductions, rounded per config.
- ⛔ No formula engine; components are amounts, not formulas.

### 8.3 Statutory
| Item | Rule |
|---|---|
| PF | On PF-flagged components, capped at wage ceiling or employee restriction; employer split into EPS and EPF |
| ESI | Eligible when gross ≤ ceiling; on ESI-flagged components |
| Professional Tax | State slab on gross; half-yearly report |
| LWF | Flat or %, monthly / half-yearly / yearly ⚠ single state only |
| TDS | Old and new regime, declarations with proofs, HR verification, annual summary, quarterly and 24Q reports ⚠ both regimes share one slab table; challan section not built |

Statutory outputs: PF ECR text file, ESI monthly-contribution CSV, LWF board CSV. ⚠ No statutory rates are pre-loaded — they must be entered in Masters.

### 8.4 Other processing
| Process | Summary |
|---|---|
| Salary revision | Annual / promotion / special; by %, fixed amount or revised gross; Manager → HR; creates a new salary version |
| Arrears (auto) | Difference for already-paid months after a back-dated revision, with PF/ESI difference |
| Arrears (manual) | Entered, approved, applied to a chosen run |
| Bonus | Statutory bonus by basic projection or actual net pay; eligibility check; approve → paid through a run |
| Gratuity | 15/26 × eligible salary × years, 5-year minimum, ceiling; triggered by exit |
| Leave encashment | Request → approve → queued ⚠ payroll does not pick it up yet |
| Performance (PMS) incentive | Company % + individual % of a base, attendance-prorated; submit → review → approve → finalize; Excel import |
| Double-machine incentive | Monthly HR entry (double machine, attendance bonus, shift incentive, weekly OT incentive, referral); approve → paid; Excel import |
| Loans | Interest-free or reducing-balance EMI; approve → disburse → auto-deduct → close |
| Project allocation | Split each employee's cost across projects (must total 100%) |

### 8.5 Full & Final settlement
- Needs an exit record and the four clearances.
- **Pays:** unpaid salary, leave encashment, gratuity, proportionate bonus, arrears, incentive, notice pay.
- **Recovers:** notice shortfall, loan balance, assets, PF / ESI / PT, remaining TDS.
- **Flow:** Calculated → Manager → Submitted → Approved → Finance Verified → Paid → Completed (hold, reject, reopen available). No one person may do two steps.
- Outputs: settlement statement PDF, bank CSV, accounting journal, employee view in ESS.

### 8.6 Outputs
Payslip (Form 25B layout, single and bulk PDF) · Bank file from templates (Kotak, NEFT) · Bank transfer · Run summary · Reconciliation.
⚠ Bank file: Excel format is not built, and the file includes only lines in "OK" status — it comes out empty after auto-payroll marks lines Processed.

---

## 9. Recruitment & Onboarding ⚠

**Built**
- Job postings linked to an active JD; sourcing channels; applicant register (`APP/YYYY/NNNN`, duplicate mobile/email blocked) with statuses Registered → Screening → Interview → Doc Verification → Selected → Offered → Joined / Rejected.
- Interview engine: process per department + designation, levels, types, panels, weighted criteria, pass mark (default 70%), scheduling, evaluation with recommendation.
- Final selection, offer letter (`HRM/OFL/YYYY/NNNN`), appointment order, joining checklist, statutory joining forms (PF Form 2, ESI Form 1, Gratuity Form F, joining form), internship.
- Push to Employee (creates the employee record and moves documents).
- **Candidate portal** (link with token, no login, 30 days): application status, interviews, offer accept/reject, documents, message HR.
- Dashboard and 9 reports (pipeline, time-to-hire, SLA breach, source-wise, offer acceptance, rejection, interviewer, joining, BGV).

**Gaps**
- ⚠ Two candidate models: the Applicants screens use one; Interviews, Offer and Joining use the other. No screen registers a candidate in the second model, so the pipeline is not joined end to end.
- ⛔ Manpower requisition; multi-level approval routing (matrices are stored only); offer / appointment / form PDFs; real email sending; BGV screen; call-interview screen.
- ⚠ Most recruitment APIs check login only, not role permissions.

---

## 10. Learning & Development ✅

| Area | Features |
|---|---|
| Needs | Training needs from skill gap, TNA, mandatory, manager, promotion, new joining; approval |
| Planning | Annual plan (multi-stage approval), monthly plan, calendar with trainer/venue clash check, resource booking |
| Delivery | Programs, schedules, nominations (capacity, cut-off, double-booking checks), attendance (manual, QR self check-in, pull from HRMS attendance) |
| Evaluation | Feedback, Kirkpatrick L1–L4 effectiveness with 30/60/90-day follow-up, pre/post assessments, question bank (9 question types), auto-scoring |
| Skills | Skill and competency catalogues, requirements by role, skill matrix, automatic level promotion |
| Development | Recommendations from gaps, IDP, induction (auto-assigned to new joiners), OJT, mentors |
| Resources | Trainers, providers, venues, methods, documents, checklists |
| Cost | Budgets by department/year, cost items, external training with payment status |
| Governance | Policy, compliance tracker for mandatory training, certificates and certifications with expiry alerts, audit, 11 reports, dashboard |

⚠ No certificate PDF is generated (upload only).

---

## 11. Performance ⚠

**Built:** cycles (annual / half-yearly / quarterly), KRA and KPI masters, goal templates (weights must total 100), bulk goal assignment, employee accept / return, cycle overview, goal coverage report.

⛔ **Not built:** actuals entry, self / manager / reviewer rating, rating scale, scoring, HR finalisation, appraisal dashboards. The payroll performance incentive is not linked to goals or ratings.

---

## 12. Visitor & Gate ✅

- **Visitor pass:** request (HR, employee via ESS, or walk-in by security) → host / rule-based approval → check-in → check-out. Statuses: Draft, Pending Approval, Approved, Checked In, Checked Out, Rejected, Returned, Cancelled.
- QR code pass emailed on approval; scan limit (10) and validity (24 h) enforced; photo at check-in optional; badge and gate-pass PDFs.
- Watchlist blocks by mobile or ID; duplicate live pass blocked; overdue visitor alert every 15 minutes.
- **GNR (Gate Number Register) — material movement:** inward, outward, returnable, non-returnable, service/repair against a DC number. Create → authorize → gate inward/outward → department acknowledgement. Duplicate DC blocked.
- Configuration: approval rules, GNR routing to store / purchase / service, gate locations, dropdowns, settings.
- Reports: visitor register, current inside, GNR register, gate audit; security dashboard.
- ⚠ SMS / WhatsApp alerts are logged, not sent.

---

## 13. Compliance (Factories Act)

| Form | Content | Status |
|---|---|---|
| Form 15 | Leave with wages register (yearly and monthly) | ✅ |
| Form 21 / 22 | Half-yearly and annual return figures | ⚠ official layout pending |
| Form 25 | Muster roll | ✅ |
| Form 25B | Statutory payslip | ✅ |
| Form 25C | Photo ID card | ✅ |
| ASI Return | Annual Survey of Industries monthly figures | ⚠ contract / staff split missing |

---

## 14. Reports (58)

| Category | Reports |
|---|---|
| Attendance | Summary, Statement, Overtime, OT Justification, Comp-Off, Leave Summary, Exceptions |
| Payroll | Summary, Detail, Salary Statement, Payslip, OT, OT & Other Incentive, Double Machine, Performance Incentive, PT Slab, Reconciliation, Arrears, Salary Revision, Bank Letters, F&F Register |
| Finance | Salary JV, General Ledger, Cost Centre, Project Cost, Department Salary, Salary Comparison, Comparison Statement, Budget Comparison, Salary Overhead, Salary to Bank, Unpaid Salary/OT, ESI-PF Comparison, Quarterly TDS, TDS 24Q, Revised Salary, ATM List |
| Statutory | PF, ESI, ESI Return ⚠, LWF, Professional Tax |
| Employee | Summary, Birthday, KYC, Headcount |
| Business | Attrition, Bonus, Budget, Increment |
| Performance | Goal Coverage |
| Visitor | Visitor Register, Current Inside, GNR Register, Gate Audit |

Common filters: year, month, payroll run, financial year, unit, department, employee, status. Exports: CSV (most), styled Excel (8), PDF (payslip, incentive, leave, comp-off), print.

---

## 15. Dashboards

Home (headcount, present today, pending approvals, salary cost, attrition, attendance charts) · Attendance Summary · Attrition · FY Summary (7 measures × department × month) · Headcount · Leave Summary · Payroll Processing Status · Payroll Status · Pending Salary (holds with fix links) · Salary BI (slicers, trends, bands, top earners) · Salary Cost · Statutory Summary · Security (visitor and gate).

---

## 16. Known gaps — priority list

**Security**
1. `/compliance` pages and `/api/compliance/*` are not covered by the login check in `src/proxy.ts`.
2. Most recruitment APIs check login only, not role permissions.
3. Data scope is applied only in the Employees module.
4. No lockout, rate limit or MFA on login.

**Payroll correctness**
5. Bank file is empty after auto-payroll (only "OK" lines are exported).
6. OT may be counted twice in net pay when a line is edited or an ad-hoc entry is added.
7. Loan EMI can drop off when a run is recalculated.
8. Approved leave encashment never reaches payroll.
9. No reopen for a locked run.
10. LWF works for one state only; TDS regimes share one slab table.

**Time office (waiting on client figures)**
11. Full-day / half-day hours, OT weekly/monthly caps, leave notice and limits, comp-off minimum hours and expiry.
12. Comp-off through OT approval appears unreachable and double-credits; OT cash + comp-off for the same day is possible.
13. Permission excess is blocked instead of becoming LOP; WFH records zero minutes.

**Not connected**
14. Email (except password reset), SMS, WhatsApp sending.
15. Recruitment: two candidate models; no offer/appointment PDFs.
16. Performance appraisal (ratings, scoring) not built.
17. ESS OT slip is mock data; ESS income-tax screen is missing.
18. Several masters are saved but not read (Common Logic, Approval Chain for leave/OT/LOM, Dropdown Master, Income Tax Slabs, Attendance Policy).
