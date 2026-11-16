# Reports audit — where every value comes from (started 2026-11-14)

**Goal:** an audit-grade check of all 91 reports. For each report we trace every
value back to the table it is read from and to the module, screen or process
that wrote it, then confirm that the record was written correctly.

**Database:** `hrmsdemo`, company DEMO (id 1). Nothing was changed. Everything
here was found by reading code and running read-only queries.

**Earlier work:** the output check of 2026-11-13 is in
[REPORTS_ACCURACY_PAYROLL_2026-11-13.md](REPORTS_ACCURACY_PAYROLL_2026-11-13.md).

## Checklist used for every report (14 points)
**A. Where the data comes from**
1. Source table and field for each column
2. Which screen or process writes it, and when
3. Live test: create a record through the screen and see it in the report

**B. Correct values**
4. Hand check
5. Cross-report agreement
6. Rule or salary in force that month

**C. Who is included**
7. Status filters
8. Joiners, leavers and transfers
9. Company and manager scope

**D. Dates**
10. Indian date vs UTC
11. Month, quarter and financial-year boundaries

**E. Audit-grade behaviour**
12. Same numbers on a re-run after the month closes
13. Edge cases
14. Export = screen

**Result codes:** **OK** · **SRC** (the module records it wrong) · **RPT**
(the report reads it wrong) · **DATA** (demo data only)

---

## Part 1 — The four shared sources

Most reports read one or more of these. A fault here shows up in every report
built on it.

### 1.1 Salary revisions (`EmployeeSalaryRevision` + `EmployeeSalaryComponent`)
**Written by:** one function, `applySalaryRevision` in
`src/lib/salaryRevisioning.ts`. It closes the current revision
(`effectiveTo` = the new start date, exclusive) and creates the new one with
its components in the same transaction.

**Called from two places:**
- **Employee → Salary tab** (`POST /api/employees/[id]/salary`). Gross and
  components are typed in by the user, there is no approval, and no arrear is
  created.
- **Salary revision request → final approval**
  (`/api/payroll/revisions/[id]/approve`). Gross comes from the request (a %, a
  fixed amount or a direct figure). Components come from the request, or from
  the split rules when the request has none. Arrears are worked out after
  approval.

**Database guard:** a trigger blocks overlapping ranges.

| # | Finding | Type | Seen in demo |
|---|---|---|---|
| S1 | A revision can be saved with **no components**: the Salary tab allows an empty list, and approval gives none when no split rule exists. Payroll then pays 0. | SRC | 0 now (DEMO010 was fixed 13 Nov) |
| S2 | **Gross is never checked against the sum of components**, on either path. | SRC | 0 mismatches now |
| S3 | On approval, components left out of the request **silently disappear**. Nothing carries them over from the previous revision. | SRC | needs live test |
| S4 | **Back-dating into a closed payroll month is allowed.** Nothing checks for a LOCKED or POSTED month. The Salary tab creates no arrear, so the difference is never paid. | SRC | 12 revisions changed after Aug/Sep were posted (by our 13 Nov seed script, which proves it is possible) |
| S5 | **Payroll uses the current revision (`effectiveTo = null`), not the one in force that month.** Re-running a past month after a raise pays the new salary. (Reports were moved to `revisionForMonth` on 13 Nov; the engine was not changed.) | SRC | known since 13 Nov |
| S6 | Trail: no `createdBy`; `lastUpdatedBy` comes from a header and may be empty; the activity log keeps only gross and date, not components; closing the old row is not attributed to anyone. | SRC | — |
| S7 | Dates are stored two ways: 31 at UTC midnight, 24 at Indian midnight (18:30Z the day before). | DATA | 31 / 24 |
| S8 | 3 active employees have **no salary revision** (DEMO037 joins 6 Nov, DEMO038/039 join 1 Dec). | DATA | 3 |

### 1.2 Monthly attendance summary (`MonthlyAttendanceSummary`)
**Written by:** `refreshMonthlySummary()` in `src/lib/biometricConversion.ts`,
the only place the counts are worked out. It is called by:
- daily attendance edits
- biometric sync, app sync and ESS punches
- leave approval, cancel and split-to-LOP
- OT, LOM, mispunch, on-duty and WFH approvals
- finalize and reopen

**Status flow:** OPEN → FINALIZED → FROZEN → READY_FOR_PAYROLL, set by the
finalize, freeze and ready-for-payroll routes. Payroll lock also freezes the
month. Payroll reads a summary only when it is not OPEN and has been verified.

**How the counts are worked out:**
- present = Present/OnDuty + ½ HalfDay
- leave = paid leave days
- **LOP** = LOP days + unpaid half-leaves + excess permission hours ÷ 8
- **payable = calendar days − absent − LOP**

| # | Finding | Type | Seen in demo |
|---|---|---|---|
| A1 | **Absent days are unpaid but are not counted as LOP.** Payable = days − absent − LOP, so "LOP days" in any report understates the unpaid days. Example: DEMO002, Sep: 4 absent, LOP 0, paid 26/30. | SRC (definition) | Aug 88.5 days on 23 lines; Sep 60 days on 22 lines |
| A2 | **No who/when trail.** This table is excluded from the automatic audit log. Freeze stores no user. Unverify erases the previous verifier. Each recompute overwrites the counts with no history. | SRC | — |
| A3 | **Unverify works even after payroll is posted** (no lock check). | SRC | needs live test |
| A4 | **FINALIZED is not locked.** Approvals after finalize change the counts silently. | SRC | needs live test |
| A5 | **Approvals after freeze are lost.** The summary skips the update with only a console warning, so DailyAttendance and the summary disagree. | SRC | needs live test |
| A6 | **Days with no attendance row count as payable**: before joining, after exit, or never processed. | SRC | to check with joiners and leavers |
| A7 | **Leave breakdown ≠ leave days** when old unlinked leaves exist. | SRC | 4 rows (DEMO003/004/008/027) |
| A8 | **Payroll lock turns READY_FOR_PAYROLL into FROZEN**, losing the hand-off record. It also freezes rows that were still OPEN. | SRC | Jun/Jul each have 2 OPEN rows |
| A9 | **Payroll stores LOP as a whole number**, while the summary keeps halves. | SRC | DEMO046 Nov: 1.5 → 2 |
| A10 | A summary exists **after the employee left**. | DATA | DEMO029 Nov (left 22 Oct) |

### 1.3 Payroll runs and lines (`PayrollRun` / `PayrollLine` / `PayrollLineComponent`)
**Written by:** the engine `calculatePayrollRun` in
`src/lib/payrollCalculation.ts` (calculate and recalculate), plus these writers:
- manual line edit (PATCH)
- hold/release
- zero-LOM
- ad-hoc components and benefit rates
- arrears and manual arrears
- bonus apply
- comp-off encashment
- auto-payroll

**Status flow:** DRAFT → CALCULATED → (VALIDATED → SUBMITTED) → APPROVED →
LOCKED → POSTED.
- Reopen goes only APPROVED → CALCULATED.
- There is no unpost and no delete.

**The line stores outputs only.** It does not record which salary revision,
PF/ESI/PT rates or TDS projection were used.

| # | Finding | Type | Seen in demo |
|---|---|---|---|
| P1 | **A POSTED run can be recalculated.** The edit guard blocks only APPROVED and LOCKED. Calculate on a POSTED run rewrites every line and sets the run back to CALCULATED. Ad-hoc, benefit-rate, arrear and bonus applies can also write into POSTED runs. **This is the biggest audit risk.** | SRC | none happened (0 lines edited after posting) |
| P2 | Line edit, delete, hold and zero-LOM **work on APPROVED runs**. | SRC | needs live test |
| P3 | Manual arrear apply has **no run-status check**. It replaces other earnings/deductions with ad-hoc totals only and does not update net. | SRC | needs live test |
| P4 | A manual line edit adds **OT twice** to net (the engine already counts OT inside other earnings). | SRC | needs live test |
| P5 | **No audit log** on any payroll write. A manual override leaves no trace, and the next recalc silently wipes it. | SRC | — |
| P6 | A loan EMI disappears from the line on recalc while the instalment stays marked as deducted. | SRC | known since 13 Nov |
| P7 | TDS year-to-date leaves out POSTED months. | SRC | known since 13 Nov |
| P8 | HOLD lines zero the pay but keep the employer PF/EPS/ESI, LWF, LOM, health and LIC values, so statutory reports that read them can overstate. | SRC | Nov run (13 HOLD lines) |
| P9 | **"Gross" on the line is only the main components** (Basic + HRA + Conveyance + Special). Canteen, petrol, heat, wash and education allowances sit in "other earnings", although they are marked as part of gross. Example: DEMO001, Sep: gross 27,450 vs all earnings 30,780. Every report labelled "Gross" shows the smaller figure. **Needs your decision on what "Gross" means.** | SRC (definition) | every line |
| P10 | **`fixedGross` = 0 on every September line.** The run was calculated before the field existed. The Salary Statement, Salary Register, Payroll Detail, payslip PDF and Employee Dossier read this field. | DATA/RPT | 29 lines |
| P11 | **A posted line disagrees with the attendance summary.** DEMO014, Sep: line 26 days / 23.5 paid; summary 30 / 28.5. Attendance changed after payroll was calculated, and approve/lock does not check. | SRC | 1 |
| P12 | **Leavers have no line for their last month.** DEMO014 left 31 Oct and has no Oct or Aug line. DEMO029 left 22 Oct and has no Oct line. | SRC? | 3 — check against F&F |
| P13 | **The October run has no lines for the 20 new joiners** (DEMO040–059, joined 1 Oct). Our 13 Nov re-run kept only the original employees. | DATA | 20 |
| P14 | PF, ESI and payable/LOP values match the attendance summary and revisions on every other line. Net = gross + other earnings − deductions on every line. ESI eligibility is correct on every line. | OK | — |

### 1.4 Employee job info and exits (`JobInfo`, `Employee`, `ExitInterview`)
**Written by:**
- Add-employee wizard, bulk upload, recruitment push and candidate → employee (first row)
- **Lifecycle job change** (transfer or promotion: closes the old row and opens a new one, with an audit entry)
- Re-hire (closes and opens)
- **Basic tab and Job Profile tab** (overwrite in place)
- Confirmation flow (in place)

Exits are written by the exit route (`ExitInterview` + status + isActive), the
lifecycle transition, reactivate, delete and confirmation reject.

| # | Finding | Type | Seen in demo |
|---|---|---|---|
| J1 | **The Basic tab and bulk re-upload overwrite department, designation and join date in place.** Only the lifecycle job-change keeps history. A report for a past month then shows **today's** department or designation, and nothing records the change. | SRC | no employee has history (all 54 have 1 row), so it can't be seen in data; needs live test |
| J2 | **Join date can be edited after payroll exists**, with no check. | SRC | needs live test |
| J3 | **Exit is held in three fields that are not kept in sync:** `status`, `isActive`, `lifecycleState`. The exit route doesn't set lifecycleState; the lifecycle transition never sets isActive; reactivate leaves status as resigned. | SRC | DEMO014: status "active", isActive false, has an exit record |
| J4 | **An exit date before the join date is accepted.** | SRC | DEMO030 (joined 1 Nov, exit 21 Oct) |
| J5 | Status can be set freely from the Basic tab. | SRC | — |
| J6 | Trail: the Basic tab logs only name and status, **not department, designation or join-date changes**. | SRC | — |
| J7 | Join dates are stored two ways: 30 at UTC midnight, 24 at Indian midnight. | DATA | 30 / 24 |

### 1.5 Live tests — 2026-11-14 (demo DB, restored afterwards)
**How the tests were run:**
- Logged in as `admin@demo.suki.hrms` and called the same API routes the screens use.
- Before testing, every row the tests could touch was backed up. Afterwards it
  was restored, and a row-by-row comparison showed **0 differences across all 16
  tables**.
- Payroll totals per run are back to their earlier values (Aug 9,60,221 / Sep
  10,63,285 / Oct 10,79,120).
- The tool is in the scratchpad (`snap.mjs snapshot|restore|diff`).

| Test | What we did | Result | Confirms |
|---|---|---|---|
| T1a | Salary revision with **no components** (DEMO037) | **Accepted** (201) | S1 |
| T1b | Gross 30,000 but components add up to 20,000 | **Accepted** (201) | S2 |
| T2 | Salary raise **back-dated to 1 Sep** (DEMO007, Sep already POSTED) | **Accepted**, no arrear created. The Sep Salary Register now mixes figures: fixed Basic 50,000 (new) but earned Basic 18,200 and gross 45,500 (as paid) | S4 |
| T3 | Basic tab: department HR → PRODUCTION, join date 05-06-2022 → 15-08-2026 | **Accepted** (200). The **Sep Salary Register and Sep salary-bands report now show DEMO007 in PRODUCTION**, with join date 15-08-2026, for a month already paid | J1, J2 |
| T4 | Leave keyed by HR for 15 Oct (Oct frozen, payroll posted) | **Blocked** (409 "Attendance for 2026-10 is frozen") | ✔ OK, A5 not reached through this path |
| T5 | **Unverify** October attendance after payroll was POSTED | **Accepted** (200). verifiedAt and verifiedBy were wiped | A3 |
| T6 | Edit a June line on an APPROVED run, sending the **same** OT amount (745) | **Accepted**. Net went from 24,904 to **25,649 (+745)**: OT counted twice | P2, P4 |
| T7 | Press **Calculate on the POSTED August run** | **Accepted.** See the details below | P1 |
| T8 | Record an exit on 1 Oct for an employee who **joins 6 Nov** | **Accepted** (201). status = resigned, isActive = false, but **lifecycleState stays CONFIRMED** | J3, J4 |

**T7 in detail:**
- The run went back to CALCULATED while still showing its posted date.
- **21 lines were added** for people who had not joined yet (e.g. DEMO037, joining 6 Nov), all on HOLD with zero pay. The August Salary Register grew from 27 to 48 rows.
- DEMO007's August pay changed to the back-dated new salary (gross 41,935).
- The run totals changed: gross 9,60,221 → 10,12,519.

**Audit log (`AuditLog`) — a correction to S6, A2, P5 and J6.** The automatic
audit log *does* record a row for each salary revision, JobInfo, Employee,
PayrollLine (single edit and bulk recalc), PayrollRun and ExitInterview change.
However:
- It stores **only the new values**: `beforeJson` was empty on every row checked, so the old department, salary or net pay is not kept.
- `changedFields` lists every field that was *sent*, not only the ones that changed.
- A bulk recalc is logged as one `UPDATE_MANY` row with line ids, but no amounts.
- `MonthlyAttendanceSummary` is not logged at all (A2 stands).
- The `EmployeeActivity` entry for the Basic-tab change recorded only name and
  status; the department and join-date change appears only in `AuditLog`.

**Updated findings:**
- P5 becomes "the log has no before values", not "no log".
- J6 becomes "only in AuditLog, without old values".

### What Part 1 means for the reports
- **Department/designation reports for past months** can't be trusted after a Basic-tab edit (J1). Affected: headcount, attrition, department salary, cost centre, budget and goal coverage.
- **LOP days** shown in any report understate the unpaid days (A1).
- **Gross** in every report is the smaller figure (P9). Needs your decision on what "Gross" means.
- **September's** "fixed gross" columns show 0 (P10).
- A closed month **can still change** (P1, S4, J2), so reports are not guaranteed to repeat.

---

## Part 3 — Payroll reports (checked 2026-11-14)

**How this was checked:**
- Logged in as `payroll@demo-hrms.test`.
- Called every Payroll report API for Jun (APPROVED), Aug/Sep/Oct (POSTED) and
  Nov (CALCULATED), plus the CSV exports.
- Compared each one field by field with the `PayrollLine` rows in the database.
- Traced each route's code: sources, filters and current-vs-month data.

**Mapping:** 16 menu entries map to 14 reports. Bank Statement redirects to Bank
Letters, and OT Comparison redirects to Attendance → OT Justification.

### 3.1 Numbers vs DB (Jun, Aug, Sep, Oct)
| Check | Result |
|---|---|
| Salary Statement: row count, net and PF/ESI/PT/TDS per row, totals = sum of rows, earnings − deductions = net on every row | ✔ all months |
| Payroll Detail and Payroll Summary: totals of 11 money fields vs DB | ✔ all months |
| Payroll Summary arithmetic: total earnings, employee deductions, employer contributions, net | ✔ (Oct: 11,81,863 − 1,83,919 = 9,97,944) |
| Bank Letters total = net of paid lines | ✔ |
| PT Slab total = sum of line PT | ✔ |
| OT amount (OT report and OT & Other Incentive) = sum of line OT | ✔ |
| CSV totals = screen totals (Salary Statement, Bank, Summary) | ✔ |
| **November** (CALCULATED, 16 HOLD lines): Detail and Summary leave HOLD lines out of the totals and show them separately; the Salary Statement shows HOLD rows as 0 | consistent with each other, by design |

**Summary:** for the paid months the money figures in these reports agree with
what payroll stored. The problems are in labels, in who is included, in
current-vs-month data and in a few broken screens.

### 3.2 Findings by report
| # | Report | Finding | Type | Proof |
|---|---|---|---|---|
| R1 | **Arrears** | **The screen totals join text instead of adding numbers.** The API sends amounts as text and the page adds them as strings. | RPT · HIGH | Page shows **Gross ₹80,00,08,000, Net ₹70,40,07,040**; the real totals are ₹16,000 and ₹14,080. Screenshot `audit-arrears-totals.png` |
| R2 | **Salary Revision** | **The export is missing the "Old Gross" value**: 10 headers but 9 values, so every column from Old Gross onwards is shifted by one. The same component serves the Increment and Revised Salary reports. | RPT · HIGH | `SalaryRevisionReportPage.tsx:112-113` |
| R3 | **Salary Revision** | Lists only revision **requests**. A raise made on the Employee → Salary tab **never appears** and gets no arrear. | SRC/RPT · HIGH | DB has 55 revisions; the report shows 3 |
| R4 | **Payslip** | The list is built from **currently active** employees, so leavers paid that month disappear. | RPT · HIGH | Sep: DEMO014 (₹27,812) and DEMO029 (₹36,265) were paid but are missing |
| R5 | **Payslip** | The PDF "Actual" column uses the **current** salary, not that month's. | RPT | code (`payslipReport.ts:131`) |
| R6 | **Payroll Detail** | **Payable and LOP days come from the live attendance summary**, not from what payroll paid. | RPT · HIGH | DEMO014 Sep shows 28.5 days / 0 LOP; payroll paid 23.5 days / 2 LOP |
| R7 | Payroll Detail | Totals count only lines with status `OK`, so lines marked PROCESSED or PAID would be left out. | RPT · latent | none in demo yet |
| R8 | **Reconciliation** | The **TOTAL row adds earnings and deductions together**, so it is neither gross nor net. | RPT | Sep "total" 12,17,087.5 = earnings 11,64,625 + deductions 52,462.5 |
| R9 | Reconciliation | It is built only from itemised components, so it **doesn't tie to gross or net**. PT, TDS and OT appear only if itemised. | RPT | Oct component earnings 11,76,537 vs total earnings 11,81,863 |
| R10 | Reconciliation | **HOLD lines are counted as leavers or joiners**, and there is no warning when the previous month has no run. | RPT | Nov shows "left 16" (these are HOLD lines, not leavers); Jun shows "joined 26" |
| R11 | **OT** | **Three different OT-hour figures for one month.** The amount is right but the hours are not. | RPT | Sep: 66.9 h (summary) / 45.2 h (daily rows) / 4 h (incentive register), all for ₹800 |
| R12 | OT | Lists current active employees, not the run's lines, so a leaver's OT is dropped. It shows today's OT plan and slabs. | RPT | code |
| R13 | **OT & Other Incentive** | OT is **recalculated live with today's settings**, not read from what was paid. Amounts from other modules that payroll never paid are added to the totals. If attendance is reopened, OT shows as 0. | RPT · HIGH | equal in demo today; code |
| R14 | **Performance Incentive** | The report uses its own formula (CTC ÷ days × present × %), while payroll pays `PERFORMANCE_INS` from the PMS amount, so they can differ. Draft or rejected PMS rows still get an amount and are totalled. Active employees only. | RPT · HIGH | 0 PI in demo; code. Ties to the on-hold present-vs-payable question |
| R15 | **Bank Letters** | Can be downloaded for a **CALCULATED** run with no warning; sending the bank mail needs APPROVED or later. | RPT · HIGH | dropdown lists CALCULATED runs |
| R16 | Bank Letters | **Payment mode (cash/cheque) is ignored.** Uses current bank details. The letter total can differ from the bank file when an account number is empty. The CSV holds only the summary. | RPT | code |
| R17 | Bank Letters | **8 employees have no bank details** (₹2,34,098 in Oct); 9 in Sep; 21 in Nov. | DATA | report rows |
| R18 | Bank Letters | Bank name doesn't match IFSC. | DATA | DEMO007: IFSC HDFC0001234, bank "ICICI Bank" |
| R19 | **Full & Final** | Totals include **all statuses** (pending, rejected, cancelled). The page misses the "reopened" filter. Notice pay is stored signed but listed under recoveries. | RPT | code; 2 settlements, totals 26,379.71 net |
| R20 | Double Machine | Ignores run status. Active employees only. If a line has two DM components, only the last one is kept. | RPT | code |
| R21 | PT Slab | Exempt and below-threshold employees are merged in the ₹0 group. No state column. HOLD lines are left out with no note. | RPT | code |
| R22 | **All reports** | **A non-final run (DRAFT/CALCULATED/APPROVED) shows exactly like a posted one.** Detail, Summary and Reconciliation don't show the status at all. | RPT · HIGH | Jun (APPROVED) and Nov (CALCULATED) return normal reports |
| R23 | All reports | **Department, designation, join date, category, bank and employee code are always today's**, so they change in past months' reports after a Basic-tab edit. | RPT (J1) | live test T3 |
| R24 | Salary Statement / Payslip | Join date is printed by cutting the UTC date, so dates stored at Indian midnight show **one day early**. | RPT | 24 of 54 join dates are stored at 18:30Z |
| R25 | Salary Statement | "Fixed Gross" is the **earned** gross (same as Actual Gross on every row); the fixed BASIC/HRA columns are the full-month figures. **Sep Fixed Gross = 0** (P10). | RPT | Oct: fixedGross total = actualGross = 10,79,120 |
| R26 | Payroll Summary | The CSV leaves out the department split, HOLD totals and hold reasons. | RPT | CSV |
| R27 | Payroll Detail / Double Machine | CSV doesn't escape quotes. Detail names drop the middle name. | RPT · low | code |

### 3.3 Status per report
| Report | Numbers vs DB | Result |
|---|---|---|
| Salary Statement | ✔ | RPT: R22–R25 |
| Payroll Detail | ✔ totals | **RPT: R6**, R7, R22, R27 |
| Payslip | ✔ amounts | **RPT: R4**, R5 |
| Bank Letters (+ Bank Statement) | ✔ | **RPT: R15**, R16 · DATA: R17, R18 |
| Reconciliation | arithmetic ✔ | **RPT: R8–R10** |
| OT (+ OT Comparison → Attendance) | ✔ amount | **RPT: R11**, R12 |
| OT & Other Incentive | ✔ today | **RPT: R13** |
| Arrears | — | **RPT: R1 (broken totals)** |
| Salary Revision | — | **RPT: R2, R3** |
| Performance Incentive | no PI in demo | **RPT: R14** (on hold) |
| PT Slab | ✔ | RPT: R21 |
| Full & Final | totals = rows | RPT: R19 · not hand-checked yet |
| Double Machine | not compared | RPT: R20 |
| Payroll Summary | ✔ | RPT: R22, R26 |

---

## Part 4 — Statutory reports (checked 2026-11-14)

**How this was checked:**
- Downloaded the PF, ESI and LWF registers for Jun, Aug, Sep, Oct and Nov: screen data, CSV, the **ECR file**, the **ESI monthly-contribution (MC) file** and the LWF file.
- Downloaded the full-year PF/ESI view and the PT half-year report (H1 and H2, active-only and all employees).
- Compared everything with the DB lines.
- Traced the report routes and the PF/ESI/PT/LWF engine rules against Indian law.

**Mapping:** ESI Return is the same screen as the ESI register; its e-return format is marked "pending". **Rate masters:** PF, ESI and LWF each have one version since 1 Apr 2026, so no rate change has happened yet.

### 4.1 Numbers vs DB
| Check | Result |
|---|---|
| PF register: employee share and employer share (EPF + EPS) = DB, every month | ✔ (Oct 42,427 / 42,427) |
| ESI register = DB | ✔ (Oct 494 / 2,143) |
| LWF register = DB | ✔ (Jun 312, others 0) |
| PT half-year report = DB | ✔ (H1 10,816; H2 4,784) |
| Full-year view counts APPROVED/LOCKED/POSTED runs (5 runs) | ✔ |
| CSV totals = screen | ✔ |

The registers show correctly what payroll deducted. The problems are in the **filing files** and in the **deduction rules** themselves.

### 4.2 Findings
| # | Area | Finding | Type | Proof |
|---|---|---|---|---|
| T1 | **ECR file** | **Not in ECR 2.0 layout.** It has an extra header line (`12#~##~#…EMPLOYER…`) and **25 fields per member line** instead of 11, so EPFO upload will reject it. | RPT · HIGH | `ECR_2026_10.txt` |
| T2 | **ECR file** | **Members with no UAN are dropped silently**, although PF was deducted from them. | RPT + DATA · HIGH | Oct: 8 employees (DEMO021–028), **₹10,001 PF deducted, not in the ECR** |
| T3 | **ECR file** | **NCP days are wrong.** They are the rounded LOP only; absent days are left out. | SRC/RPT · HIGH | Oct ECR NCP 21 vs unpaid days 37.5; Aug ECR 0 vs 88.5 unpaid days |
| T4 | ECR file | EPF wages are back-calculated from the PF amount (÷12%), not stored. Gross wages leave out OT and allowances. The ER difference assumes the employer rate equals the employee rate. Members with zero PF in the month are dropped. Refund is always 0. | RPT | code |
| T5 | **ESI MC file** | **Empty every month**, header only, although 4 employees had ESI deducted in Oct (and 3 in Nov). Nobody has an ESIC IP number, so every row is dropped silently. | RPT + DATA · HIGH | `ESI_MC_2026_10.csv` |
| T6 | ESI MC file | Includes anyone *flagged* ESI, not only those eligible that month. It never uses reason code 4 (out of coverage). Wages = gross, not the ESI wage base. | RPT | code |
| T7 | **ESI rule** | **ESI is calculated on Basic + HRA + Conveyance + Special only.** Allowances and OT are left out, but by law ESI wages include them. | SRC · HIGH (needs your OK on the rule) | DEMO024 Oct: ₹128 on 17,129; on all earnings (20,547) it would be ₹155 |
| T8 | ESI rule | Rounding is to the nearest rupee; **ESIC rounds up**. | SRC | DEMO024: 128.47 → 128 (ESIC: 129) |
| T9 | ESI rule | Eligibility: no contribution-period rule (Apr–Sep / Oct–Mar). A high-LOP month can create eligibility. No ₹25,000 ceiling for disabled employees. No ₹176/day exemption. | SRC | code |
| T10 | **PT** | **August and September were posted with PT = 0 for everyone.** PT was switched off on those runs, while June, July and October deducted ₹208. | SRC/DATA · HIGH | Aug/Sep: ptApplicable 0 on all 56 lines, roughly ₹10,000 PT not deducted |
| T11 | PT rule | The slab is chosen on **monthly** gross and a flat monthly amount is deducted. **Tamil Nadu PT is half-yearly** on half-year income, so the slab master (0–21,000 nil; above that ₹208/month, "half-yearly" = ×6) is not the TN table. If a unit has no state mapping, the slab is picked at random. | SRC · needs your rule confirmation | slab master |
| T12 | PT report | Default "active" view drops leavers (₹38,000 gross missing in H1). HOLD lines are counted. Print only. | RPT | H1 active 40,12,775 vs all 40,50,775 |
| T13 | **LWF** | Always uses the first LWF rate row, whatever the state. **The employer share is never calculated.** Half-yearly states get only one deduction a year. Deducted in June (₹12 × 26). | SRC · needs rule confirmation | Jun LWF 312, no employer share anywhere |
| T14 | **PF rule** | **EPS is not capped at ₹1,250** (it is only correct while the PF ceiling is 15,000). No EPS stop at age 58. EDLI (0.5%) and admin charges (0.5%) are not calculated anywhere. | SRC | demo is capped by the 15,000 ceiling today |
| T15 | PF/ESI rule | **Daily- and hourly-wage employees get a badly understated PF/ESI base**: the daily rate is used as if it were the monthly amount. | SRC · HIGH (if daily wagers exist) | code |
| T16 | Rates | PF, ESI, PT and LWF rates are always **today's**, not the month's. The PF, ESI and PT masters are not company-scoped. | SRC | one version so far |
| T17 | Registers | The API accepts a DRAFT or CALCULATED run directly. UAN, IP number, name, department and unit are today's values. The CSV count header includes HOLD rows. Department or unit names containing a comma break the CSV. | RPT | code |

### 4.3 Status per report
| Report | Numbers vs DB | Result |
|---|---|---|
| PF (+ ECR) | ✔ | **ECR not uploadable (T1–T4)** · SRC T14–T16 |
| ESI (+ MC file) | ✔ | **MC file empty (T5, T6)** · **SRC T7–T9** |
| ESI Return | same as ESI | e-return format not built |
| Professional Tax | ✔ | **SRC T10, T11** · RPT T12 |
| LWF | ✔ | SRC T13 |

---

## Part 5 — Finance reports (checked 2026-11-14)

**How this was checked:**
- Downloaded every Finance report for Sep and Oct (POSTED) and Nov (CALCULATED), plus the full-year reports for FY 2026-27, along with their CSVs.
- Compared them with the DB lines and with the Payroll reports.
- Traced the code (two agents).

**Mapping:** Finance → Headcount redirects to Employee → Headcount. Revised Salary uses the same screen as Payroll → Salary Revision (R2, R3). That leaves 15 distinct reports.

### 5.1 Numbers vs DB
| Check | Result |
|---|---|
| Salary JV balances (Dr = Cr) | ✔ Sep 12,22,821 · Oct 12,26,433 · Nov 8,98,265. No round-off plug was needed |
| JV Dr = total earnings + employer PF + employer ESI; Cr = PF (EE+ER) + ESI + PT + other deductions + net | ✔ Oct: 11,81,863 + 42,427 + 2,143 = 84,854 + 2,637 + 4,784 + 1,36,214 + 9,97,944 |
| General Ledger: earnings − deductions = net | ✔ Oct 11,81,863 − 1,83,919 = 9,97,944 |
| Salary Overhead total cost = JV Dr | ✔ every month |
| Salary to Bank = Bank Letters (count and net) | ✔ every month |
| Comparison Statement (FY) monthly gross and net = DB | ✔ Jun–Oct |
| TDS 24Q / Quarterly TDS = sum of line TDS | ✔ (all 0) |

**Note on TDS:** TDS is 0 for everyone, and that is **correct**. Under the new regime the highest projected income, about ₹8.4 L for DEMO001, is below the ₹12 L rebate limit. TDS deduction therefore cannot be tested on this data.

### 5.2 Findings
| # | Report | Finding | Type | Proof |
|---|---|---|---|---|
| F1 | **All payroll** | **₹3,150 is deducted from every employee every month with no breakdown stored.** It comes from flat company "deduction rates" (Uniform ₹150, **Salary Advance Recovery ₹2,000**, plus ~₹1,000 more). They are applied to *everyone*, whether or not the person took an advance, and are never itemised: the payslip shows "Other Auto Deductions" and the GL shows "not itemised". | **SRC · HIGH** | Oct: 27 × ₹3,150 = **₹85,050**, 62% of "other deductions" |
| F2 | All payroll | Two test deduction rates ("Food allowance" ₹500 and "gfd / canteen" ₹500, added 5 Nov) now apply to everyone from November. This is part of why three low-wage employees are held for "deductions > 60%". | DATA | DeductionRate rows 1003, 1004 |
| F3 | **Salary JV** | **Salary expense, other earnings and other deductions have no GL account** ("(unmapped)"), so the voucher can't be posted as is. LOM, LIC, health insurance, canteen, loans and flat rates are all credited to one "Other deductions payable". **LOM is not owed to anyone**; it should reduce expense, not create a payable. | RPT/config · HIGH | JV Sep/Oct/Nov |
| F4 | Salary JV | Any gap is put into an unlimited ROUND_OFF line, so a real error would look like rounding. Negative amounts are dropped silently. No employer LWF, EDLI or admin charges. HOLD lines book no expense or payable. | RPT | code (no round-off needed in demo) |
| F5 | **General Ledger** | **Includes HOLD lines**, so it no longer ties to the JV or bank file. Stale components of HOLD lines can show. It is not a Dr/Cr ledger (no employer PF/ESI, no net-payable row). | RPT · HIGH | Nov: GL net 6,81,357 vs JV net 6,71,263 (₹10,094 = HOLD lines) |
| F6 | **ATM List** | It is the **OT + incentive payout list**, not a cash or ATM list. Those amounts are **already inside net salary** paid through the bank file. If both files are used to pay people, the money goes out twice. Payment mode is ignored. | RPT · HIGH · **confirm practice** | Oct: ₹525 OT is on the ATM list and also in net pay |
| F7 | **Budget Comparison** | Actual = gross + EPF employer + ESI employer + employee LWF. It **leaves out EPS (₹29,458) and other earnings (₹1,02,743)** and wrongly adds employee LWF. It also differs from Business → Budget (fixed 13 Nov). | RPT · HIGH | Oct actual 10,94,232; the full cost is 12,26,433 |
| F8 | Cost Centre | **Everyone is "Unassigned"**: no cost centres are set on anyone's job. It also uses the current assignment. | DATA + RPT | Oct: 27 unassigned |
| F9 | Project Cost | **Everyone is "Unallocated"**: no project allocations exist. Cost = gross only (no OT, other earnings or employer cost). | DATA + RPT | Oct |
| F10 | **TDS 24Q** | **Not a fileable return**: no challan/BSR, no payment or deduction dates, no section 192, no TAN, not the FVU format. **PAN prints as "XXXXXXXXXX (reveal permission required)"** for a payroll user, and that text goes into the CSV. "Gross" leaves out OT, other earnings and arrears. **F&F salary and F&F TDS are never included.** | RPT · HIGH | 24Q CSV row 1 |
| F11 | Quarterly TDS / ESI-PF Comparison | ESI-PF "Comparison" compares nothing; it is only a full-year total per employee. No totals row. Screen filters are not applied to the CSV. Both leave out F&F TDS. | RPT | FY output |
| F12 | **Salary Comparison** | **No run-status filter**: a DRAFT or CALCULATED month is compared as final. HOLD employees appear as Joined/Left. "Revised %" mixes LOP with real raises. | RPT · HIGH | code |
| F13 | Comparison Statement | "Gross" leaves out other earnings (arrears, bonus, allowances). A month with no run is skipped silently. FY picker offers only the current and previous year. | RPT | Jun–Oct gross = grossEarnings |
| F14 | Department Salary (bands) | Bands are on LOP-reduced gross (not fixed salary, no other earnings). Department is the current one. CALCULATED runs can be picked. ₹20,000 exactly goes into "20–40". | RPT | Oct bands |
| F15 | Unpaid Salary/OT | Attendance-held lines show **₹0** (the engine zeroes them); validation-held ones show real amounts, so "unpaid" is understated. | RPT | Nov: 13 rows of ₹0 and 3 with amounts |
| F16 | All Finance | Any run status is accepted by the API; pickers offer CALCULATED with no warning. Department, bank and GL mapping are today's. CSVs quote only values containing commas (no formula-injection guard). Several CSVs have no TOTAL row. | RPT | code |

### 5.3 Status per report
| Report | Numbers vs DB | Result |
|---|---|---|
| Salary JV | ✔ balances | **RPT/config F3**, F4 |
| General Ledger | ✔ (OK months) | **RPT F5** |
| Salary Overhead | ✔ | RPT F16 |
| Cost Centre | ✔ total | DATA F8 |
| Department Salary | ✔ | RPT F14 |
| Project Cost | ✔ total | DATA F9 |
| ATM List | ✔ = OT | **F6 — confirm practice** |
| Salary to Bank | ✔ = Bank Letters | RPT F16 (+ R16) |
| Budget Comparison | — | **RPT F7** |
| Comparison Statement | ✔ | RPT F13 |
| Salary Comparison | — | **RPT F12** |
| ESI-PF Comparison | ✔ | RPT F11 |
| Revised Salary | same as Salary Revision | **R2, R3** |
| Quarterly TDS | ✔ | RPT F11 |
| TDS 24Q | ✔ | **RPT F10** |
| Unpaid Salary/OT | — | RPT F15 |
| Finance Headcount | → Employee Headcount | checked there |

---

## Part 6 — Attendance reports (checked 2026-11-14)

**How this was checked:**
- Logged in as admin and downloaded all 7 Attendance reports (plus the OT Comparison tab) for Aug, Sep and Oct.
- Compared each employee with the attendance summary, the daily rows and the payroll lines.
- Checked the leave-balance arithmetic on all 293 balance rows.
- Traced the code (one agent).

**Dates are safe:** `DailyAttendance.date` is a pure date, and every report uses calendar-month bounds, so no day is lost at a month edge.

### 6.1 Numbers vs DB
| Check | Result |
|---|---|
| Summary payable days = payroll payable days, per employee, for people in both | ✔ except DEMO014 Sep (30/28.5 shown vs 26/23.5 paid; P11) |
| Leave balance: opening + accrued − availed ± adjusted − encashed − lapsed − expired = closing | ✔ 0 mismatches in 293 rows |
| Comp-off: earned 42 − used 15 − expired 4 = balance 23 | ✔ |
| Exceptions deductions (fixed 13 Nov) | ✔ |

### 6.2 Findings
| # | Report | Finding | Type | Proof |
|---|---|---|---|---|
| AT1 | **Leave + freeze** | **Employees lost pay while their leave request was still pending.** The month was frozen and paid with leave applications still waiting for the manager or HR, so the days went to LOP. | **SRC · HIGH** | Oct: DEMO002 CL 30 Sep (pending manager), DEMO025 SL 10 Oct ×2 (pending manager), DEMO026 CL 8 Oct (pending HR), each charged LOP. Sep: 6 applications still pending |
| AT2 | **Leavers** | **An employee who left mid-month has no attendance summary and no salary for the last month**, even with approved leave. | **SRC · HIGH** | DEMO029 (left 22 Oct): EL 15–17 Oct approved, no Oct summary, no Oct payroll |
| AT3 | Attendance Summary | **Includes people who were not paid**, so its totals don't tie to payroll. | SRC/RPT | Oct: DEMO030 (joins 1 Nov but has Oct attendance and an approved Oct LOP) and DEMO036 (inactive). Payable 835.5 shown vs 799.5 paid |
| AT4 | **Attendance Summary** | **"LOP" hides unpaid absent days.** The screen has an Absent column but the **CSV does not**, so an exported file understates unpaid days. | RPT · HIGH (A1) | Aug: LOP 1 vs absent 89.5 days |
| AT5 | Attendance Summary | Shows OPEN/FINALIZED summaries next to FROZEN ones with the same "payable days", although payroll pays 0 for unfrozen or unverified months. The org filter is ignored in monthly mode. | RPT | code |
| AT6 | **All OT reports** | **Four different OT-hour figures for the same month.** The OT Justification and OT Comparison grids count pending, comp-off-settled and OT-ineligible days that payroll never pays. | **RPT · HIGH** | Sep: summary 70.6 h / Overtime report 66.9 h / payable 4 h / OT Justification 18.6 h; paid ₹800. Oct: 5.5 / 3.5 / 17.5 h; paid ₹525 |
| AT7 | Attendance Summary (range) / Statement | Their counting differs from payroll's: missing-punch days are not counted as absent (payroll counts them unpaid), every half-day adds 0.5 absent (even half-day leave), excess permission is left out, and days with no row count as payable. | RPT | code; DEMO002 Aug: 3 missing-punch days unpaid in payroll |
| AT8 | **Leave Summary** | A leave that crosses two months is counted **in full in both months**. The PDF "Total Days" adds rejected and cancelled leave. **Export covers only the first month** of the selected range. Balance year uses a number, so the Jan–Mar FY balance can be wrong. | RPT · HIGH | code |
| AT9 | Comp-off | The balance shown is **today's**, not the balance at that month's end. Comp-off OT minutes use calculated, not approved, minutes. Expiry depends on a job having run. | RPT | code |
| AT10 | **Exceptions** | Only payroll exceptions (hold, negative net, zero gross, high deductions); **no attendance exceptions** (missing punch, pending leave, absent). It showed **0 exceptions in every month**, despite AT1/AT2. A HOLD line is counted twice. | RPT · HIGH | Aug/Sep/Oct: 0 |
| AT11 | Late minutes | **Two different late figures**: the report shows minutes after grace, the dashboard shows raw minutes. | RPT (by design, 13 Nov) | Oct: report 1,392 vs dashboard 2,012 |
| AT12 | Statement / OT / OT Justification / Comp-off | **Leavers vanish** from past months (active-only filters). Department is today's. | RPT | code |
| AT13 | OT Comparison | Lists every department in the global master, including other companies' (as zero rows). Its "LOP" merges LOP and absent. | RPT | code |
| AT14 | Statement / OT | In/out times are cut from UTC, so app punches saved before the time fix show 5½ hours early. "Today" uses UTC, so before 05:30 IST the elapsed days are one short. | RPT · low | code |
| AT15 | CSVs | OT Justification and Statement CSVs don't escape commas or quotes; names can print "null". | RPT · low | code |

### 6.3 Status per report
| Report | Numbers vs DB | Result |
|---|---|---|
| Attendance Summary | ✔ per employee | **AT3, AT4**, AT5, AT11 |
| Attendance Statement | ✔ header | AT7, AT12, AT14 |
| Leave Summary | ✔ balances | **AT1 (source)**, **AT8** |
| Comp-off | ✔ | AT9 |
| Overtime | ✔ amount | **AT6** |
| OT Justification (+ OT Comparison) | — | **AT6**, AT13 |
| Exceptions | ✔ deductions | **AT10** |

---

## Part 7 — High-priority report fixes (2026-11-14, not committed)

Report-side fixes only. Payroll engine, attendance workflow and statutory
**rules** are unchanged; those need decisions (see the list below). Every fix
was checked through the running app against the DB. `tsc` is clean apart from
the 2 known `StageGuide.tsx` errors.

| # | Fix | Files | Verified |
|---|---|---|---|
| R1 | Arrears footer adds numbers (no text joining) | `reports/payroll/arrears/page.tsx` | page shows Gross ₹16,000 / PF ₹1,920 / Net ₹14,080 (was ₹80,00,08,000). Screenshot `fix-arrears-totals.png` |
| R2 | Salary Revision export carries Old Gross; columns line up | `components/reports/SalaryRevisionReportPage.tsx` | code |
| R3 | Salary Revision / Increment / Revised Salary also list raises saved on the Salary tab ("Direct (Salary tab)" rows, old gross = previous revision). Opt-in `?includeDirect=1`; the workflow screen is unchanged | `api/payroll/revisions/route.ts`, same component | 3 → 8 rows |
| R4 | Payslip list = active employees **plus** anyone paid that month | `lib/payslipReport.ts` | Sep: DEMO014 ₹27,812 and DEMO029 ₹36,265 now listed |
| R5 | Payslip "Actual" column uses the salary in force that month | `lib/payslipReport.ts` | code |
| R6 | Payroll Detail shows days **paid**, with ⚠ when attendance now differs. CSV has both. CSV quotes escaped | `reports/payroll/detail/page.tsx`, `api/.../detail/route.ts` | DEMO014 Sep: paid 23.5 / 2, attendance now 28.5 / 0 |
| R7 | Payroll Detail totals count PROCESSED/PAID lines too | `api/.../detail/route.ts` | code |
| R13 | OT & Other Incentive shows the OT **paid** (line) and recomputes only when there's no line; rows with no payroll line stay out of totals and the department summary | `lib/payroll/otIncentiveRegister.ts` | Sep 800 / Oct 525 / Nov 3,225 = DB |
| T1 | **ECR is now ECR 2.0**: no header, 11 fields. ER difference = stored employer EPF. Gross wages include other earnings. Includes PF members with 0 PF (full-NCP month) | `api/reports/statutory/[type]/route.ts` | Oct: 19 lines, all 11 fields |
| T3 | **NCP days = all unpaid days** (working − payable), not LOP only | same | Oct NCP 31 (was 21) |
| T2/T5 | PF and ESI registers **list who is left out of the ECR / MC file** (no UAN / no IP number) | same + `components/payroll/StatutoryRegisterPage.tsx` | Oct: 8 PF (DEMO021–028), 4 ESI (DEMO024–026, 028). Screenshot `fix-pf-notice-and-uan.png` |
| F5 | General Ledger = payable lines only (same as JV / bank) | `api/reports/finance/[type]/route.ts` | Nov GL net 6,71,263 = JV |
| F7 | Budget Comparison actual = gross + other earnings + EPF + EPS + ESI employer (no employee LWF) | `api/reports/finance/budget-comparison/route.ts` | Oct 12,26,433 = full cost |
| F12 | Salary Comparison: finalised months only (409 with a clear message otherwise); CSV fully quoted | `api/reports/payroll/salary-comparison/route.ts` | Nov → 409; Sep/Oct OK |
| F10 | TDS 24Q CSV never carries the "reveal permission" text; blank cell plus explanatory header without permission; `PANNOTAVBL` when there is no PAN | `api/reports/payroll/tds-24q/route.ts` | admin export shows real PAN |
| AT4 | Attendance Summary CSV has **Absent** and **Unpaid** columns | `api/reports/attendance-summary/route.ts` (CRLF kept) | Aug DEMO001: absent 4, LOP 0, unpaid 4 |
| AT6 | OT Justification and OT Comparison count **paid OT only** (shared rule in new `lib/payroll/paidOtDays.ts`, same as payroll) | the two routes + new lib | Sep 4 h, Oct 3.52 h on all three reports (was 18.6 h / 17.5 h) |
| AT8 | Leave Summary: a leave crossing a month edge is pro-rated per month (`daysInMonth`). PDF total = approved + pending in the month. **CSV = rows on screen for the whole range** | `api/.../leave-summary/route.ts`, `reports/attendance/leave-summary/page.tsx` | no cross-month leave in demo; logic only |
| AT10 | Exceptions also reports PENDING_LEAVE (error once payroll is final), MISSING_PUNCH, PAID_DAYS_MISMATCH, NO_PAYROLL_LINE and LEAVER_NOT_PAID. A HOLD line is no longer counted twice | `api/reports/exceptions/route.ts`, page text | Sep: 20 (was 0), incl. 6 pending leaves and DEMO014 mismatch. Oct: 7, incl. DEMO025/026 pending leave and both leavers |
| R22 | **"Not approved yet" warning** when the selected run isn't APPROVED/LOCKED/POSTED: Salary Statement, Payroll Detail, Payroll Summary, Bank Letters, PT Slab, PF/ESI/LWF registers, Salary JV, GL, Overhead, Cost Centre, Salary to Bank, Unpaid | new `components/payroll/RunStatusNotice.tsx` + 8 pages/components | Nov PF register shows it |

### Engine fix — deduction-rate start date (2026-11-14, user-approved)
| Fix | Files | Verified |
|---|---|---|
| Payroll applies a DeductionRate only when it is in force during the payroll month (start ≤ month end, and no end or end ≥ month start). Before, every open rate applied, so the rates starting 6 Nov (Food ₹500, "gfd" ₹500) were deducted from October when it was recalculated on 13 Nov. The Salary tab preview now also uses only rates in force today. | `src/lib/payrollCalculation.ts`, `src/app/api/employees/[id]/salary/route.ts` | Recalculated October on a backup: 27 of 27 lines flat ₹3,150 → ₹2,150, net +₹1,000 each (₹27,000). October was then restored to its posted state (0 differences). tsc clean; payroll tests pass. **The posted October data still holds the old figures.** |

### Engine fix — per-employee deduction exclusions (2026-11-14, user-approved)
| Fix | Files | Verified |
|---|---|---|
| Payroll now honours Employee → Salary deduction **exclusions and overrides**: an excluded code deducts 0, and an override deducts the fixed amount. It applies to every DeductionRate code, plus LIC and LWF. Exclusions are loaded once per run. | `src/lib/payrollCalculation.ts` | Recalculated October on a backup: DEMO028 (Advance Recovery excluded) flat ₹3,150 → ₹150; DEMO013 (LIC excluded) LIC ₹1,500 → ₹0. Everyone else changed only by the start-date fix. October restored (0 differences). tsc clean; payroll tests pass. |

### October re-run with both fixes (2026-11-14, user-approved)
- Re-run with `scripts/seed-demo-statutory-eligible.mjs --apply`. It recalculates with the salary in force in October (DEMO010's November revision parked for the recalc), keeps only the original 27 employees, and re-posts.
- **Result:** net **₹9,97,944 → ₹10,28,444 (+₹30,500)** = 27 × ₹1,000 (November rates removed) + DEMO028 ₹2,000 (Advance Recovery excluded) + DEMO013 ₹1,500 (LIC excluded). Gross, PF, ESI and PT are unchanged.
- **Checks:**
  - Every one of the 27 lines changed only in other deductions / LIC / net, by exactly the expected amount.
  - All 55 salary revisions are back as before.
  - October attendance is still FROZEN.
  - Run 2 is POSTED (approval and lock dates kept; posted date now 14 Nov).
  - `check-demo-payroll` maths passes; its 23 flags are the pre-existing "no payroll line" (20 October joiners plus the leavers).
- **Backup of October before the re-run:** `backups/oct-snapshot-before-rerun-2026-11-14.json` (git-ignored).

**Found while fixing (before the exclusions fix):**
- Per-employee deduction **exclusions and overrides** (Employee → Salary, table `EmployeeDeductionExclusion`) are shown on the Salary tab, but **payroll never reads them**: every flat rate is still deducted from everyone. The demo proves it: DEMO028 has Advance Recovery excluded but ₹2,000 was deducted in October, and DEMO013 has LIC excluded but ₹1,500 was deducted.
- Recalculating October also changes DEMO010's gross (₹51,290 → ₹58,984), because the engine uses the current salary revision, not October's (S5).

### Still open — needs a decision or a workflow/engine change
| Item | Why it waits |
|---|---|
| AT1 Block freeze/payroll while leave is pending | changes the attendance workflow (freeze route) |
| AT2 / P12 Leaver's last month (no summary, no line) | changes payroll population / F&F flow |
| P1 Recalculate on POSTED run; S4 back-dating; J1 Basic-tab overwrite | engine/write guards |
| P9 / T7 What "Gross" and ESI wages include | your rule decision |
| T11 PT Tamil Nadu half-yearly; T13 LWF state/month/employer share | your rule decision |
| F1 ₹3,150 flat deductions to everyone (₹2,000 "Advance Recovery") | confirm real rule vs demo config |
| F3 JV GL mapping and LOM as payable | accounting decision + GL master setup |
| F6 ATM List vs net salary | confirm how the list is used |
| F10 Full 24Q return (challan/BSR, FVU format, F&F TDS) | new build |
| R14 Performance Incentive formula | on hold (present vs payable) |
| Leave Summary PDF | still covers the From month only (CSV fixed) |

---

## Part 8 — Employee reports (checked 2026-11-14)

**How this was checked:**
- Downloaded Employee Summary, Birthday, KYC (as admin and as payroll user), the Dossier for DEMO007, and Headcount for today, as of 30 Sep and as of 31 Oct, plus the FY MIS and CSVs.
- Compared them with the DB join and exit dates.
- Traced the code with one agent.

**Mapping:**
- The **Dossier** is a 5th report: it appears at the bottom of Employee Summary and has its own API.
- Finance → Headcount redirects here.
- **The Headcount API is shared with the HR dashboards** (the `asOfDate` path). Per the dashboard rule, that path was not changed. The FY MIS path is report-only.

### 8.1 Numbers vs DB
| Check | Result |
|---|---|
| MIS: opening + joined − left = closing, and the next month's opening = closing | ✔ every month (Oct 30 + 20 − 2 = 48) |
| KYC: masked PAN/Aadhaar can't leak (never decrypted; flags only) | ✔ |
| Dossier PII: PAN shown as "On file", bank account never output, company scope enforced | ✔ |
| **Headcount as of a date** vs employed by join/exit date | ✘ 30 Sep: **27 shown vs 30 employed**; 31 Oct: 47 vs 49; today: 50 vs 49 |

### 8.2 Findings
| # | Report | Finding | Type | Proof |
|---|---|---|---|---|
| E1 | **Headcount (as of a date)** | Not a real point-in-time count. It filters on **today's** active flag, so people who left *after* the date drop out, and department, designation and gender are today's. The report page doesn't even send a date (it always shows "today"). **Shared with the dashboards, so not changed.** | RPT · HIGH · dashboard-shared | 30 Sep: 27 vs 30 (DEMO014, DEMO029 and DEMO036 missing) |
| E2 | **Headcount today** | Counts people who **haven't joined yet**, while leaving out an exited person whose flags weren't updated. | RPT/SRC (J3) | 50 shown: includes DEMO038/039 (join 1 Dec) |
| E3 | Headcount MIS | Someone only "leaves" when an exit interview exists. A person deactivated without one (DEMO036) stays in every closing balance. Rehires can't show twice. Department is today's for the whole year. CSV leaves out the By Designation section. | RPT/SRC | DEMO036 counted Apr–Mar |
| E4 | **Dossier** | Payroll lines are sorted by **year only**, so "Salary Calc From" picks a random month. All run and line statuses count, so a draft or hold month would be included. Salary data is shown under `employee.view` with no payroll permission. | RPT · HIGH | DEMO007: "Salary Calc From 2026-09-01", although paid since Jun |
| E5 | **Summary / KYC / Dossier dates** | Join date, verified date, DOB and joining date are cut from the UTC date, so **dates stored at Indian midnight show one day early**. The "New joins this month" count misses a join on the 1st. | RPT · HIGH | DEMO001 join stored 2021-12-31T18:30Z, shown **31-12-2021** (real 01-01-2022); 24 of 54 join dates affected |
| E6 | Summary / Birthday / KYC export | **CSV is not what's on screen**: true/false instead of ✓/—, raw ISO timestamps, a day count instead of "Today / N days". | RPT | code |
| E7 | Summary | Includes exited employees with no filter. "Active" KPI uses status only (ignores the active flag and lifecycle). | RPT | 54 rows |
| E8 | KYC | No completeness rule or PAN/Aadhaar format check. "Verified" with no verified date. | RPT/DATA | KYC rows: verified with no date |
| E9 | Birthday | A 29 Feb birthday shows as 1 Mar, even in leap years. | RPT · low | code |

### 8.3 Status per report
| Report | Result |
|---|---|
| Employee Summary | **E5**, E6, E7 |
| Birthday | E6, E9 (IST fix from 13 Nov ✔) |
| KYC | E5, E6, E8 |
| Employee Dossier | **E4, E5** |
| Headcount (+ Finance Headcount) | **E1, E2 (dashboard-shared)**, E3 |

---

## Part 9 — Business reports (checked 2026-11-16, code trace only — no live DB run)

**How this was checked:** read the 4 report routes (`attrition`, `bonus`
records + `bonusCalculation.ts`, `budget`, `increment`) and their pages;
compared the logic against the checklist and against the date/scope bugs
already found in Parts 1–8. No snapshot/restore this round — numbers were
not hand-verified against `hrmsdemo`.

### 9.1 Findings
| # | Report | Finding | Type | Proof |
|---|---|---|---|---|
| BU1 | **Attrition** | Same gap as Headcount (E3): exits only count through `ExitInterview`. Someone deactivated without one never shows as exited, so they stay in every month's headcount forever and attrition is understated. | RPT/SRC | `route.ts` reads only `exitInterview.exitDate` |
| BU2 | Attrition | One row per employee — a rehire's second join/exit can't show. Same limitation as Headcount MIS (E3). | RPT | code |
| BU3 | **Bonus calculate** | `calculateBonusRecords` only looks at `isActive: true` employees. Anyone who exited during the accounting year gets **no bonus record at all**, even for months they worked and were otherwise eligible. | RPT/SRC · HIGH | `bonusCalculation.ts` employee `where` has `isActive: true` |
| BU4 | Bonus CSV export | DOJ and D.O.L (exit date) are sliced from the raw UTC ISO string with no IST adjustment — same class as E5: a date stored at Indian midnight shows one day early. | RPT | `route.ts`: `r.doj.toISOString().slice(0,10)...` |
| BU5 | **Increment report** | `effectiveMonth`, `effectiveFrom` and `doj` use `getUTCMonth()`/`toISOString()` with no IST adjustment. A revision effective 1 Apr (stored ~18:30 UTC on 31 Mar) shows as "Mar/&lt;year&gt;" and can land in the wrong period/FY bucket. | RPT · HIGH | same E5 class; `route.ts` lines 113-117 |
| BU6 | Increment report | `fromMonth`/`toMonth` period boundaries are built with `new Date(year, month-1, 1)` (server-local time), unlike every other report here which uses `Date.UTC(...)`. On a server not running in IST this shifts the window and can drop or add the first/last day's revisions. | RPT | `route.ts` lines 41-42 |
| BU7 | Increment report | Department/designation shown is the employee's **current** job info, not their job at the time of the increment — same "today's data for a historical row" issue as Headcount MIS (E3) and Cost Centre (F8/DATA). | RPT | `route.ts` line 108 |
| — | **Budget report** | No findings — like-for-like variance (budget vs "budgeted months" actual) is handled carefully, with the mismatched-months problem already called out in its own comments. | OK | code |

### 9.2 Status per report
| Report | Result |
|---|---|
| Attrition | BU1, BU2 |
| Bonus | **BU3**, BU4 |
| Budget | OK |
| Increment | **BU5**, BU6, BU7 |

---

## Part 10 — Performance + Visitor reports (checked 2026-11-16, code trace only)

**How this was checked:** read Goal Coverage's route, and the 4 files behind
the 8 Visitor reports (`gate-passes`, `audit`, `gnr`, and the shared
`visitor/reports?type=` route for gate-register/duplicate-dc/user-activity/
lifecycle). No snapshot/restore — not hand-verified against `hrmsdemo`.

**Mapping:** 4 of the 8 Visitor reports (Gate register, Duplicate DC, User
activity, Lifecycle) are tabs on one page (`gate-audit/page.tsx`) sharing one
API file; they're listed separately below to match the original coverage
sheet.

### 10.1 Findings
| # | Report | Finding | Type | Proof |
|---|---|---|---|---|
| — | **Goal Coverage** | No findings. Deliberately excludes employees who joined after the cycle ended (reported separately, not dropped), and the summary denominator doesn't shift when the table is filtered. Best-documented route of the audit so far. | OK | code |
| — | Visitor Register / Current Inside | No findings. `visitDate` is a true `@db.Date` column (no IST/UTC shift risk), "Current Inside" is the same `CHECKED_IN` status the check-out flow clears — consistent with itself. | OK | code |
| — | Gate Audit / GNR Register / Gate register / Duplicate DC / User activity | No findings. Duplicate-DC already filters out NULL `dcNo` before flagging duplicates (a SQL `GROUP BY` would otherwise treat every NULL as one group); User-activity excludes its own `EXPORT_VIEWED` audit event so opening the report doesn't inflate the viewer's own count. | OK | code |
| VR1 | **Lifecycle (API)** | Hard `take: 500` with no total count returned and no truncation notice. A date range with more than 500 gate passes silently drops the oldest ones in that range from the report — the user has no way to tell. | RPT | `src/app/api/visitor/reports/route.ts` line 106 |

### 10.2 Status per report
| Report | Result |
|---|---|
| Goal Coverage | OK |
| Visitor Register | OK |
| Current Inside | OK |
| Gate Audit | OK |
| GNR Register | OK |
| Gate register (API) | OK |
| Duplicate DC (API) | OK |
| User activity (API) | OK |
| Lifecycle (API) | **VR1** |

---

## Part 11 — Learning reports (checked 2026-11-16, code trace only)

**How this was checked:** all 20 Learning reports share one page
(`src/app/learning/reports/page.tsx`) and one API route
(`src/app/api/training-reports/route.ts`, a `switch (type)` block), plus
`src/lib/learning/shared.ts`. Read the whole route end to end and the page's
filter UI. No snapshot/restore — not hand-verified against `hrmsdemo`.

### 11.1 Findings
| # | Report(s) | Finding | Type | Proof |
|---|---|---|---|---|
| L1 | **Assessment Results** | "Submitted" is sliced from the raw UTC `submittedAt` timestamp (a real DateTime, not `@db.Date` like the other date fields here) with no IST adjustment — the same class as E5. An attempt submitted before 5:30am IST shows as the previous day. | RPT | `route.ts` line 195 |
| L2 | **TNA** | Same bug on `createdAt` ("Created" column) — also a real timestamp sliced raw. | RPT | `route.ts` line 299 |
| L3 | **Pending / Overdue / Upcoming** | Only a `REJECTED`/`CANCELLED` **nomination** is excluded. A **schedule** that gets cancelled doesn't clear its nominees' status, so a cancelled session's nominees keep showing as pending/overdue forever — they never flip to "done" because `done` only checks for `COMPLETED`. | RPT/SRC | `route.ts` lines 318-323: `done = status === 'COMPLETED'` |
| L4 | **Most of the 20** — Budget, Effectiveness, Certification, Assessment Results, Attendance, Planned vs Actual, TNA, Pending, Overdue, Upcoming, Annual, Monthly, Feedback, Department-wise | The page always shows a From/To date picker and always sends `from`/`to`, for every report type. The API only honors them for Schedule List, Employee History, Hours, Cost, Trainer Performance and ROI — the other 14 types silently ignore the range and return all-time data, with nothing telling the user the filter did nothing. | RPT · HIGH | `page.tsx` lines 157-161 (unconditional); `route.ts` — only 6 of 20 `case`s call `dateRange()` or filter `scheduledDate` |
| L5 | **Budget, Planned vs Actual, Annual, Monthly** | These 4 are scoped by a `year` (and `month` for Monthly) query param with **no control for it anywhere on the page** — `financialYear()` always defaults to the current FY (current month for Monthly) when `year`/`month` is absent. A user can only ever see this year's budget/plan from the UI; last year's isn't reachable without hand-editing the URL. | RPT · HIGH | `page.tsx` has no `year`/`month` input; `route.ts` `financialYear()` |
| L6 | Department-wise | `where: { ...(departmentId ? {} : {}) }` — both branches are `{}`; the department filter is dead code at the query level. The filter still works correctly (it's re-applied in the JS loop below), so this is inefficiency only — fetches every department's nominations even when one department was asked for. | low | `route.ts` line 94 |

### 11.2 Status per report
| Report | Result |
|---|---|
| Schedule List | OK |
| Employee History | OK |
| Department-wise | L4, L6 |
| Hours | OK |
| Cost | OK |
| Budget | **L4, L5** |
| Effectiveness | L4 |
| Certification | L4 |
| Assessment Results | **L1**, L4 |
| Attendance | L4 |
| Planned vs Actual | **L4, L5** |
| Trainer Performance | OK |
| ROI | OK |
| TNA | **L2**, L4 |
| Pending | **L3**, L4 |
| Overdue | **L3**, L4 |
| Upcoming | **L3**, L4 |
| Annual | **L4, L5** |
| Monthly | **L4, L5** |
| Feedback | L4 |

---

## Part 12 — Recruitment reports (checked 2026-11-16, code trace only)

**How this was checked:** all 9 Recruitment reports share one page
(`src/app/recruitment/reports/page.tsx`) and one API route
(`src/app/api/recruitment/reports/route.ts`, a `switch (type)` of 9
functions). Read the whole route end to end and the page's tabs. No
snapshot/restore — not hand-verified against `hrmsdemo`. No `from`/`to`
filter exists on any of these 9 (unlike Learning/Visitor) — every report
always returns its full history, so Part 11's date-filter findings don't
apply here.

### 12.1 Findings
| # | Report | Finding | Type | Proof |
|---|---|---|---|---|
| # | Report | Finding | Type | Proof |
|---|---|---|---|---|
| RC1 | **SLA Breach** | "Days in stage" is read from the candidate's single most-recent activity-log entry, whatever it recorded — not filtered to the log that actually moved them into their *current* stage — and falls back to the candidate's own `createdAt` when there's no log at all. A note logged for an unrelated reason, or simply no log, can silently over- or understate whether someone has breached SLA. | RPT/SRC | `route.ts` line 109: `c.activityLogs[0]?.createdAt ?? c.createdAt` |
| ~~RC2~~ | ~~Time to Hire~~ | **Retracted by Part 13's live check** — `Candidate.applicantDate` is non-nullable (`DateTime @default(now())`), so it can never actually be missing; the `: 0` fallback this flagged is dead, unreachable code, not a real data gap. | — | see Part 13 |
| RC3 | **Source-wise** | Fully implemented and returns a working applications/conversion-by-source report, but has **no tab on the Recruitment Reports page** — the only way to reach it is to call the API URL directly. | RPT | page has 8 tabs, route has 9 types; `source-wise` missing from `page.tsx` |
| — | SLA Breach, Source-wise | `SlaConfig` and `SourcingChannel` have no `companyId` column at all, so these two queries aren't scoped — but that matches the already-known, deliberately-deferred "global masters aren't tenanted" limitation, not a new bug. | — | schema: neither model has `companyId` |
| — | Pipeline, Offer Acceptance, Rejection, Interviewer Performance, Joining, BGV | No findings — straightforward reads, and Rejection correctly filters its activity log to `toStatus: 'REJECTED'` (contrast with SLA Breach's RC1, which doesn't filter at all). | OK | code |

### 12.2 Status per report
| Report | Result |
|---|---|
| Pipeline | OK |
| Time to Hire | OK (RC2 retracted — see Part 13) |
| SLA Breach | **RC1** |
| Source-wise | **RC3** |
| Offer Acceptance | OK |
| Rejection | OK |
| Interviewer Performance | OK |
| Joining | OK |
| BGV | OK |

---

## All 91 reports traced (2026-11-16)

Parts 3–12 cover every report in the Part 2 coverage sheet. Parts 3–8
(Payroll, Statutory, Finance, Attendance, Employee) were checked live
against the `hrmsdemo` DB on 2026-11-14; Parts 9–12 (Business, Performance,
Visitor, Learning, Recruitment) were code-trace only on 2026-11-16. Part 13
below is the live-DB verification pass over those findings.

---

## Part 13 — Live-DB verification of Parts 9-12 (2026-11-16)

**How this was checked:** read-only Prisma queries against `hrmsdemo`
(company DEMO, id 1), one targeted query per finding — no writes, so no
snapshot/restore was needed (unlike Parts 3–8, nothing here was tested by
creating a record through a screen). Refused to run unless connected to
`hrmsdemo`.

| # | Finding | Live result | Verdict |
|---|---|---|---|
| BU1 | Attrition: exited-without-ExitInterview | 1 employee (`TEST-AUTO-LEAVE01`) is `isActive=false` with no `ExitInterview` row | **CONFIRMED — real, currently affecting the report** |
| BU3 | Bonus calc skips exited employees | 5 exited employees total; 0 of them have a `BonusRecord` for the one `acYear` (2026) that has data, exactly as the `isActive: true` filter predicts | **CONFIRMED — structural**, every exited employee is excluded by construction |
| BU5 | Increment/revision dates stored at IST midnight | 24 of 56 sampled `EmployeeSalaryRevision.effectiveFrom` rows have a non-`00:00`-UTC time (e.g. `2021-12-31T18:30:00.000Z` = 1 Jan IST) | **CONFIRMED — real** |
| VR1 | Lifecycle report's 500-row cap | DEMO has 15 total `VisitorGatePass` rows, nowhere near 500 | **Correct as code, not yet observed** — the bug is real but this data is too small to trigger it |
| L1/L2 | Submitted/Created dates sliced from a real UTC timestamp | 30 of 32 `AssessmentAttempt.submittedAt` rows fall in the 00:00–05:30 UTC window that shifts a day early once IST-adjusted | **CONFIRMED — real**, and L2 (`TrainingNeedRequest.createdAt`) is the identical pattern on the identical field type |
| L3 | Cancelled schedule's nominations never excluded | 0 nominations currently sit on a cancelled schedule in a non-rejected state | **Correct as code, not yet observed** — no cancelled session has live nominees right now |
| L5 | Budget/Plan stuck on current FY, no UI control | `TrainingBudget` has real rows for **both** 2026-27 and 2025-26; the Learning Reports page can only ever request the current FY | **CONFIRMED — real impact today**: 2025-26's budget exists and is already unreachable from the UI |
| RC1 | SLA Breach's days-in-stage falls back to `candidate.createdAt` | 7 candidates have a current pipeline stage with zero `activityLog` rows | **CONFIRMED — real** |
| RC2 | Time to Hire: missing `applicantDate` defaults to 0 | **Retracted.** `Candidate.applicantDate` is `DateTime @default(now())` — **not nullable** in the schema, so it can never actually be `null`. The `: 0` fallback in `route.ts` is dead code, not a live gap. | **NOT A REAL FINDING** — downgrade to "defensive code, unreachable" |

**Net effect on Parts 9–12:** 6 of 9 checked findings confirmed with real
rows in `hrmsdemo` today (BU1, BU3, BU5, L1, L5, RC1 — plus L2 by the same
mechanism as L1). VR1 and L3 are correct bugs that this dataset is too
small/clean to have triggered yet. RC2 should be struck — see the coverage
sheet and Part 12 note below.

---

## Part 2 — Coverage sheet (91 reports)
Status: ☐ not started · ◐ in progress · ✔ done. Results use the codes above.

### Payroll (16)
| Report | Main sources | Status | Result |
|---|---|---|---|
| Salary Statement | PayrollLine, components, revisionForMonth, current JobInfo/bank | ✔ | OK numbers · RPT R22–R25 |
| Payroll Detail | PayrollLine, **live attendance summary**, revisionForMonth | ✔ | RPT R6, R7 |
| Payslip | PayrollLine, components, **current revision**, active employees | ✔ | RPT R4, R5 |
| Bank Statement | → redirects to Bank Letters | ✔ | see Bank Letters |
| Bank Letters | PayrollLine net, **current** bank details | ✔ | RPT R15, R16 · DATA R17, R18 |
| Reconciliation | PayrollLineComponent, two months | ✔ | RPT R8–R10 |
| OT | PayrollLine OT amount; hours from summary/daily | ✔ | RPT R11, R12 |
| OT Comparison | → OT Justification tab | ✔ | **AT6**, AT13 |
| OT & Other Incentive | OT **recalculated live**, line components, modules | ✔ | RPT R13 |
| Arrears | SalaryArrear (ManualArrear not shown) | ✔ | **RPT R1 — totals broken** |
| Salary Revision | SalaryRevisionRequest only | ✔ | **RPT R2, R3** |
| Performance Incentive | PMS + current CTC (own formula) | ◐ | RPT R14 · present-vs-payable on hold |
| PT Slab | PayrollLine PT | ✔ | OK · RPT R21 |
| Full & Final | FnFSettlement (stored) | ◐ | RPT R19 · hand check pending |
| Double Machine | DoubleMachineEntry vs DM component | ◐ | RPT R20 · not compared to data |
| Payroll Summary | PayrollLine totals | ✔ | OK · RPT R22, R26 |

### Statutory (5)
| Report | Main sources | Status | Result |
|---|---|---|---|
| PF | PayrollLine PF/EPS; ECR from KYC UAN | ✔ | OK register · **RPT T1–T4** · SRC T14–T16 |
| ESI | PayrollLine ESI; MC file from KYC IP no. | ✔ | OK register · **RPT T5, T6** · **SRC T7–T9** |
| ESI Return | same screen as ESI | ✔ | e-return not built |
| Professional Tax | PayrollLine PT, current employees | ✔ | **SRC T10, T11** · RPT T12 |
| LWF | PayrollLine LWF | ✔ | SRC T13 |

### Finance (17)
| Report | Main sources | Status | Result |
|---|---|---|---|
| Salary JV | PayrollLine, components, GL masters | ✔ | balances · **F3**, F4 |
| General Ledger | PayrollLine, components (incl. HOLD) | ✔ | **F5** |
| Salary Overhead | PayrollLine + employer costs | ✔ | OK · F16 |
| Cost Centre | PayrollLine, current JobInfo cost centre | ✔ | DATA F8 |
| Department Salary | PayrollLine gross bands, current dept | ✔ | F14 |
| Project Cost | PayrollLine, EmployeeProjectAllocation | ✔ | DATA F9 |
| ATM List | OT + incentives of payable lines | ✔ | **F6 confirm** |
| Salary to Bank | PayrollLine net, current bank | ✔ | OK · F16 |
| Budget Comparison | DepartmentBudget, PayrollLine | ✔ | **F7** |
| Comparison Statement | FY runs (APPROVED+) | ✔ | OK · F13 |
| Salary Comparison | two runs (any status) | ✔ | **F12** |
| ESI-PF Comparison | FY totals | ✔ | F11 |
| Revised Salary | = Salary Revision screen | ✔ | **R2, R3** |
| Quarterly TDS | PayrollLine TDS | ✔ | F11 |
| TDS 24Q | PayrollLine TDS, current PAN | ✔ | **F10** |
| Unpaid Salary/OT | HOLD lines | ✔ | F15 |
| Finance Headcount | → redirects to Employee Headcount | ✔ | see Employee |

### Attendance (7)
| Report | Main sources | Status | Result |
|---|---|---|---|
| Attendance Summary | MonthlyAttendanceSummary (any status) | ✔ | **AT3, AT4**, AT5 |
| Attendance Statement | DailyAttendance + summary header | ✔ | AT7, AT12 |
| Leave Summary | LeaveApplication, LeaveBalance | ✔ | **AT1, AT8** |
| Comp-off | CompOffBalance (current), transactions | ✔ | AT9 |
| Overtime | daily, summary, OT conversions, PayrollLine | ✔ | **AT6** |
| OT Justification | daily rows (unfiltered OT) | ✔ | **AT6**, AT13 |
| Exceptions | PayrollLine only | ✔ | **AT10** |

### Employee and Headcount (4)
| Report | Main sources | Status | Result |
|---|---|---|---|
| Employee Summary (+ Dossier) | Employee, current JobInfo; Dossier: payroll lines | ✔ | **E4, E5**, E6, E7 |
| Birthday | personalDetails.dateOfBirth (IST) | ✔ | E6, E9 |
| KYC | EmployeeKyc flags | ✔ | E5, E6, E8 |
| Headcount / MIS | today's flags (shared with dashboard); MIS: join/exit dates | ✔ | **E1, E2**, E3 |

### Business (4)
"Live-checked" = that report's finding was re-run against `hrmsdemo` (Part 13).
| Report | Main sources | Status | Result |
|---|---|---|---|
| Attrition | JobInfo, exits | ✔ live-checked (BU1) | BU1, BU2 |
| Bonus | BonusRecord, bonusCalculation.ts | ✔ live-checked (BU3) | **BU3**, BU4 |
| Budget | budget, PayrollLine | ◐ code-trace only | OK |
| Increment | revisions | ✔ live-checked (BU5) | **BU5**, BU6, BU7 |

### Performance (1) · Visitor (8)
| Report | Main sources | Status | Result |
|---|---|---|---|
| Goal Coverage | goal sets, JobInfo | ◐ code-trace only | OK |
| Visitor Register | gate passes | ◐ code-trace only | OK |
| Current Inside | gate passes | ◐ code-trace only | OK |
| Gate Audit | visitor audit log | ◐ code-trace only | OK |
| GNR Register | gate number register | ◐ code-trace only | OK |
| Gate register (API) | gate passes, GNR | ◐ code-trace only | OK |
| Duplicate DC (API) | GNR | ◐ code-trace only | OK |
| User activity (API) | visitor audit log | ◐ code-trace only | OK |
| Lifecycle (API) | gate passes | ✔ live-checked (VR1 — not yet observed, see Part 13) | **VR1** |

### Learning (20)
All 20 share one route (`/api/training-reports?type=`) — see Part 11.
| Report | Status | Result |
|---|---|---|
| Schedule list | ◐ code-trace only | OK |
| Employee history | ◐ code-trace only | OK |
| Department-wise | ◐ code-trace only | L4, L6 |
| Hours | ◐ code-trace only | OK |
| Cost | ◐ code-trace only | OK |
| Budget | ✔ live-checked (L5) | **L4, L5** |
| Effectiveness | ◐ code-trace only | L4 |
| Certification | ◐ code-trace only | L4 |
| Assessment results | ✔ live-checked (L1) | **L1**, L4 |
| Attendance | ◐ code-trace only | L4 |
| Planned vs actual | ✔ live-checked (L5) | **L4, L5** |
| Trainer performance | ◐ code-trace only | OK |
| ROI | ◐ code-trace only | OK |
| TNA | ✔ live-checked (L2, same mechanism as L1) | **L2**, L4 |
| Pending | ✔ live-checked (L3 — not yet observed, see Part 13) | **L3**, L4 |
| Overdue | ✔ live-checked (L3 — not yet observed, see Part 13) | **L3**, L4 |
| Upcoming | ✔ live-checked (L3 — not yet observed, see Part 13) | **L3**, L4 |
| Annual | ✔ live-checked (L5) | **L4, L5** |
| Monthly | ✔ live-checked (L5) | **L4, L5** |
| Feedback | ◐ code-trace only | L4 |

### Recruitment (9)
All 9 share one route (`/api/recruitment/reports?type=`) — see Parts 12-13.
"Live-checked" below means its specific finding was re-run against
`hrmsdemo`; the other OKs are code-trace only, not separately re-verified.
| Report | Status | Result |
|---|---|---|
| Pipeline | ◐ code-trace only | OK |
| Time to hire | ✔ live-checked | OK — RC2 retracted, see Part 13 |
| SLA breach | ✔ live-checked | **RC1** confirmed |
| Source-wise | ◐ code-trace only | **RC3** |
| Offer acceptance | ◐ code-trace only | OK |
| Rejection | ◐ code-trace only | OK |
| Interviewer performance | ◐ code-trace only | OK |
| Joining | ◐ code-trace only | OK |
| BGV | ◐ code-trace only | OK |

---

## Next
1. ~~Live tests~~: done (§1.5).
2. The Payroll reports, one by one, against the checklist.
3. Not yet tested live:
   - S3 (approval drops components)
   - A4 (approval after finalize)
   - P3 (manual arrear apply)
   - a leave approved through the *manager* queue after freeze

   Each needs a multi-step approval chain.
