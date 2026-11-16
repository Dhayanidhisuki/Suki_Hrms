# Demo data — five months of attendance, Time Office and payroll (2026-11-16)

Database: **hrmsdemo** (company DEMO) only. Months: **June – October 2026**, each
re-built from scratch and run through payroll to **POSTED**, in order.
Suresh approved re-running all five months (including the previously posted
August and September) on 16 Nov.

Script: [scripts/seed-demo-five-month-payroll.mts](../scripts/seed-demo-five-month-payroll.mts)
(the scenario table per month lives at the top of the script).
Machine-readable per-month results: `backups/five-month-seed-2026-MM.json` (git-ignored).

## Why this was needed

On 14 Nov around 12:47 every 2026 `DailyAttendance` row, every
`MonthlyAttendanceSummary` and every `LeaveApplication` on hrmsdemo was deleted.
At the same minute October's run went back to DRAFT with no lines. The
attendance change history still held about 2,000 rows, so the data had existed.
The Jun–Sep runs were left with no attendance behind them. Likely cause, not
investigated: an integration-test cleanup (`deleteMany({ where: { employeeId } })`
with `employeeId` undefined) run against hrmsdemo.

## How each month was built — the app's own code paths

| Step | Code path used |
|---|---|
| Night-shift cover days | `ShiftAssignmentOverride` rows (Shift Override master) |
| Leave | `POST /api/workforce/leave/applications`, `autoApprove` (HR entry) for approved, plain apply for pending |
| Punches | `BiometricAttendanceImport` rows + `convertImportToDailyAttendance` (the biometric sync's converter: status, late, early-out, OT, night shift, weekly-off/holiday flags, OT/LOM queues) |
| Missing punches | `MispunchCorrection` → `POST /api/workforce/mispunch/[id]/approve` / `reject` |
| Permissions (short leave) | `PermissionRequest` → `POST /api/workforce/permission/[id]/approve` / `reject` |
| OT / comp-off | `POST /api/workforce/attendance/ot/[id]/approve` / `reject` (the route picks comp-off for non-OT staff on a Sunday/holiday) |
| LOM | `POST /api/workforce/attendance/lom/[id]/approve` (default or edited minutes) / `reject` |
| Attendance close | `POST /api/workforce/attendance/monthly/finalize` (per employee) → `verify` → `freeze` |
| Payroll | `POST /api/payroll/runs/[id]/calculate` → `DELETE …/lines/[lineId]` for people not employed that month → Mark Processed (`lines/bulk-status`) → `approve` → lock → `POST …/post` |

### What had to be simulated (and why)

- **Reporting-manager stage.** No employee or manager has a login on hrmsdemo, so
  nobody can act on the "Reporting Manager" approval stage (OT, LOM, leave,
  mispunch and permission chains all start there). The script moves a request
  to the HR stage, as if the manager had forwarded it. HR then decides it
  through the real route. Items left "pending" stay at the manager stage.
- **Permission and mispunch requests** can only be raised from the employee's
  own ESS login. The script creates them at the HR stage with the same fields
  the ESS route writes.
- **Lock.** The script applies the lock route's database effects: run LOCKED,
  the month's summaries FROZEN, lapsed-leave pay marked paid. It does **not**
  archive payslip PDFs, because those files would exist only in this Mac's
  `uploads/` and 404 on hrmsdemo.sukierp.com. It does not send payslip mails.
  Use "Archive payslips" on a run if filed PDFs are needed.
- **Salary revision per month.** The engine prices every month with the
  employee's *current* revision. For each month, the revision in force that
  month was swapped in for the calculation and put back afterwards (same
  technique as `seed-demo-statutory-eligible.mjs`). Affected: DEMO001, 010,
  024, 025, 026, 028.
- **Un-posting.** There is no app path back from POSTED, so the five runs were
  reset to DRAFT (lines removed) directly before the rebuild.
- **Mails muted.** All 88 DEMO notification events were switched off during the
  seed and switched back on afterwards. The local dev server and the hrmsdemo
  deployment both dispatch mail, and recipients include real domains.

## Master data changed

- New salary component **`NIGHT_ALLOWANCE`** ("Night Allowance (per night)",
  same flags as `NIGHT_SHIFT`). Payroll pays the shift's night allowance
  (DEMO-NIGHT: ₹200 per night worked) but shows it as a payslip line only under
  this code. Before, the amount went into gross with no line.
- Old Jun–Oct permission (13), mispunch (6), OT-conversion (3), shift-override
  (5) and biometric-import (53) rows were removed. They pointed at the deleted
  attendance days.
- Snapshot of every touched table before the run:
  `backups/before-five-month-seed-2026-11-16.json`.

## Who is in the story

- **DEMO001–DEMO028**, all five months. Mostly General shift 09:00–18:00.
  DEMO025 Morning 06:00–15:00, DEMO026 Evening 14:00–23:00,
  **DEMO027 Night 22:00–07:00 (night allowance every month)**, DEMO028
  rotational. OT-eligible: DEMO025–028.
- **DEMO040–DEMO059**, October only (joined 1 Oct). **DEMO041 and
  DEMO051–059 are the night team**. OT-eligible: DEMO040–045 and DEMO051–054.
- **DEMO014 and DEMO029 are not in any month.** Both are `isActive = false`
  (leavers: exits 31 Oct and 22 Oct). The payroll engine and attendance
  finalize only take active employees, so the app cannot put them in a past
  month's run. This is the pending "leavers' last month" decision, so their
  flags were left alone. Earlier Jun–Sep runs had included them.
- Everyone else (DEMO030, 036–039, ZZEMP01: test or future-dated records) has no
  attendance. Any line the engine made for them was deleted as "not employed".

## Run totals at a glance

| Month | Run | Status | Lines | Payable days | LOP days | Gross | OT | LOM | PF | ESI | PT | Other ded. | Net | Night allowance |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Jun 2026 | #16 | POSTED | 27 | 803.5 | 5 | ₹10,69,724 | ₹48,125 | ₹447 | ₹44,452 | ₹0 | ₹5,616 | ₹1,03,835 | **₹10,74,752** | ₹5,200 (1) |
| Jul 2026 | #17 | POSTED | 27 | 825 | 9 | ₹10,63,217 | ₹40,690 | ₹899 | ₹44,335 | ₹0 | ₹5,616 | ₹1,03,927 | **₹10,59,529** | ₹5,200 (1) |
| Aug 2026 | #14 | POSTED | 27 | 829 | 6 | ₹10,66,879 | ₹52,160 | ₹738 | ₹44,554 | ₹0 | ₹5,616 | ₹1,03,793 | **₹10,77,208** | ₹6,600 (3) |
| Sep 2026 | #1 | POSTED | 27 | 800.5 | 7 | ₹10,66,425 | ₹63,740 | ₹699 | ₹44,414 | ₹0 | ₹5,616 | ₹1,04,014 | **₹10,88,141** | ₹6,200 (2) |
| Oct 2026 | #2 | POSTED | 47 | 1447 | 8 | ₹16,69,929 | ₹92,881 | ₹759 | ₹69,271 | ₹518 | ₹8,944 | ₹1,81,337 | **₹17,42,480** | ₹54,800 (11) |

## OT reports — heavy OT for the client demo (re-seeded 16 Nov, afternoon)

The first build had only 4 OT-eligible people and ₹2–4k OT a month — too thin to
show a client. The whole Jun–Oct set was re-run (Suresh-approved) with a wider
OT crew and generated OT on top of the hand-written OT rows:

- **OT crew made OT-eligible** (`JobInfo.overtimeAllowed = true`, done in
  `--prepare`): DEMO010, 012, 020, 021, 022, 023, 024 (Jun–Oct, with
  DEMO025–028 already eligible) and October joiners DEMO047, 049, 050,
  055–059 (with DEMO040–045, 051–054 already eligible). **11 people Jun–Sep,
  29 in October.** Comp-off earners (DEMO003, 009, 011, 018, 019, 046, 048)
  were left non-eligible so their comp-off stories still work.
- **Generated OT** (`heavyOt()` in the script, deterministic): each crew member
  gets 5–13 weekday OT days a month (Sep is the peak), 60–240 min each, decided
  ~84% approved, the rest rejected / held at HR / left with the manager. Every
  third day-shift crew member also works one Sunday or holiday with a
  60–180 min stay-back (only the time past shift end is OT on a weekly off).
- Only OT and net pay changed. Gross, LOP, LOM, PF, ESI, PT, deductions and
  night allowance are the same as the morning build.

Checked through the report routes after the re-run (all HTTP 200):

| Month | Overtime report: payable OT hrs / OT amount | Employees with OT | Approved cash days / pending / rejected | OT Register (payroll) rows | OT Justification hrs | OT Comparison hrs | OT/Other Incentive: OT amt · total OC earnings |
|---|---|---|---|---|---|---|---|
| Jun | 199.5 h / ₹48,125 | 11 | 84 / 3 / 5 | 84 | 199.5 | 199.5 | ₹48,125 · ₹59,600 |
| Jul | 169 h / ₹40,690 | 11 | 85 / 9 / 9 | 85 | 169 | 169 | ₹40,690 · ₹51,142 |
| Aug | 222 h / ₹52,160 | 11 | 101 / 6 / 6 | 101 | 222 | 222 | ₹52,160 · ₹63,628 |
| Sep | 250 h / ₹63,740 | 11 | 118 / 9 / 14 | 118 | 250 | 250 | ₹63,740 · ₹76,149 |
| Oct | 491 h / ₹92,881 | 29 | 218 / 18 / 24 | 218 | 491 | 491 | ₹92,881 · ₹1,13,349 |
| **Total** | **1331.5 h / ₹2,97,596** | | | | | | |

The OT Register (payroll) lists only approved, paid OT days. The Overtime report
also lists pending, held and rejected days ("pending" there counts manager- and
HR-stage items together). OT Comparison carries the same hours per department.

### OT per employee (approved, paid hours · OT amount in the posted run)

| Employee | Jun | Jul | Aug | Sep | Oct | Total hrs | Total ₹ |
|---|---|---|---|---|---|---|---|
| DEMO010 | 17 h · ₹5,797 | 9 h · ₹2,885 | 17 h · ₹5,450 | 14.5 h · ₹5,134 | 17 h · ₹5,450 | 74.5 | ₹24,716 |
| DEMO012 | 18 h · ₹3,150 | 15.5 h · ₹2,879 | 22 h · ₹3,726 | 16 h · ₹2,800 | 15.5 h · ₹2,879 | 87 | ₹15,434 |
| DEMO020 | 18.5 h · ₹5,550 | 12.5 h · ₹3,629 | 15 h · ₹4,500 | 16.5 h · ₹4,950 | 14 h · ₹4,065 | 76.5 | ₹22,694 |
| DEMO021 | 15.5 h · ₹5,366 | 14.5 h · ₹4,429 | 13.5 h · ₹4,123 | 24 h · ₹7,891 | 19.5 h · ₹5,956 | 87 | ₹27,765 |
| DEMO022 | 13.5 h · ₹4,472 | 15 h · ₹5,289 | 12.5 h · ₹4,007 | 22 h · ₹7,288 | 18.5 h · ₹6,572 | 81.5 | ₹27,628 |
| DEMO023 | 18.5 h · ₹6,417 | 15.5 h · ₹5,203 | 17.5 h · ₹6,042 | 16.5 h · ₹5,723 | 10.5 h · ₹3,525 | 78.5 | ₹26,910 |
| DEMO024 | 16 h · ₹2,975 | 15.5 h · ₹2,625 | 22 h · ₹3,726 | 30 h · ₹6,781 | 16.5 h · ₹1,796 | 100 | ₹17,903 |
| DEMO025 | 24.5 h · ₹4,223 | 30.5 h · ₹6,411 | 34.5 h · ₹7,313 | 32 h · ₹6,625 | 15.5 h · ₹1,647 | 137 | ₹26,219 |
| DEMO026 | 18.5 h · ₹2,775 | 9.5 h · ₹1,488 | 19 h · ₹2,831 | 22.5 h · ₹3,525 | 13 h · ₹1,179 | 82.5 | ₹11,798 |
| DEMO027 | 23.5 h · ₹4,700 | 18 h · ₹3,484 | 30 h · ₹7,258 | 31 h · ₹7,750 | 18.5 h · ₹3,581 | 121 | ₹26,773 |
| DEMO028 | 16 h · ₹2,700 | 13.5 h · ₹2,368 | 19 h · ₹3,184 | 25 h · ₹5,273 | 20.5 h · ₹2,722 | 94 | ₹16,247 |
| DEMO040 | — | — | — | — | 22.5 h · ₹5,631 | 22.5 | ₹5,631 |
| DEMO041 | — | — | — | — | 17 h · ₹3,907 | 17 | ₹3,907 |
| DEMO042 | — | — | — | — | 19.5 h · ₹3,381 | 19.5 | ₹3,381 |
| DEMO043 | — | — | — | — | 21 h · ₹3,511 | 21 | ₹3,511 |
| DEMO044 | — | — | — | — | 22.5 h · ₹3,810 | 22.5 | ₹3,810 |
| DEMO045 | — | — | — | — | 18 h · ₹2,873 | 18 | ₹2,873 |
| DEMO047 | — | — | — | — | 12.5 h · ₹2,041 | 12.5 | ₹2,041 |
| DEMO049 | — | — | — | — | 11.5 h · ₹1,669 | 11.5 | ₹1,669 |
| DEMO050 | — | — | — | — | 18 h · ₹2,873 | 18 | ₹2,873 |
| DEMO051 | — | — | — | — | 20.5 h · ₹3,224 | 20.5 | ₹3,224 |
| DEMO052 | — | — | — | — | 14.5 h · ₹2,531 | 14.5 | ₹2,531 |
| DEMO053 | — | — | — | — | 13.5 h · ₹2,286 | 13.5 | ₹2,286 |
| DEMO054 | — | — | — | — | 19.5 h · ₹2,949 | 19.5 | ₹2,949 |
| DEMO055 | — | — | — | — | 10 h · ₹1,573 | 10 | ₹1,573 |
| DEMO056 | — | — | — | — | 21.5 h · ₹3,511 | 21.5 | ₹3,511 |
| DEMO057 | — | — | — | — | 16 h · ₹2,710 | 16 | ₹2,710 |
| DEMO058 | — | — | — | — | 18.5 h · ₹2,685 | 18.5 | ₹2,685 |
| DEMO059 | — | — | — | — | 15.5 h · ₹2,344 | 15.5 | ₹2,344 |


## Known engine / report behaviour seen while seeding (not changed)

- **October OT rate drops for DEMO024, 025, 026.** Their OT pays about
  ₹100–110 an hour in October against ₹170–210 in Jun–Sep (e.g. DEMO025 15.5 h
  → ₹1,647 in Oct vs 32 h → ₹6,625 in Sep). Not investigated; likely the OT
  rate base after their salary revision. Worth a look before showing a
  per-employee OT rate.
- **Re-running the seed now needs a restore first.** `--prepare` cannot delete
  leave applications while attendance still points at them, and deleting them
  would not give back leave balances. The 16 Nov afternoon re-run restored the
  morning snapshot (`backups/before-five-month-seed-2026-11-16.json`, minus
  NotificationEvent, SalaryComponent, PayrollRun, EmployeeSalaryRevision)
  before `--prepare`. Snapshot taken just before the heavy-OT re-run:
  `backups/before-heavy-ot-seed-2026-11-16.json` (includes JobInfo).
- **Leavers.** DEMO014 and DEMO029 cannot appear in any past month (only active
  employees are calculated). This is the pending "leavers' last month" decision.
- **Pending leave at freeze.** A leave still pending when the month is
  finalized becomes LOP (DEMO013 Jun 25, DEMO006 Jul 28, …). This is the
  pending AT1 "block freeze while leave is pending".
- **TDS year-to-date.** The engine's YTD reads only APPROVED/LOCKED past lines,
  not POSTED ones, so posted months don't count towards later months' TDS.
- **Permission hours** in the attendance summary count only requests that went
  over the free 2 h, so normal approved permissions show 0 there.
- **OT Justification** shows October joiners by their device code (SDG01,
  SDN02…), not their DEMO code.
- **November run #15** (CALCULATED, 48 lines) was not touched. Its attendance
  was also lost on 14 Nov, so its figures no longer have attendance behind them.
- **Lines marked Processed after posting (16 Nov, Suresh's request).** The first
  seed pass skipped "Mark Processed", so every line read "Pending". All 155
  lines of the five runs were set OK → PROCESSED directly, which is the
  bulk-status route's only effect; the route itself refuses POSTED runs. The
  script now calls the route before approving.
- **Run summary read ₹0 once lines were Processed — fixed 16 Nov.**
  `/api/payroll/runs/[id]/summary` (Payroll → Outputs → Summary) and the
  reconciliation route's `okCount` and missing-bank check counted only `OK`
  lines. They now count OK, PROCESSED and PAID lines, the same set the
  payroll reports use. October's summary now matches the salary register
  (gross ₹16,69,929, 47 lines).
- **Approval dates.** Every approval, leave application and request carries a
  16 Nov 2026 timestamp, not a date inside its month.

# Month by month — who carries which scenario

## June 2026 — run #16, POSTED

Baseline month — a few LOP days, first leave, late arrivals, OT for the shift crews.

**Run totals:** 27 lines · payable days 803.5 · LOP days 5 · gross ₹10,69,724 · OT ₹48,125 · LOM ₹447 · PF ₹44,452 · ESI ₹0 · PT ₹5,616 · TDS ₹0 · other deductions ₹1,03,835 · **net ₹10,74,752**

**What the flows produced:** leave 5 approved / 1 pending · 693 attendance days from punches · mispunch 1 approved / 0 rejected / 1 pending · permission 2 approved / 0 rejected / 0 pending · OT 84 paid / 1 comp-off / 5 rejected / 1 held at HR / 2 pending at manager · LOM 6 approved / 0 edited / 1 rejected / 1 half-day rejected / 1 pending

**Night allowance (₹200 per night on DEMO-NIGHT):** DEMO027 ₹5,200

Lines deleted before approval (not employed this month): 20 (DEMO040…DEMO059).

| Scenario | Employee → days |
|---|---|
| Absent, no punch, no leave → LOP | DEMO004: Jun 15, 16<br>DEMO019: Jun 22 |
| Paid leave approved (HR entry) | DEMO002: CL Jun 3<br>DEMO007: SL Jun 9–10<br>DEMO011: EL Jun 17–19 |
| Half-day paid leave + half day worked | DEMO020: CL Jun 12 |
| Leave applied, still pending (day becomes LOP at finalize) | DEMO013: CL Jun 25 |
| Approved unpaid leave (LOP leave type) | DEMO023: Jun 26 |
| Half day worked (~4h20m), no leave → 0.5 absent; LOM rejected as already cut | DEMO015: Jun 11 |
| Missing out-punch → mispunch correction approved | DEMO006: Jun 8 |
| Missing out-punch → mispunch correction left pending | DEMO016: Jun 23 |
| Late in → LOM approved | DEMO003: Jun 2 (+35 min); Jun 4 (+50 min); Jun 18 (+65 min)<br>DEMO027: Jun 9 (+30 min) |
| Permission (short leave) approved | DEMO003: Jun 18 09:00–10:00<br>DEMO017: Jun 10 17:00–18:00 |
| Late in → LOM rejected | DEMO008: Jun 5 (+28 min) |
| Late in → LOM left pending | DEMO021: Jun 24 (+45 min) |
| Early out → LOM approved | DEMO010: Jun 19 (−75 min)<br>DEMO017: Jun 10 (−60 min) |
| Overtime → approved (paid) | DEMO025: Jun 3 (+120 min); Jun 4 (+90 min); Jun 10 (+150 min)<br>DEMO026: Jun 11 (+90 min)<br>DEMO027: Jun 20 (+120 min) |
| Overtime → rejected | DEMO026: Jun 16 (+120 min) |
| Overtime → left pending | DEMO028: Jun 24 (+120 min) |
| Weekly-off / holiday worked → OT approved | DEMO025: Jun 14 (+120 min past shift) |
| Weekly-off / holiday worked → comp-off approved | DEMO009: Jun 21 |

## July 2026 — run #17, POSTED

Leave-heavy month — 5-day EL, comp-off availed, habitual late arrivals, rejected permission.

**Run totals:** 27 lines · payable days 825 · LOP days 9 · gross ₹10,63,217 · OT ₹40,690 · LOM ₹899 · PF ₹44,335 · ESI ₹0 · PT ₹5,616 · TDS ₹0 · other deductions ₹1,03,927 · **net ₹10,59,529**

**What the flows produced:** leave 6 approved / 2 pending · 715 attendance days from punches · mispunch 1 approved / 1 rejected / 1 pending · permission 2 approved / 1 rejected / 1 pending · OT 85 paid / 1 comp-off / 9 rejected / 4 held at HR / 6 pending at manager · LOM 8 approved / 1 edited / 2 rejected / 2 half-day rejected / 1 pending

**Night allowance (₹200 per night on DEMO-NIGHT):** DEMO027 ₹5,200

Lines deleted before approval (not employed this month): 20 (DEMO040…DEMO059).

| Scenario | Employee → days |
|---|---|
| Absent, no punch, no leave → LOP | DEMO012: Jul 6, 7, 8<br>DEMO022: Jul 20<br>DEMO027: Jul 28 |
| Paid leave approved (HR entry) | DEMO005: EL Jul 13–17<br>DEMO015: SL Jul 2<br>DEMO018: CL Jul 10 |
| Half-day paid leave + half day worked | DEMO024: CL Jul 22 |
| Comp-off availed (earned the month before) | DEMO009: Jul 24 |
| Leave applied, still pending (day becomes LOP at finalize) | DEMO006: SL Jul 28<br>DEMO016: EL Jul 30–31 |
| Approved unpaid leave (LOP leave type) | DEMO019: Jul 9 |
| Half day worked (~4h20m), no leave → 0.5 absent; LOM rejected as already cut | DEMO011: Jul 15<br>DEMO020: Jul 21 |
| Missing in-punch → mispunch correction approved | DEMO002: Jul 14 |
| Missing out-punch → mispunch correction rejected | DEMO010: Jul 23 |
| Missing out-punch → mispunch correction left pending | DEMO015: Jul 29 |
| Late in → LOM approved | DEMO004: Jul 1 (+25 min); Jul 3 (+40 min); Jul 7 (+55 min); Jul 14 (+50 min)<br>DEMO021: Jul 17 (+70 min) |
| Late in → LOM rejected | DEMO004: Jul 9 (+30 min) |
| Permission (short leave) approved | DEMO004: Jul 14 09:00–10:00<br>DEMO008: Jul 8 16:00–18:00 |
| Late in → LOM approved, edited to 60 min | DEMO013: Jul 16 (+90 min) |
| Permission (short leave) left pending | DEMO013: Jul 22 16:00–17:00 |
| Permission (short leave) rejected | DEMO021: Jul 17 09:00–10:00 |
| Late in → LOM left pending | DEMO023: Jul 27 (+40 min) |
| Early out → LOM approved | DEMO007: Jul 23 (−90 min)<br>DEMO008: Jul 8 (−120 min)<br>DEMO027: Jul 15 (−90 min) |
| Early out → LOM rejected | DEMO017: Jul 24 (−45 min) |
| Overtime → approved (paid) | DEMO025: Jul 7 (+90 min); Jul 8 (+120 min); Jul 9 (+60 min); Jul 21 (+180 min)<br>DEMO026: Jul 14 (+120 min)<br>DEMO028: Jul 16 (+90 min); Jul 17 (+90 min) |
| Overtime → rejected | DEMO026: Jul 15 (+90 min) |
| Overtime → held at HR stage | DEMO027: Jul 10 (+150 min) |
| Weekly-off / holiday worked → OT approved | DEMO026: Jul 12 (+90 min past shift) |
| Weekly-off / holiday worked → comp-off approved | DEMO003: Jul 19 |
| Weekly-off / holiday worked → comp-off left pending | DEMO018: Jul 26 |

## August 2026 — run #14, POSTED

Independence Day worked, night-shift cover by day staff, comp-off availed.

**Run totals:** 27 lines · payable days 829 · LOP days 6 · gross ₹10,66,879 · OT ₹52,160 · LOM ₹738 · PF ₹44,554 · ESI ₹0 · PT ₹5,616 · TDS ₹0 · other deductions ₹1,03,793 · **net ₹10,77,208**

**What the flows produced:** leave 6 approved / 1 pending · 665 attendance days from punches · mispunch 2 approved / 0 rejected / 1 pending · permission 3 approved / 0 rejected / 1 pending · OT 101 paid / 1 comp-off / 6 rejected / 2 held at HR / 4 pending at manager · LOM 7 approved / 0 edited / 1 rejected / 2 half-day rejected / 2 pending

**Night allowance (₹200 per night on DEMO-NIGHT):** DEMO018 ₹600, DEMO025 ₹1,000, DEMO027 ₹5,000

Lines deleted before approval (not employed this month): 20 (DEMO040…DEMO059).

| Scenario | Employee → days |
|---|---|
| Weekly-off / holiday worked → OT approved | DEMO025: Aug 15 (+120 min past shift)<br>DEMO028: Aug 9 (+60 min past shift) |
| Weekly-off / holiday worked → comp-off approved | DEMO011: Aug 15 |
| Absent, no punch, no leave → LOP | DEMO008: Aug 24, 25<br>DEMO017: Aug 31 |
| Comp-off availed (earned the month before) | DEMO003: Aug 7 |
| Paid leave approved (HR entry) | DEMO010: EL Aug 10–12<br>DEMO021: SL Aug 18–19<br>DEMO001: CL Aug 28 |
| Half-day paid leave + half day worked | DEMO012: CL Aug 13 |
| Leave applied, still pending (day becomes LOP at finalize) | DEMO022: CL Aug 26 |
| Approved unpaid leave (LOP leave type) | DEMO015: Aug 20–21 |
| Half day worked (~4h20m), no leave → 0.5 absent; LOM rejected as already cut | DEMO006: Aug 4<br>DEMO019: Aug 27 |
| Missing out-punch → mispunch correction approved | DEMO004: Aug 5<br>DEMO013: Aug 19 |
| Missing out-punch → mispunch correction left pending | DEMO023: Aug 21 |
| Late in → LOM approved | DEMO002: Aug 3 (+30 min); Aug 6 (+45 min)<br>DEMO016: Aug 11 (+75 min)<br>DEMO020: Aug 17 (+35 min); Aug 18 (+40 min) |
| Permission (short leave) approved | DEMO002: Aug 6 09:00–10:00<br>DEMO020: Aug 19 09:00–10:30<br>DEMO005: Aug 12 16:00–18:00 |
| Late in → LOM rejected | DEMO020: Aug 19 (+95 min) |
| Late in → LOM left pending | DEMO024: Aug 25 (+50 min) |
| Early out → LOM approved | DEMO009: Aug 14 (−120 min)<br>DEMO005: Aug 12 (−120 min) |
| Early out → LOM left pending | DEMO016: Aug 27 (−40 min) |
| Permission (short leave) left pending | DEMO016: Aug 20 16:30–17:30 |
| Overtime → approved (paid) | DEMO025: Aug 4 (+90 min); Aug 5 (+120 min); Aug 6 (+90 min)<br>DEMO026: Aug 18 (+60 min); Aug 19 (+120 min)<br>DEMO027: Aug 12 (+90 min); Aug 25 (+120 min); Aug 26 (+90 min) |
| Overtime → rejected | DEMO028: Aug 20 (+120 min) |
| Night shift cover (shift override) → night allowance | DEMO025: Aug 24–28<br>DEMO018: Aug 17–19 |

## September 2026 — run #1, POSTED

Heavy OT month, sick leave block, edited LOM, a rotational worker on nights.

**Run totals:** 27 lines · payable days 800.5 · LOP days 7 · gross ₹10,66,425 · OT ₹63,740 · LOM ₹699 · PF ₹44,414 · ESI ₹0 · PT ₹5,616 · TDS ₹0 · other deductions ₹1,04,014 · **net ₹10,88,141**

**What the flows produced:** leave 6 approved / 2 pending · 686 attendance days from punches · mispunch 2 approved / 1 rejected / 0 pending · permission 3 approved / 0 rejected / 1 pending · OT 118 paid / 1 comp-off / 14 rejected / 3 held at HR / 6 pending at manager · LOM 6 approved / 1 edited / 1 rejected / 2 half-day rejected / 1 pending

**Night allowance (₹200 per night on DEMO-NIGHT):** DEMO027 ₹5,200, DEMO028 ₹1,000

Lines deleted before approval (not employed this month): 20 (DEMO040…DEMO059).

| Scenario | Employee → days |
|---|---|
| Absent, no punch, no leave → LOP | DEMO011: Sep 8<br>DEMO024: Sep 21, 22, 23 |
| Paid leave approved (HR entry) | DEMO006: SL Sep 1–4<br>DEMO013: EL Sep 14–18<br>DEMO019: CL Sep 10 |
| Half-day paid leave + half day worked | DEMO002: CL Sep 24 |
| Comp-off availed (earned the month before) | DEMO011: Sep 25 |
| Leave applied, still pending (day becomes LOP at finalize) | DEMO004: CL Sep 29<br>DEMO020: SL Sep 30 |
| Approved unpaid leave (LOP leave type) | DEMO007: Sep 28 |
| Half day worked (~4h20m), no leave → 0.5 absent; LOM rejected as already cut | DEMO016: Sep 9<br>DEMO022: Sep 15 |
| Missing out-punch → mispunch correction approved | DEMO008: Sep 3 |
| Missing in-punch → mispunch correction approved | DEMO017: Sep 16 |
| Missing out-punch → mispunch correction rejected | DEMO012: Sep 24 |
| Late in → LOM approved | DEMO010: Sep 2 (+30 min); Sep 7 (+45 min); Sep 9 (+35 min); Sep 11 (+70 min) |
| Permission (short leave) approved | DEMO010: Sep 11 09:00–10:00<br>DEMO018: Sep 17 09:00–10:00<br>DEMO021: Sep 10 16:15–17:15 |
| Late in → LOM approved, edited to 90 min | DEMO015: Sep 22 (+130 min) |
| Late in → LOM rejected | DEMO018: Sep 17 (+60 min) |
| Late in → LOM left pending | DEMO023: Sep 29 (+55 min) |
| Early out → LOM approved | DEMO021: Sep 10 (−105 min)<br>DEMO017: Sep 25 (−30 min) |
| Permission (short leave) left pending | DEMO009: Sep 23 16:00–18:00 |
| Overtime → approved (paid) | DEMO025: Sep 7 (+120 min); Sep 8 (+120 min); Sep 9 (+90 min); Sep 10 (+60 min); Sep 11 (+150 min)<br>DEMO026: Sep 14 (+90 min); Sep 15 (+90 min); Sep 16 (+120 min)<br>DEMO027: Sep 21 (+120 min); Sep 22 (+60 min); Sep 17 (+90 min); Sep 18 (+120 min)<br>DEMO028: Sep 1 (+90 min); Sep 2 (+120 min) |
| Overtime → held at HR stage | DEMO028: Sep 3 (+60 min) |
| Overtime → rejected | DEMO027: Sep 24 (+90 min) |
| Weekly-off / holiday worked → OT approved | DEMO026: Sep 13 (+120 min past shift) |
| Weekly-off / holiday worked → comp-off approved | DEMO019: Sep 27 |
| Night shift cover (shift override) → night allowance | DEMO028: Sep 14–18 |

## October 2026 — run #2, POSTED

20 new joiners (10 on the night team), two holidays worked, a leave conflict.

**Run totals:** 47 lines · payable days 1447 · LOP days 8 · gross ₹16,69,929 · OT ₹92,881 · LOM ₹759 · PF ₹69,271 · ESI ₹518 · PT ₹8,944 · TDS ₹0 · other deductions ₹1,81,337 · **net ₹17,42,480**

**What the flows produced:** leave 7 approved / 2 pending · 1165 attendance days from punches (1 leave conflict) · mispunch 2 approved / 0 rejected / 1 pending · permission 2 approved / 1 rejected / 1 pending · OT 218 paid / 2 comp-off / 24 rejected / 8 held at HR / 10 pending at manager · LOM 9 approved / 0 edited / 1 rejected / 2 half-day rejected / 1 pending

**Night allowance (₹200 per night on DEMO-NIGHT):** DEMO027 ₹5,000, DEMO041 ₹5,000, DEMO051 ₹5,000, DEMO052 ₹5,200, DEMO053 ₹4,800, DEMO054 ₹5,000, DEMO055 ₹5,000, DEMO056 ₹4,800, DEMO057 ₹5,000, DEMO058 ₹5,000, DEMO059 ₹5,000

| Scenario | Employee → days |
|---|---|
| Weekly-off / holiday worked → OT approved | DEMO040: Oct 20 (+120 min past shift)<br>DEMO052: Oct 20 (+60 min past shift)<br>DEMO043: Oct 11 (+60 min past shift) |
| Weekly-off / holiday worked → comp-off approved | DEMO046: Oct 2<br>DEMO048: Oct 18 |
| Absent, no punch, no leave → LOP | DEMO018: Oct 5, 6<br>DEMO047: Oct 13, 14<br>DEMO056: Oct 27 |
| Paid leave approved (HR entry) | DEMO003: EL Oct 21–23<br>DEMO009: CL Oct 19<br>DEMO012: SL Oct 7<br>DEMO045: SL Oct 26 |
| Punch on an approved leave day → leave-conflict queue (undecided) | DEMO012: Oct 7 |
| Half-day paid leave + half day worked | DEMO022: CL Oct 15 |
| Comp-off availed (earned the month before) | DEMO019: Oct 9 |
| Leave applied, still pending (day becomes LOP at finalize) | DEMO024: CL Oct 30<br>DEMO050: CL Oct 29 |
| Approved unpaid leave (LOP leave type) | DEMO017: Oct 12 |
| Half day worked (~4h20m), no leave → 0.5 absent; LOM rejected as already cut | DEMO005: Oct 8<br>DEMO043: Oct 16 |
| Missing out-punch → mispunch correction approved | DEMO007: Oct 6<br>DEMO044: Oct 13 |
| Missing out-punch → mispunch correction left pending | DEMO053: Oct 14 |
| Late in → LOM approved | DEMO011: Oct 5 (+40 min); Oct 6 (+35 min); Oct 7 (+60 min)<br>DEMO042: Oct 8 (+30 min); Oct 9 (+45 min)<br>DEMO055: Oct 16 (+40 min)<br>DEMO020: Oct 13 (+120 min) |
| Permission (short leave) approved | DEMO011: Oct 7 09:00–10:00<br>DEMO049: Oct 27 17:00–18:00 |
| Late in → LOM rejected | DEMO048: Oct 15 (+50 min) |
| Late in → LOM left pending | DEMO016: Oct 28 (+35 min) |
| Permission (short leave) rejected | DEMO020: Oct 13 09:00–11:00 |
| Early out → LOM approved | DEMO013: Oct 9 (−90 min)<br>DEMO049: Oct 27 (−60 min) |
| Permission (short leave) left pending | DEMO057: Oct 21 22:00–23:00 |
| Overtime → approved (paid) | DEMO025: Oct 6 (+90 min); Oct 7 (+120 min)<br>DEMO026: Oct 13 (+120 min)<br>DEMO027: Oct 14 (+90 min)<br>DEMO040: Oct 8 (+120 min); Oct 9 (+90 min); Oct 12 (+60 min)<br>DEMO051: Oct 7 (+90 min); Oct 8 (+120 min) |
| Overtime → rejected | DEMO028: Oct 15 (+90 min)<br>DEMO054: Oct 21 (+120 min) |
| Overtime → held at HR stage | DEMO042: Oct 22 (+90 min) |

