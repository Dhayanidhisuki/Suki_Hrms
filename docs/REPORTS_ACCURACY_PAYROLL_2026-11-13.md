# Reports accuracy — Payroll (demo DB, Oct 2026)

DB: `hrmsdemo`, company `DEMO` (id 1). Oct 2026 = PayrollRun #2, POSTED 2026-10-30.
Truth = DB + hand recalculation. Rules taken from Masters.

## 1. Rules in Masters (DEMO)

| Item | Value |
|---|---|
| PF (PF-STD) | Employee 12%, employer 12% (EPS 8.33% + EPF 3.67%), wage ceiling ₹15,000. PF wage = salary components #1 and #12 at 100%, × LOP factor |
| ESI (ESI-STD) | Employee 0.75%, employer 3.25%, ceiling ₹21,000 (structured gross, or this month's gross) |
| PT slabs (global) | ₹0–21,000 → ₹0; ₹21,001+ → ₹208/month |
| State PT | Maharashtra → PT-STD-1, Tamil Nadu → PT-STD-2 (only used if unit has a state) |
| LWF | MH ₹12/₹36 half-yearly (June); TN ₹10/₹20 yearly (Dec) |
| TDS | Annual engine, NEW regime default, FY from April, std deduction ₹75,000, rebate up to ₹7,00,000 (₹25,000), cess 4% |
| LOP divisor | Calendar days of month (Oct = 31) |
| LOM | Gross basis, 8-hr shift, calendar days, 10-min grace, cap 120 min/day |
| Rounding | Nearest ₹1, net only, show round-off |
| Units | Head Office (id 1) and ZZTEST Unit EDIT (id 2) — **both have no state** |

## 2. Why ESI / PT / TDS are 0 in Oct 2026

| Item | Cause | Is 0 correct? |
|---|---|---|
| ESI | `esiApplicable = false` on every employee's JobInfo, and every structured gross is ₹24,000+ (over ₹21,000 ceiling) | Yes, for this data |
| PT | Oct lines were calculated with `ptApplicable = false`. JobInfo PT flag is **now true** for everyone — updated today 2026-11-13 06:47 (not by this session). A recalc now would give ₹208 to all (all gross > ₹21,001) | Yes at calc time; would change on recalc |
| TDS | Highest structure ₹60,950/month ≈ ₹7.3L/yr − ₹75k std = ₹6.56L < ₹7L rebate → tax nil under new regime | Yes |

Oct run has 27 lines. Missing DEMO014, DEMO029, DEMO030 — all `isActive = false` (expected).

## 2b. Demo data change + Oct re-run (2026-11-13)

Script: `npx tsx scripts/seed-demo-statutory-eligible.mjs --apply`
- New salary revisions from 2026-10-01: DEMO024 ₹18,000, DEMO025 ₹16,500, DEMO026 ₹15,000, DEMO028 ₹20,000 (ESI on); DEMO001 ₹1,20,000.
- Oct attendance summaries set back to FROZEN (demo seed phase 5 had reopened them to OPEN after Oct was posted — that made every line HOLD on first try).
- Oct run #2 recalculated with the real engine and re-posted, kept to the original 27 employees.

| | Before | After |
|---|---|---|
| Lines | 27 | 27 |
| Gross | ₹10,32,411 | ₹10,79,120 |
| PF | ₹43,587 | ₹42,427 |
| ESI | 0 | ₹494 (4 employees) |
| PT | 0 | ₹4,784 (23 × ₹208) |
| TDS | 0 | 0 |
| Net | ₹9,82,179 | ₹9,97,944 |
| HOLD | 0 | 0 |

DEMO010 fix:
- His 1 Nov promotion (SalaryRevisionRequest #2, 15%, approved 2026-11-06) created revision #1029 (₹60,950) with **no components**. Filled from his previous split × 1.15: Basic 24,380 + HRA 12,190 + Conv 1,840 + Spl 22,540.
- The engine prices every month with the *current* revision. For the Oct recalc the script temporarily makes his Oct revision (#10, ₹53,000) current, then restores #1029. His Oct gross is ₹51,290 again, the same as the original posting.

Open issues from the re-run:
- **TDS still 0 for DEMO001 at ₹1.2L/month** — the TDS engine taxes only year-to-date gross (past APPROVED/LOCKED months + this month), never projects the full year, and skips POSTED months. So nobody reaches the ₹7L rebate limit.
- `check-demo-payroll.mjs` reports FAIL only for DEMO037–059 have no Oct line (created 2026-11-05 to 2026-11-13, after Oct was posted — expected; the checker doesn't look at creation date).

## 3. Hand recalculation (6 samples, Oct = 31 days)

| Emp | Case | Expected | DB | OK |
|---|---|---|---|---|
| DEMO013 | Full month | Gross 30,500; PF 12,200×12% = 1,464; PT 208 | 30,500 / 1,464 / 208 | ✓ |
| DEMO003 | LOP (27.5 paid) | 35,500×27.5/31 = 31,492; PF 14,200×27.5/31×12% = 1,512 | 31,492 / 1,512 | ✓ |
| DEMO024 | ESI | 18,000×29.5/31 = 17,129; PF 822; ESI 0.75% = 128; Er 3.25% = 557; PT 0 | 17,129 / 822 / 128 / 557 / 0 | ✓ |
| DEMO001 | High earner | 1,20,000×28/31 = 1,08,387; PF capped 15,000 → 1,800 | 1,08,387 / 1,800 | ✓ (TDS 0 — engine limit) |
| DEMO010 | Revision month | 53,000×30/31 = 51,290; PF 1,800 | 51,290 / 1,800 | ✓ |
| DEMO027 | OT + night | 32,000×29/31 = 29,935; OT 387; night 24×₹200 = 4,800 | 29,935 / 387 / 4,800 | ✓ |

Run totals: ESI Er ₹2,143 and PF Er (EPF ₹12,969 + EPS ₹29,458 = ₹42,427 = employee PF) — both tie.

## 4. Report vs DB — Oct 2026

Checked through each report's own API while logged in as `payroll@demo-hrms.test`; page header confirmed "Run #2 · POSTED · 27 paid".

| Report | DB total | Report total | Result |
|---|---|---|---|
| Salary Register | Net ₹9,97,944, 27 heads | ₹9,97,944, 27 | ✓ per row: total earning − total deduction = net, PF/ESI/PT match |
| Payroll Detail | Gross ₹10,79,120, net ₹9,97,944, PF ₹42,427, ESI ₹494/₹2,143, PT ₹4,784 | same | ✓ |
| Payslip (DEMO027) | Earnings ₹38,512, deductions ₹6,556, net ₹31,956 | same | ✓ |
| Bank Letters | Net ₹9,97,944, 27 | ₹9,97,944, 27 (8 under "Missing bank details") | ✓ totals |
| PT Slab | 23 × ₹208 = ₹4,784; slab gross sums to ₹10,79,120 | same | ✓ |
| Reconciliation | Sep 29 → Oct 27 (2 left) | same; prev + add − del + change = current for each component | ✓ |
| OT | OT ₹525 (DEMO026 ₹138, DEMO027 ₹387) | ₹525 | ✓ |
| OT & Other Incentive | — | Loads, OT/petrol tie | ✓ |
| Full & Final | DEMO014 ₹6,500 + 38,000 = ₹44,500 | ₹44,500 | ✓ |
| Double Machine | No DM data in demo | Empty | Not testable |
| Bank Statement / OT Comparison | Redirect to Bank Letters / OT Justification | — | covered |

## 5. Findings

| # | Report | Expected | Shown | Diff | Cause |
|---|---|---|---|---|---|
| 1 | Performance Incentive | DEMO001 LOP 3 (payroll) | LOP 8 | +5 days | Report uses days − present days (31 − 23); ignores weekly offs/holidays/leave. DEMO002: 6.5 vs 1 |
| 2 | Salary Register — Fixed Gross | DEMO021 structure ₹50,500 | ₹48,871 (= earned gross) | −₹1,629 | Column reads `PayrollLine.fixedGross`, which is LOP-prorated. Fixed Basic/HRA beside it are the un-prorated rates, so the row mixes both |
| 3 | Salary Register + Payroll Detail — fixed/source salary | DEMO010 Oct structure ₹53,000 (Basic 21,200) | ₹60,950 / Basic 24,380 | +₹7,950 | Reads employee's *current* revision (Nov promotion), not the one used for that month |
| 4 | Payslip / Register — deductions | Each deduction named | "Other Auto Deductions ₹3,150" | — | Deduction Rates (Uniform 150, Salary Advance Recovery 2,000, Food 500, "canteen" 500) are added with no pay item. In the register they sit inside "Other deduction" |
| 5 | Payslip / Register — earnings | "Night Allowance ₹4,800" | "Other Auto Earnings ₹4,800" | — | No `NIGHT_ALLOWANCE` salary component in the catalog |
| 6 | Payroll (all reports) — Oct deductions | Rates effective 2026-11-06 not in Oct | Food ₹500 + "canteen" ₹500 applied to Oct | −₹1,000 net per head (₹27,000 run) | Engine loads current deduction rates without checking `effectiveFrom` ≤ month — appeared only because Oct was recalculated today |
| 7 | Bank Letters | Bank group = bank of IFSC | "State Bank of India" group has ICIC/HDFC IFSCs; "Kotak" group has ICIC/HDFC | — | Demo bank-detail data: bank name and IFSC don't agree. Report groups by bank name only |
| 8 | Full & Final | Notice shortfall shown once | DEMO029 notice pay −₹36,774 in payable column **and** in recovery ₹36,948 | Looks double-counted (net −₹18,120 is computed correctly) | Display: negative notice pay listed on the payable side as well |
| 9 | Salary Register / Bank / PT / OT — Emp ID | DEMO001 | 101 | — | Shows `oldEmployeeCode` when set (by design?); Payroll Detail and Payslip show DEMO001. Same person, two codes across reports |
| 10 | Arrears | DEMO010 old gross ₹53,000 | Old gross ₹0 | — | Arrear record created by the same approval that left revision #1029 empty |

Data notes (not report bugs): DEMO023 LOP 0 but paid 30/31; duplicate names across employees (Priya Raman ×2, Divya Nair ×2…); DEMO022 gender "Female" for Ganesh; DEMO011 revision request #3 APPROVED but never applied.

## 6. Statutory reports — Oct 2026

API: `/api/reports/statutory/{pf|esi|lwf|tds}` (PF, ESI, ESI Return, LWF pages) and `/api/reports/professional-tax` (PT page).

| Report | DB | Report | Result |
|---|---|---|---|
| PF register — employee share | ₹42,427 (27) | ₹42,427 (27) | ✓ |
| PF register — employer share | EPF ₹12,969 + EPS ₹29,458 = ₹42,427 | ₹12,969; total ₹55,396 | ✗ EPS (8.33%) left out — employer side short by ₹29,458; total should be ₹84,854 |
| PF ECR file | 27 PF lines | 19 records + 8 "missing UAN" (DEMO021–028) | ✓ count. EPF/EPS/diff split right (Arun 15,000 / 1,800 / 1,250 / 550) |
| PF ECR — EPF wages | DEMO002 PF wage 12,561 | 12,558 | ✗ −₹3: wage back-calculated as PF ÷ 12% instead of read from the PF wage |
| PF ECR header | Region / office / establishment codes | Blank | Needs those values passed; not checked from the UI |
| ESI register | Employee ₹494, employer ₹2,143 | Same | ✓ amounts. Gross column totals all 27 employees (₹10,79,120) — ESI wages of the 4 covered are ₹65,919 |
| ESI Return (MC file) | 4 covered employees | 0 records, "4 missing IP number" | Not testable — demo KYC has no ESI IP numbers |
| LWF | No LWF in Oct (MH June, TN Dec; units have no state) | ₹0 | ✓ but not really tested |
| TDS register | ₹0 | ₹0 | ✓ (engine limit, see 2b) |
| **PF/ESI/TDS — financial-year view** | FY 2026-27 posted runs: Aug, Sep, Oct | Counts 3 runs = Jun, Jul (APPROVED) + **Nov (CALCULATED, unfinished)** | ✗ POSTED months left out, draft month put in. Gross ₹21,79,777 / PF ₹92,617 are wrong |
| **Professional Tax (half-yearly)** | Oct: 23 × ₹208 = ₹4,784 | Oct: 0 employees, ₹0; Nov (unfinished) 27 employees | ✗ same cause — only CALCULATED/APPROVED/LOCKED runs counted |

**Root cause of the two ✗ rows in bold:** the POSTED status (added later, as an optional last step) is missing from the run status filter. The same filter is in `src/app/api/reports/statutory/[type]/route.ts`, `src/app/api/reports/professional-tax/route.ts`, and outside Reports in: ESS payslips (`workforce/my-payslips` shows only APPROVED/LOCKED → employees can't see Aug–Oct payslips), TDS year-to-date, arrear and bonus calculation, stats tiles.

## 7. Finance reports — Oct 2026 / FY 2026-27

Payroll reference for Oct: total earnings ₹11,81,863 (gross ₹10,79,120 + other earnings ₹1,02,743), PF employer ₹42,427 (EPF 12,969 + EPS 29,458), ESI employer ₹2,143, other deductions ₹1,36,214, net ₹9,97,944. Employer cost = ₹11,81,863 + 42,427 + 2,143 = **₹12,26,433**.

| Report | Expected | Shown | Result |
|---|---|---|---|
| Salary JV | Dr = Cr = ₹12,26,433; PF payable ₹84,854; ESI ₹2,637; PT ₹4,784; other ded ₹1,36,214; net ₹9,97,944 | All same, balanced | ✓ figures. "Salary Expense", "Other Earnings" and "Other Deductions Payable" have no GL code (unmapped in Masters) |
| Salary Overhead | Total cost ₹12,26,433 | ₹10,94,232 | ✗ −₹1,32,201: adds only gross + EPF 3.67% + ESI Er + LWF. Leaves out EPS 8.33% (₹29,458) and allowances/OT (₹1,02,743). LWF column is the employee share |
| Cost Centre | 27 heads, gross ₹10,79,120, net ₹9,97,944 | Same — all "Unassigned" | ✓ totals. Split not testable: no cost centre on any JobInfo |
| General Ledger | Net ₹9,97,944 | Earnings ₹11,76,537 − deductions ₹42,921 = net ₹11,33,616 | ✗ +₹1,35,672: built only from itemised pay items, so PT, LIC, health insurance, LOM, auto deductions (₹3,150/head), night allowance and OT are missing |
| Comparison Statement | Oct 27 / ₹10,79,120 / ₹9,97,944; Oct − Sep net = −₹6,295 | Same | ✓. Includes the unfinished Nov run (11 employees) as if final; "Incentive" for Oct = ₹525, which is OT |
| TDS 24Q | DEMO001 Q1 ₹30,500, Q2 ₹84,515 (Jul + Aug + Sep), Q3 ₹1,08,387 | Same | ✓ gross by quarter. Includes the unfinished Nov run (DEMO002 Q3 = Oct ₹31,403 + Nov draft ₹10,450). TDS ₹0 everywhere (engine) |
| Quarterly TDS | FY posted runs Aug–Oct | 3 runs = Jun, Jul, Nov | ✗ same POSTED-status bug as the PF/ESI FY view |

## 9. High-priority fixes (2026-11-13, not committed)

| Fix | Files | Verified (Oct 2026) |
|---|---|---|
| POSTED runs counted in FY PF/ESI/TDS view, Quarterly TDS, PT half-yearly | `api/reports/statutory/[type]/route.ts`, `api/reports/professional-tax/route.ts` | FY view now 6 runs (Jun–Nov); PT Oct = 27 employees, 23 taxable, ₹4,784 ✓ |
| POSTED runs selectable in report run pickers (they were hidden) | `FinanceReportPage.tsx`, `StatutoryRegisterPage.tsx`, finance `salary-jv`, `department-salary`, `atm-list`, `budget-comparison`, `project-cost`, payroll `bank-letters`, `pt-slab` pages | "Oct 2026 — POSTED" now in Salary Overhead picker ✓ |
| ESS payslips show POSTED months | `api/workforce/my-payslips/route.ts`, `[lineId]/route.ts`, `[lineId]/pdf/route.ts` | Not checked in browser — payroll login has no employee record |
| PF employer share = EPF + EPS | `api/reports/statutory/[type]/route.ts` (monthly + FY) | Employer ₹42,427, total ₹84,854 = JV PF payable ✓ |
| Salary Overhead total cost = gross + other earnings + PF Er (EPF+EPS) + ESI Er; new "Other Earnings" column; LWF relabelled "LWF (Employee)" and kept out of the total | `api/reports/finance/[type]/route.ts`, `FinanceReportPage.tsx` | ₹12,26,433 = JV ✓ |
| General Ledger adds PT, TDS, LOM, LIC, health insurance, LWF, OT rows when not itemised, plus an "Other — not itemised" row per side | `api/reports/finance/[type]/route.ts` | Earnings ₹11,81,863, deductions ₹1,83,919, net ₹9,97,944 ✓ (other deductions ₹85,050 = 27 × ₹3,150; other earnings ₹4,801 = night ₹4,800 + ₹1 rounding) |

## 10. Medium-priority fixes (2026-11-13, not committed)

| Fix | Files | Verified |
|---|---|---|
| Year/quarter reports count only finalised runs (APPROVED / LOCKED / POSTED), not CALCULATED drafts | `api/reports/payroll/comparison-statement`, `tds-24q`, `api/reports/statutory/[type]` (FY view), `api/reports/professional-tax` | 5 runs Jun–Oct; Nov blank. PF FY gross ₹51,29,895 = Jun + Jul + Aug + Sep + Oct. DEMO002 24Q Q3 = ₹31,403 (Nov draft gone). PT Nov 0 ✓ |
| Performance Incentive LOP = attendance summary LOP (what payroll uses) | `src/lib/performanceIncentiveReport.ts` | DEMO001 3, DEMO002 1, DEMO003 3 ✓ (were 8 / 6.5 / 8.5) |
| Structure columns read the revision in force that month, not the current one | new `src/lib/payroll/revisionForMonth.ts`; used in `salaryRegister.ts`, `api/reports/payroll/detail`, `otIncentiveRegister.ts` | DEMO010 Oct Basic ₹21,200 / source gross ₹53,000; Nov Basic ₹24,380 ✓ |

Dropped: "Fixed Gross is LOP-prorated" (finding 2 in section 5) is by design. In the client's KUN layout, Fixed Gross is the fixed-tier gross earned, and Actual Gross = Fixed + Additional.

Open question, not changed: Performance Incentive pays on **present days** (labelled "Pay Days"); payroll's Pay Days is **payable days** (it includes paid leave, holidays and weekly offs). Which one is intended changes the rupee amount.

Still open, outside Reports: the payroll engine's TDS year-to-date, arrear and bonus calculation, and the stats tiles still ignore POSTED runs.

## 11. Attendance reports — Oct 2026

DB reference: 29 Oct attendance summaries (27 payroll employees + DEMO030, DEMO036 inactive), 899 daily records (Present 668, WeeklyOff 110, LOP 55, Holiday 29, HalfDay 14, Absent 1, MissingPunch 1).

| Report | Check | Result |
|---|---|---|
| Attendance Summary | Present / absent / LOP / payable per employee vs daily records | ✓ 28 of 29 match. **DEMO011**: summary says 0.5 absent (payable 29.5), daily records show no half day (should be 30) — payroll paid him 29.5 days |
| Attendance Summary | Totals: absent 8.5, LOP 55, payable 835.5 | ✓ add up |
| Attendance Summary | Who is listed | Includes DEMO030 and DEMO036 (inactive, not in payroll). DEMO036 test account's 25 LOP makes SALES show 35 LOP |
| Attendance Summary vs Statement | Late minutes | Summary shows **raw** late (2,012 total; DEMO001 33). Statement shows late **after shift grace** (DEMO001 23), per the 2026-11 "late after grace everywhere" change — the Summary was missed |
| Attendance Statement | Daily rows vs DB | ✓ 31 days each, statuses match |
| Leave Summary | 5 Oct applications: 3 approved, 1 pending manager, 1 pending HR; by type LOP 2 / SL 2 (pending) / CL 1 (pending) / EL 3 | ✓ all match. The approved EL (3 days) is DEMO029, who left — no Oct attendance, as expected |
| Overtime | OT pay ₹525 (DEMO026 ₹138, DEMO027 ₹387); hand check ₹32,000/31/8 × 1.5 × 2 h = ₹387 ✓ | ✓ |
| Overtime | Payable OT hours | ✗ Shows 10.52 h. Payroll pays only 3.52 h (DEMO026 + DEMO027). Report counts DEMO011 (300 min) and DEMO023 (120 min) as "approved cash OT", but they are not OT-eligible and have no approved comp-off→OT conversion, so payroll pays them ₹0 (rule in `otCalculation.ts`) |
| Overtime | Pending / rejected / no-workflow days = 0 | By design — only OT-eligible employees are shown, and those 10 days belong to ineligible employees |
| OT Justification | Day codes vs daily statuses | ✓. Total 17.52 h includes OT approved as comp-off. Lists 51 employees incl. ~22 with no Oct attendance (blank rows) |
| Comp-off | OT converted to comp-off: 2 days, 420 min (DEMO008, DEMO013) | ✓ |
| Comp-off | Balances | Shows DB as is. DEMO008 balance **−1** — demo seed wrote an EXPIRE with nothing earned (data). His OT→comp-off day has no credit transaction either |
| Exceptions | DEMO026 "Deductions 52.1% of gross" | ✗ Double-counts LOM, LWF, health insurance and LIC (already inside `otherDeductionsTotal`). Real: ₹5,547 / ₹13,790 = 40.2% → no warning |

### Attendance fixes (2026-11-13, not committed)

| Fix | Files | Verified (Oct 2026) |
|---|---|---|
| Exceptions: deductions = PF + ESI + PT + TDS + other deductions (no double count) | `api/reports/exceptions/route.ts` | 0 exceptions (DEMO026 false warning gone) ✓ |
| Overtime: ineligible employees count only days with an approved comp-off→OT conversion — same rule as payroll | `api/reports/attendance/overtime/route.ts` | Payable OT 3.52 h, 2 employees, ₹525 ✓ |
| Attendance Summary: late minutes after shift grace, via `?late=afterGrace`, sent only by the report page. Without it the API returns raw minutes as before, so the HR dashboard (`AttendanceSection.tsx` reads the same API) is unchanged | `api/reports/attendance-summary/route.ts`, `app/reports/attendance-summary/page.tsx` | Report 1,392 min (DEMO001 23 = Statement); dashboard call still 2,012 ✓ |

Not changed: Attendance Summary still lists inactive employees with an Oct summary (DEMO030 worked 2 days in Oct; hiding inactive would also hide people who left mid-month). DEMO011's half-day and DEMO008's −1 comp-off are data, not report code.

Data notes: DEMO008 / DEMO011 / DEMO013 / DEMO023 had OT approved although `overtimeAllowed = false`; DEMO023's summary carries 120 OT minutes anyway.

## 12. Employee reports — checked and fixed 2026-11-13 (not committed)

DB: 54 employees (50 active; DEMO014 left 31 Oct, DEMO029 terminated 22 Oct, DEMO030 resigned, DEMO036 deactivated). 47 have a date of birth; 20 have a KYC record. Dates of birth and join dates are stored two ways: half at UTC midnight, half at Indian midnight (18:30 UTC the day before).

| Report | Before | Now |
|---|---|---|
| Employee Summary | 54 employees, statuses match DB | ✓ no change needed |
| Headcount (current) | 50 = active employees | ✓ no change needed |
| **Birthday** | Half the birthdays one day early (DEMO023 born 17 Nov shown as 16 Nov); listed DEMO014, who has left | Indian calendar date for every DOB (DEMO023 = 17 Nov); only current employees (45) |
| **KYC** | Only the 20 employees with a KYC record — the 34 with none were missing | All 54: 10 verified, 10 pending, 34 "not submitted" |
| **Headcount MIS (FY grid)** | Oct closing 47 ≠ Nov opening 48 (an exit before the join counted as "left" for someone never counted); month edges in server time | Every month's closing = next opening. Oct: 30 + 20 joined − 2 left = 48; Nov: 48 + 2 − 1 = 49 |

Files: `api/reports/employee/[type]/route.ts`, `api/reports/headcount/route.ts` (MIS only; uses `istWallClock` from `src/lib/attendancePunch.ts`).

Left alone: Headcount "as of date" drops people who left later (15 Oct shows 47, should be 49) — that path is used only by the HR dashboards (`HeadcountSection`, `HrOnePage`), not the Headcount report page, so not changed. DEMO030's exit date (21 Oct) is before his join date (1 Nov) — data.

Line endings: `attendance-summary/route.ts` and `headcount/route.ts` are CRLF in git; kept CRLF.

## 13. Business reports — checked and fixed 2026-11-13 (not committed)

| Report | Before | Now |
|---|---|---|
| **Attrition** (FY 2026) | Oct: 3 exits, 7.79%, closing 47 — counted DEMO030, whose exit (21 Oct) is dated before his join (1 Nov); dates read on UTC calendar | Oct: 2 exits (DEMO014, DEMO029), 5.13%, closing 48; every month's closing = next opening. DEMO030 counts in Nov (his join month) |
| **Budget vs Actual** | Oct actual ₹10,94,232 (gross + 3.67% EPF + ESI + employee LWF); unfinished Nov run shown as actual | Oct actual ₹12,26,433 = Salary JV (gross + allowances/OT + EPF + EPS + ESI); finalised runs only |
| **Increment** | 20 new joiners' first salaries listed as increments "₹0 → ₹38,000" | Only real revisions (6). DEMO024–028 show decreases — that is the ESI demo-data change made earlier today (section 2b) |
| Bonus | Report shows the 4 BonusRecords as stored | ✓ report is right. The records are hand-typed demo data (`seed-demo-tier6-payroll-attendance-config.mjs`) that don't match the employee master — e.g. DEMO001 record: gross ₹24,000, joined 2020; master: ₹30,500 → ₹1,20,000, joined 2021 |

Files: `api/reports/business/attrition/route.ts`, `budget/route.ts`, `increment/route.ts` (only the report pages read these — no dashboard). Budget amounts in demo (₹35–36 lakh/month vs ₹12 lakh actual) are seeded figures.

## 14. Payslips, downloads and ESS — 2026-11-13 (not committed)

**Payslip template.** v2 uploaded on Admin › Document Templates had lost the hand-checked field map (month printed SEPTEMBER, earnings rows shifted, extra rows on a "(continued)" page). Re-applied the PAYSLIP map from `scripts/install-template-pack.mts` to the same PDF → v4 active. Sweep of every payslip Jun–Nov 2026 (180 = every payroll line except two leavers, whose Sep slips also generate): correct month title, 1 page, every earning/deduction named, net = DB on all. Fixed: June payslips listed LWF twice (`src/lib/payslipReport.ts` — LOM/LWF/health/LIC now skip when itemised, like PF/ESI/PT/TDS).

**Preview / download (Safari).** Grey PDF preview = CSP `object-src 'none'` blocking the browser PDF plugin → `FilePreview` now draws PDFs with pdf.js. Downloads revoked the blob link at once (Safari cancels) → one-minute delay in `downloadUrl.ts` (`saveBlob`), `ReportHub`, `FilePreview`, `export-utils.ts`, `exportCsv.ts`, `payroll/incentiveExport.ts` and 13 pages with their own download code.

**CSV exports vs on-screen (Oct 2026)** — all 15 download (200, attachment):

| Export | Total in file | Matches |
|---|---|---|
| PF register | Emp 42,427 / Er 42,427 / 84,854 | ✓ |
| ESI register | 494 / 2,143 | ✓ |
| PF FY | gross 51,29,895 | ✓ |
| ECR | 19 records, EPF/EPS/diff split | ✓ |
| Salary Overhead | total cost 12,26,433 | ✓ |
| General Ledger | earn 11,81,863 / ded 1,83,919 / net 9,97,944 | ✓ |
| Salary JV | Dr = Cr 12,26,433 | ✓ |
| Cost Centre | 27 / 10,79,120 / 9,97,944 | ✓ |
| PT Slab | 23 × 208, 27 heads, 10,79,120 | ✓ |
| Bank Statement | 27, 9,97,944 | ✓ |
| Salary Register | net 9,97,944 | ✓ |
| Attendance Summary | after-grace late (DEMO028 51) | ✓ |
| TDS 24Q / Payroll Detail | layout OK | ✓ |
| **Budget** | TOTAL added monthly headcounts (135) and set 2 months' budget (71.7 L) against 5 months' actual (58.8 L) | **Fixed** — variance over budgeted months only: 71.7 L vs 24.5 L (−65.8 %); "all months" actual shown separately; headcount not summed |

**ESS payslips** (logged in as DEMO003): Jun–Oct Published with View / Preview / Download, Nov "Processing"; Oct PDF correct month, net ₹28,302 = payroll.

## 15. Visitor and Performance reports — 2026-11-13 (not committed)

| Report | Check | Result |
|---|---|---|
| Visitor gate register (Aug–13 Nov) | per gate in/out vs DB: Main 3/2, Contractor 1/0, Material 1/1 | ✓ |
| Visitor lifecycle | 15 passes, status split (checked-out 4, in 3, expired 5, rejected 2, draft 1) | ✓ |
| Visitor duplicate DC | 0 | ✓ |
| **Visitor user activity** | Opening the report logs EXPORT_VIEWED, and the report counted it — each view raised the viewer's own count (2 → 3) | **Fixed** — EXPORT_VIEWED excluded (`api/visitor/reports/route.ts`) |
| GNR inward per gate | 0 | ✓ but data: GNR/IN/0001 is INWARD_RECORDED with no inward time or gate |
| **Goal coverage — accepted** | Counted only ACCEPTED + COMPLETED (3, 5.9 %); 5 sets in assessment stages had already been accepted | **Fixed** — accepted = with goals − (draft + pending + returned) = 8 (16 %) |
| **Goal coverage — eligible** | 51 incl. DEMO014 (left; status still 'active', isActive false) | **Fixed** — `isActive: true` → 50 |
| Goal coverage — goal sets | 8 with goals = DB | ✓ |
| **Goal coverage — manager search** | Manager (DEMO001) sees 14 own reportees; with a search (q=a) sees 47 — the search `OR` overwrites the reporting-scope `OR` in the query | **Not fixed — data-access leak, needs your OK** (`api/reports/performance/goal-coverage/route.ts`, `where` spreads both as `OR`) |

## 16. Learning and Recruitment reports — 2026-11-13 (fixed, not committed — see 16b)

Demo data is thin: 1 training schedule (still PENDING), 4 nominations, 1 plan, 1 budget; 12 candidates, none with a source, none rejected.

**Learning (`/api/training-reports`)** — every figure returned matches the DB (schedule list, history, department-wise, effectiveness, certification, assessments, attendance, TNA, pending/overdue, feedback). Problems:
- **Budget, Annual, Monthly, Planned-vs-Actual always empty on the page** — the page sends no year (`learning/reports/page.tsx:57-59`), the route defaults to "2026" (`route.ts:116,183,294,309`), data is stored as "2026-27". With `year=2026-27` Budget (2,00,000 / used 15,000), Annual (2 lines) and Monthly are correct.
- **Planned-vs-Actual returns 500** for "2026-27" — `new Date(\`${year}-01-01\`)` is invalid (`route.ts:189`).
- Overdue doesn't exclude rejected/cancelled nominations; "today" is the UTC date; cost uses only the program's estimated cost; several tables show employee IDs instead of names.
- Hours / Cost / ROI / trainer sessions can't be tested — the only schedule was never marked COMPLETED (data).

**Recruitment (`/api/recruitment/reports`)** — Offer acceptance (6), Interviewer performance (5), BGV (2) ✓. Problems:
- **Pipeline, Time-to-hire, SLA breach, Rejection, Joining return 500** — the running dev server (pid 8566, started 12:13) holds a Prisma client that still has the Candidate resume fields set aside today (`stash@{0}`); the DB never had those columns. Same cause as the attendance-mail errors in the server log. A dev-server restart fixes it; the same queries with the current client return the DB values.
- **Page columns don't match the API** (`recruitment/reports/page.tsx:35-88`): Pipeline name/status/source show "—" and its chart is all "Unknown"; Offer, Joining and BGV show "[object Object]" for the candidate; Offer "CTC" shows proposed salary (35,000) not CTC (42,000); Joining department and BGV step show "—".
- Time-to-hire counts joinings dated in the future and misses a "Joined" candidate with no joining date; SLA breach dates stage entry from the latest activity of any kind.

## 16b. Fixes for sections 15–16 (2026-11-13, not committed)

| Fix | File | Verified |
|---|---|---|
| Goal Coverage: manager search no longer drops the reporting scope (`AND` of scope + search) | `api/reports/performance/goal-coverage/route.ts` | Manager DEMO001: 14 rows; search "a" → 13 (was 47) ✓ |
| Learning: plan/budget reports default to the current financial year and accept "2026-27" or "2026" | `api/training-reports/route.ts` (`financialYear()`) | Budget 1 row (2,00,000 / 15,000 used), Annual 2 lines, Planned-vs-Actual 2 lines (was 500) ✓ |
| Learning: rejected/cancelled nominations left out of pending, overdue and upcoming; "today" is the Indian date | same | Overdue 4 ✓ |
| Learning: employee shown as "Name (Emp ID)" in effectiveness, assessments, attendance, feedback; schedule title in effectiveness; trainer name in monthly | same | ✓ |
| Recruitment page: rows flattened on load — candidate name, status, source, department, BGV step; Offer CTC column = `ctc` | `recruitment/reports/page.tsx` | No "[object Object]" / "Unknown" on the page ✓ |
| Recruitment time-to-hire: only joinings dated today or earlier | `api/recruitment/reports/route.ts` | 0 rows — both demo joinings are dated 1 Dec 2026 ✓ |
| Dev server restarted (pid 8566 from 12:13 held a stale Prisma client) | — | All 8 recruitment reports 200 (5 were 500); attendance-mail error stopped ✓ |

Not changed: SLA-breach stage-entry date (latest activity of any kind), Learning cost basis (program estimated cost), Planned-vs-Actual "1 planned session per line", source-wise has no "Not set" bucket.

## 8. Summary of what's wrong (all sections)

| Priority | Problem | Reports |
|---|---|---|
| High | POSTED months not counted | PF/ESI/TDS FY view, Quarterly TDS, Professional Tax; also ESS payslips |
| High | Employer PF shows EPF 3.67% only (no EPS 8.33%) | PF register, Salary Overhead |
| High | Salary Overhead and General Ledger miss non-itemised items | Overhead −₹1.32L, GL net +₹1.36L |
| Medium | Unfinished (CALCULATED) run counted as final | Comparison Statement, TDS 24Q, FY views |
| Medium | Performance Incentive LOP days wrong | Performance Incentive |
| Medium | Fixed/structure salary read from current revision, Fixed Gross is LOP-prorated | Salary Register, Payroll Detail |
| Low | Unnamed "Other Auto Earnings/Deductions" | Payslip, Register |
| Low | ESI register gross = all employees; ECR EPF wage back-calculated | ESI, PF ECR |
| Low | Emp ID 101 vs DEMO001 across reports; F&F notice pay shown twice | Several |
- Excel/CSV/PDF export compare (API data checked, file output not).
