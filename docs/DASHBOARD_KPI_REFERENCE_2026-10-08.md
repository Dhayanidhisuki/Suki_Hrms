# Dashboard / Summary / Overview — KPI Reference (2026-10-08)

Every KPI number on the dashboard, summary and overview pages: **what it counts, how, and from where**,
plus problems (⚠) found while tracing. Read-only audit — nothing was changed.

All routes scope by the logged-in company (`x-company-id`) unless marked **no company filter**.
"Server" = computed in the API route; "client" = computed in the page.

---

## 0. Engine facts that affect many payroll KPIs

| # | Fact | Where |
|---|---|---|
| A | `grossEarnings` = recurring earning components only (attendance-adjusted). **OT, OT incentive, attendance bonus, allowances, performance incentive live in `otherEarningsTotal`, not gross.** Net = gross + otherEarnings − PF ee − ESI ee − PT − TDS − otherDeductions. So "gross − net" is NOT total deductions, and net can exceed gross. | `src/lib/payrollCalculation.ts:1005-1015` |
| B | `otherDeductionsTotal` already contains LOM, LWF, health insurance, LIC, loan, canteen. Adding those on top = double count. | `payrollCalculation.ts:775-832` |
| C | `pfEmployer` excludes EPS (EPS is its own column `epsEmployer`). No dashboard sums EPS. | `payrollCalculation.ts:379-381` |
| D | A line held for **attendance** has gross/net/statutory = 0. Only validation-rule holds keep amounts. | `payrollCalculation.ts:230-256` |
| E | `/api/payroll/runs` ignores `?limit=` — always returns every run. | `src/app/api/payroll/runs/route.ts:18-22` |
| F | Two scopes: `reports/payroll-summary` + `runs/[id]/summary` = **OK lines only, leavers included**. Raw-SQL `salary-bi` + `fy-crosstab` = **HOLD lines included, leavers excluded by default**. Neither checks run status (DRAFT counts). | — |
| G | Department/unit = employee's **current** JobInfo (`effectiveTo IS NULL`), not the one at the time. | all |

---

## 1. Home — `/` (OverviewDashboard)

API `GET /api/dashboard/overview` (`src/app/api/dashboard/overview/route.ts`). Needs `employee.view`. "Today" = UTC midnight.

| KPI | How it is counted | ⚠ Notes |
|---|---|---|
| Total Headcount | `Employee` count, `deletedAt null`, `isActive true` (route:97-107) | Ignores `status` — resigned/terminated with `isActive=true` still counted |
| ↳ "N departments" | distinct current departments (no dept → "Unassigned") | "Unassigned" counts as a department |
| Present Today | today's `DailyAttendance` with status Present + HalfDay + OnDuty (route:170-176) | HalfDay = 1 full present; inactive employees' rows included |
| ↳ "X% present of marked" | present ÷ all marked rows × 100 | Denominator includes WeeklyOff/Holiday/MissingPunch → % drops on off-days |
| Pending Approvals | Leave (`pending_manager`/`pending_hr`) + OT (`DailyAttendance.otApprovalStatus` pending_*) + Comp-off (`pending`) (route:124-130) | All-time, no date limit; OT counted per day |
| Monthly Salary Cost | Σ `grossEarnings` of the newest of last 6 runs with gross > 0 (route:146-305) | Any run status (DRAFT too); HOLD lines in; excludes OT (A) |
| ↳ "incl. ₹X OT" | Σ `otAmount` same run | Text says "incl." but OT is not inside gross (A) |
| Attrition (12 mo) | exits (`ExitInterview.exitDate` last 12 months) ÷ **today's** active headcount × 100 (route:142-354) | Not average headcount; future-dated exits in current month counted |
| Gauge: Present/Late/On Leave/Absent | Late = lateMinutes > 0; Leave = Leave+Permission; Absent = Absent+LOP | Slices don't add up to "marked" (WO/Holiday/MissingPunch in no slice) |
| Not marked yet | max(0, headcount − marked) | Mixes active-only headcount with all marked rows |
| Statutory Summary | Σ PF ee/er, ESI ee/er, PT, TDS of that run | HOLD lines included; no EPS (C) |
| Payroll Processing | OK / HOLD line counts of newest run; Gross at risk = Σ gross of HOLD lines | Attendance holds have gross 0 (D) |

## 2. Admin — `/admin`

API `GET /api/admin/dashboard`. All server counts.

| KPI | How it is counted | ⚠ Notes |
|---|---|---|
| Total Users | `User` where company, not deleted | |
| ↳ "N linked to employees" | `Employee` with `userId` not null | Counted from Employee side — can disagree with Total Users |
| Active / Inactive Users | `isActive true`; inactive = total − active; badge % = active ÷ total | |
| Roles (+ "N active") | `Role` not deleted (+ `isActive`) | Total includes inactive roles |
| Permission Catalog | `Permission` active, not deleted | Global (no company) — intended |
| Permissions Granted | `RolePermission` rows for company roles | Includes grants on inactive/deleted roles and permissions |
| User Scopes (+ active) | `UserScope` count | Includes scopes of deleted users |
| Announcements | `status PUBLISHED`, badge = `DRAFT` count | Expired published items still counted |

## 3. Headcount — `/dashboard/headcount`

API `GET /api/reports/headcount`. Base set: `Employee` company, not deleted, `isActive true`.

| KPI | How | ⚠ |
|---|---|---|
| Total Headcount | count of base set | Ignores `status` |
| ↳ N departments | distinct depts (no dept → "Unknown") | Home calls the same bucket "Unassigned" |
| Largest Department | dept with highest count | Can be "Unknown" |
| Employee Types | distinct employee types | "Unknown" counted |
| Designations | distinct designations | Subtitle "on the payroll" is wrong — it's active employees |
| — | Latent bug: `asOfDate` filters `Employee.exitDate` which doesn't exist (route:164-170). Page never passes it. | |

## 4. Attrition — `/dashboard/attrition`

Same API as Home.

| KPI | How | ⚠ |
|---|---|---|
| Attrition Rate (12 mo) | exits 12m ÷ today's headcount × 100 | Same as Home |
| Total Exits | Σ 12 monthly exit buckets | |
| Average per Month | total ÷ **12** | Subtitle says "across N active months" (N = months with exits) — mismatch |
| Current Headcount | active, not-deleted employees | |

## 5. Attendance Summary — `/dashboard/attendance-summary` and `/reports/attendance-summary`

API `GET /api/reports/attendance-summary?year&month` → `MonthlyAttendanceSummary` for company. **No status filter** (OPEN rows counted with FINALIZED), no `isActive` filter.

| KPI | How | ⚠ |
|---|---|---|
| Payable Days | Σ `payableDays` all employees | Person-days |
| ↳ "of N working days" | Σ `totalWorkingDays` all employees | N is person-days (e.g. 26×100), reads like month days |
| LOP Days | Σ `lopDays` | Report page shows `toFixed(0)` → half days rounded |
| Overtime | Σ `otMinutesTotal` (calculated, not approved) | |
| Late + Early Out | Σ late min + Σ early-out min | |
| Report Totals table | Σ of 9 fields incl. permission hours, holiday worked | |
| Days Composition donut | payable, LOP, holiday-worked | Holiday-worked may double count if inside payable |
| Dept chart | rows per current dept | Counts employees with a summary row, not true headcount |

KPI row only shows when there are summary rows — current unprocessed month shows empty.

## 6. Leave Summary — `/dashboard/leave-summary`

API `GET /api/reports/leave?year&month`. Applications overlapping the month (`fromDate < monthEnd AND toDate >= monthStart`).

| KPI | How | ⚠ |
|---|---|---|
| Applications | all overlapping applications | Includes **cancelled** → Approved+Pending+Rejected < total |
| Approved | status `approved` | |
| ↳ "N days granted" | Σ (toDate − fromDate + 1) of approved | Full span, not clipped to month; calendar days; half-day = 1; ignores stored `numberOfDays` |
| Pending | `pending_manager` + `pending_hr` | |
| Rejected | `rejected` | "Declined this month" = leave dates in month, not rejection date |
| Balances "N rows · X days closing" | `LeaveBalance` rows, Σ `closingBalance` | **Ignores year** — all years' balances summed |

## 7. Leave Summary report — `/reports/attendance/leave-summary`

API `/api/reports/attendance/leave-summary`. Applications where `fromDate` in month OR `toDate` in month.

| KPI | How | ⚠ |
|---|---|---|
| Total | all matched applications | **Bug:** leave spanning the whole month (starts before, ends after) is missed |
| Approved / Pending Mgr / Pending HR / Rejected / Cancelled | status counts | |
| By Leave Type: Days | Σ `numberOfDays` per type | Includes rejected + cancelled days |
| Balances | `LeaveBalance` for selected year | (this page does filter year — unlike §6) |

## 8. Security / Visitor — `/dashboard/security`

API `GET /api/visitor/dashboard`. "Today" = **server-local** midnight (others use UTC).

| KPI | How | ⚠ |
|---|---|---|
| Expected Visitors Today | gate passes `APPROVED`, visitDate today | Drops when visitor checks in → it's "still expected" |
| Visitors Inside | `CHECKED_IN`, any date | Stale passes from earlier days counted |
| Pending Approvals | `PENDING_APPROVAL`, all dates | |
| Overdue Visitors | `CHECKED_IN` and `validTo < now` | |
| Today's Check-Ins | `CHECKED_IN` and checkIn today | **Undercounts** — excludes those already checked out |
| Today's Check-Outs | `CHECKED_OUT` and checkOut today | |
| Today's GNR | `GateNumberRegister` created today | By creation time |
| Denied Scans Today | `VisitorScanLog` result DENIED today | |
| Avg Stay Today | avg (checkOut − checkIn) for checked-out today | |
| Inside — By Gate | groupBy gate | Null gate shows 0 (counts non-null column) |
| Inside table | capped at 50 rows | Card is uncapped |
| — | Page doesn't check `res.ok` → 403 crashes the render | |

## 9. FY Summary — `/dashboard/fy-summary`

API `GET /api/dashboard/fy-crosstab` (raw SQL). Apr–Mar. Active employees unless "include leavers". HOLD lines + DRAFT runs included. Permission is `employee.view`, not payroll.

| Measure | How | ⚠ |
|---|---|---|
| Total Salary | Σ `grossEarnings` | Excludes OT (A) |
| No. of Employees | count of payroll lines | "Top 3" sums across months = employee-months |
| Overtime Amount | Σ `otAmount` | Excludes OT incentive |
| No. of Leave | approved `LeaveApplication` count by start month | Applications, not days |
| Employee PF / ESI | Σ employee share | |
| Salary per Employee | salary ÷ employees per cell | Dept view across 2 units shows **sum of two averages** |

## 10. Payroll Processing Status — `/dashboard/payroll-processing-status`

Client counts over `/api/payroll/runs` (all runs ever).

| KPI | How | ⚠ |
|---|---|---|
| Draft / Calculated / Approved / Posted | runs by status | VALIDATED, SUBMITTED, **LOCKED** never counted → tiles ≠ total |
| Employees column | `_count.lines` | Includes HOLD |

## 11. Payroll Status — `/dashboard/payroll-status`

| KPI | How | ⚠ |
|---|---|---|
| Latest Period / Status | newest run by year/month | Can be a future DRAFT |
| Employees | lines in that run | Includes HOLD |
| Total Runs | `runs.length` | Every run ever, not "last 12" (E) |

## 12. Pending Salary — `/dashboard/pending-salary`

| KPI | How | ⚠ |
|---|---|---|
| Employees on Hold | HOLD lines in selected run | |
| ↳ "% of total workforce" | hold ÷ run lines | Label wrong — it's % of run |
| Salary Cleared | lines not HOLD | |
| Gross at Risk | Σ gross of HOLD lines | Attendance holds = 0 (D) → usually ₹0 |
| All Runs › On Hold column | filled only for runs you've clicked | **Bug:** unopened runs show "✓ Clear" |
| — | Emp Code column always blank (`employeeCode` not selected by API) | |

## 13. Salary BI — `/dashboard/salary-bi`

API `/api/dashboard/salary-bi` (raw SQL). HOLD + DRAFT included. **Department dropdown does not change the KPI cards.**

| KPI | How | ⚠ |
|---|---|---|
| Total Gross | Σ `grossEarnings` | Excludes OT (A) |
| ↳ net paid | Σ `netSalary` | Can exceed gross |
| Highest / Lowest Paid Dept | by total gross (not per head) | |
| Overtime (+ perf incentive) | Σ `otAmount`, Σ `performanceIncentive` | |
| Canteen | largest component matching /canteen/i | Only one component picked |
| Donut "other" | otherDeductions + LOM + LWF + health + LIC | **Double count (B)** |
| Salary bands | employees by gross band | **Whole-year mode compares annual sum to monthly bands** → everyone "Above 2L" |
| Breakdown Total Ded. | gross − net | Understated / can be negative (A) |
| 6-month trend | last 6 calendar months | Ignores selected period and leaver toggle |

## 14. Salary Cost — `/dashboard/salary-cost`

API `/api/reports/payroll-summary` — OK lines only, leavers included.

| KPI | How | ⚠ |
|---|---|---|
| Gross Earnings | Σ gross, OK lines | Excludes OT (A) |
| Net Payable | Σ net, OK lines | |
| ↳ "X deducted" | gross − net | Wrong (A) — can be negative |
| Overtime | Σ `otAmount` | Subtext "Included in gross" is **false** |
| Highest / Lowest Dept | by total gross | |
| Employees Paid | OK line count; avg = gross ÷ OK | |
| Donut "Other" | otherDeductions + LOM + LWF + health + LIC | **Double count (B)** |
| Headcount by Dept | OK lines per dept | Subtitle says "in this run" but HOLD excluded |

## 15. Statutory Summary — `/dashboard/statutory-summary`

Totals from payroll-summary (OK only, leavers in); breakdown from salary-bi (HOLD in, leavers out) → **rows won't add up to KPI totals.**

| KPI | How | ⚠ |
|---|---|---|
| Total Remittance | PF ee+er + ESI ee+er + PT + TDS + LWF | **Excludes EPS (C)** → PF understated ~8.33% of PF wages |
| Provident Fund | `pfEmployee` + `pfEmployer` | Employer = 3.67% EPF only |
| ESI | ee + er | |
| PT + TDS | sum | |

## 16. Payroll Output Summary — `/payroll/outputs/summary`

API `/api/payroll/runs/[id]/summary`.

| KPI | How | ⚠ |
|---|---|---|
| Total Employees | all lines | |
| Processed (OK) / On Hold | status counts | Other statuses not shown → OK+Hold < total |
| Totals (Gross, OT, Other Earnings, PF, ESI, PT, TDS, LOM, LWF, Health, Net) | Σ over OK lines | **Doesn't reconcile:** OT shown twice (inside Other Earnings); LOM/LWF/Health shown though inside otherDeductions (not shown); LIC, ESI er, EPS missing |
| By Employee Type | count/gross/net per current type | |

## 17. TDS Annual Summary — `/payroll/tds/annual-summary`

API `/api/payroll/tds/projection` → `src/lib/tdsCalculation.ts`.

| KPI | How | ⚠ |
|---|---|---|
| Regime | latest approved declaration → company default → NEW | |
| Taxable Income | max(0, gross **YTD** + other income − deductions) | Uses YTD actual, not projected annual → understated mid-year; any run status, HOLD lines in |
| Annual Tax | slab − 87A + surcharge + cess | Slabs global, same for OLD and NEW; no marginal relief |
| Remaining Tax / Projected TDS | (annual − TDS YTD) ÷ remaining months | |
| — | Default FY wrong in Jan–Mar; month labels hardcoded April-first | |

## 18. Payroll Summary report — `/reports/payroll-summary`

Same API as §14.

| KPI | How | ⚠ |
|---|---|---|
| Total Employees / OK / HOLD | line counts | Other statuses in neither |
| Totals (15 rows) | Σ each field, **OK lines only** | HOLD pay excluded but HOLD counted in Total Employees |
| Net vs Deductions chart | deductions = max(gross − net, 0) | Wrong (A) |
| Cost Composition | Net, PF ee+er, ESI ee+er, TDS, Other | Omits PT/LWF/LOM/health/LIC; mixes employer cost into deductions |

## 19. Employee Summary report — `/reports/employee/summary`

No KPI cards. Lists all employees incl. terminated/resigned. Dossier below table: payroll from **every run status incl. DRAFT + HOLD**; gross here = gross + otherEarnings (different from every other page).

---

## 20. ESS — `/ess/dashboard`

API `/api/workforce/my-dashboard`. Own employee only (no companyId filter on own requests).

| KPI | How | ⚠ |
|---|---|---|
| Present | summary `presentDays`, else count Present+OnDuty days | Fallback ignores HalfDay |
| Absent | summary `absentDays`, else Absent+LOP | Two paths mean different things |
| Leave | summary `leaveDays`, else Leave days | |
| Worked Hrs | Σ `workingMinutes` ÷ 60 | Reads non-existent `totalWorkingMinutes`, always fallback |
| OT Hrs | Σ (approved ?? calculated) ÷ 60 | Unapproved OT counted |
| Missing / tab counts | MissingPunch or Present without punch | **Capped at 8** (`.slice(-8)`) |
| Leave donuts | closing ÷ (opening + accrued + CF + adjusted) | Only 2 donuts; pending not subtracted |
| Permission Balance | free − (approved + pending) hours | **Current real month**, ignores selector |
| Comp-Off Balance | `CompOffBalance` balance/earned/used | All-time |
| My Requests (10) | own pending requests per type | All-time |
| My approvals (6) | `pending_manager` items for all reports down the chain | Includes indirect reports you don't approve |
| Service Records Approved | approved requests in year | WFH/On-Duty labelled "days" but counts requests |
| Payslip Net Pay | latest line in APPROVED/LOCKED run | |
| Announcements unread | unread in visible list | Only 5 shown |

## 21. Manager — `/manager/dashboard`

API `/api/manager/dashboard`. Team = full reporting chain below you. **No company filter.**

| KPI | How | ⚠ |
|---|---|---|
| Team Size | all reports (direct + indirect) | Secondary-manager reports excluded |
| Present / Absent / On Leave / Missing Punch Today | today's DailyAttendance by status | Absent excludes LOP; unmarked people in no card |
| Pending Approvals (+5 tiles) | `pending_manager` Mispunch, OT, Leave, Permission, Salary revision | `pending_hr` excluded; OTRequest not counted |
| Team list | | **Capped at 50** |

## 22. Learning — `/learning/dashboard`

API `/api/training-dashboard`. Month/year boundary = server local time.

| KPI | How | ⚠ |
|---|---|---|
| Completion Rate | COMPLETED ÷ (SCHEDULED + COMPLETED) schedules | |
| Upcoming Sessions | SCHEDULED, date ≥ now | |
| Needs Attention | TNA + nominations + feedback + mandatory pending | **Double counts** mandatory PENDING nominations |
| Hours per Employee | completed hours (6 months) ÷ distinct attendees (all-time) | Mismatched periods |
| Completed This Month / Training Hours (Month) | by `updatedAt` | Editing an old schedule re-counts it |
| Coverage | distinct attendees ever ÷ active employees | Can exceed 100% |
| Attendance | attendance rows ÷ approved nominations, capped 100 | Different units |
| Assessment Pass / Avg Score / Avg Improvement | from submitted attempts | |
| Competency Records | count of `EmployeeCompetency` rows | Variable called "gaps" — it's a row count |
| Competency / Skill Gap %, Gap Closure % | required > current over matching employee×requirement pairs | |
| Est. Cost YTD | Σ program **estimated** cost | Hint "All recorded cost heads" wrong |
| Budget Utilization | utilized ÷ approved (or allocated) | |

## 23. Recruitment — `/recruitment/dashboard`

API `/api/recruitment/dashboard-stats`. **No company filter and no permission check.**

| KPI | How | ⚠ |
|---|---|---|
| Applied | all non-deleted candidates ever | |
| Screening / Interview / Offer / Hired | candidates by status stage category; Hired = JOINED | |
| Time-to-Hire | avg (joining − applicant date) | Missing applicant date adds 0 but counts → avg too low |
| Offer Acceptance | Accepted ÷ (Sent+Accepted+Rejected+Expired) | |
| Open Postings | JobPosting status Open | |
| SLA Breach | days since last activity > stage SLA | Any activity resets clock |
| Open Jobs / Recent Candidates badges | list length | **Capped at 6** |

## 24. Portal — `/portal`

No KPIs — candidate's own status text and offer CTC.

## 25. Performance — `/performance`

API `/api/performance/cycle-overview`. Only when exactly one ACTIVE cycle.

| KPI | How | ⚠ |
|---|---|---|
| Draft / Pending Acceptance / Accepted / Returned / Completed | goal sets by status | Assessment-stage statuses not shown → tiles ≠ total; Accepted shrinks as assessments start |
| Needs Action | RETURNED, or PENDING_ACCEPTANCE > 7 days | Null `submittedAt` never flagged |

## 26. Attendance Overview — `/workforce/attendance/overview`

**Company view** (`/overview/company`):

| KPI | How | ⚠ |
|---|---|---|
| Total Employees | active, not deleted (today) | |
| Present / Absent / LOP / Early Out / Overtime / Leave | employee-days in month, each day in **one** bucket | A Present day with OT counts only as Overtime; Present+0 minutes → Absent; leavers dropped from past months |
| Attendance rate | (present+OT+early+half) ÷ (days − WO − holiday) | |

**Single employee view:**

| KPI | How | ⚠ |
|---|---|---|
| Present "of N days" | Present+OnDuty + 0.5×HalfDay | |
| Paid days | present + WO + holiday + leave | Not payroll's `payableDays` |
| Absent / LOP | status counts | Sundays/holidays w/o punch relabelled |
| Late come | days lateMinutes > 0, Σ minutes | |
| Working / expected time | Σ working min / shift min over non-off days | |
| Approved / system OT | Σ approved / Σ calculated | |
| Permission balance | free − approved | Ignores pending (ESS counts pending) — disagree |
| OT Pending / rejected | `otApprovalStatus === 'pending'` | **Always 0** — real values are `pending_manager`/`pending_hr` |
| Employee picker | `/api/employees?limit=500` | Only first 500 selectable |

## 27. Regularization Summary — `/workforce/attendance/regularization-summary`

| KPI | How | ⚠ |
|---|---|---|
| Total Pending | Σ pending_manager + pending_hr of mispunch, permission, OT | |
| Mispunch / Permission / OT pending, approved, rejected | status counts in month | Cancelled silently dropped; OTRequest not included |
| Excess → LOP | approved permissions with `exceedsAllowance` | Counts requests, not hours |
| Approved OT vs Comp-Off | comp-off = `otSettlementType COMP_OFF`; OT = approved − comp-off | |

---

## 28. Shared KPI row on list/master pages (`useModuleStats` → `/api/stats/[module]`)

| Page | Cards | How |
|---|---|---|
| Employees | Total / Active / Inactive | `Employee` by `isActive` (not status) |
| Departments | Total, Active, Total Headcount (+ Sanctioned) | headcount = current JobInfo of active employees |
| Sub-departments | Total, Active, Avg Team Size | "Sanctioned strength variance" is actually a ratio |
| Units | Total, Active, GSTIN Compliance % | with GST ÷ active |
| Employee Types / Levels | Total, Active, Mapped staff | |
| Shift Masters | Shifts, 24h Coverage, Avg duration | |
| JD Master | With file / Missing file | |
| Salary Components | Total, Active | |
| Competency / Skill Levels | Total, Active, Inactive | **Always 0 — module not in stats allowlist, API 404s** |

⚠ Master headcount (`src/lib/master-headcount.ts`) has **no company filter** → counts every company.
⚠ `leaves` stats use `'PENDING'` but stored values are `pending_manager`/`pending_hr` → pending always 0.
⚠ `SimpleMasterPage` doesn't refresh KPI cards after create/delete.
⚠ `LifecycleRequestPage` tab counts stop at 200 (`limit=200`).

---

## Top issues (most visible to a client)

1. **"Gross" excludes OT and other earnings everywhere**, and pages label it otherwise ("incl. OT", "Included in gross"); "gross − net = deducted" is wrong.
2. **Double-counted "Other deductions"** donut on Salary BI and Salary Cost.
3. **Statutory remittance misses EPS** — PF under-reported.
4. **Pending Salary "Gross at risk" ≈ ₹0** for attendance holds; unopened runs falsely show "Clear".
5. **Attendance Overview "OT pending" always 0**; Competency/Skill-level KPIs always 0; leave "pending" stat always 0.
6. **Leave Summary** ignores balance year, counts cancelled in total, days not clipped to month; report version misses month-spanning leave.
7. **Payroll Processing tiles skip LOCKED/VALIDATED/SUBMITTED**; "Total Runs" = all runs ever.
8. **Recruitment dashboard has no company filter / permission check**; master headcount and Manager dashboard also not company-scoped.
9. **Silent caps**: ESS Missing (8), Manager team (50), Recruitment badges (6), visitors inside table (50), employee picker (500).
10. Headcount / Home use `isActive` only, not `status` — resigned staff with `isActive=true` still counted.
