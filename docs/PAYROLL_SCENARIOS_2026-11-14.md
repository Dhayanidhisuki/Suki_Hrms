# Payroll scenarios — how each value is calculated (2026-11-14)

**Database:** demo (`hrmsdemo`), company DEMO.

**What this is:** 14 real employees, each picked for one situation (scenario).
For each one we show:
- the inputs payroll used,
- how every value is worked out, step by step,
- what payroll stored (✓ = recalculated value matches the stored value),
- what the payroll reports show for that person.

Code shown as `101 (DEMO001)`: the reports print the old code 101; DEMO001 is the system code.

> **October was re-run and re-posted on 14 Nov 2026 with both fixes below.**
> The October figures in this document are as posted **before** that re-run.
> After it, every October net pay is ₹1,000 higher (the November-dated rates
> are gone): **DEMO028 +₹3,000** (Advance Recovery excluded too) and
> **DEMO013 +₹2,500** (LIC excluded too). For example, scenario 1 (DEMO022) is
> now ₹50,695 net. October total net: ₹9,97,944 → ₹10,28,444.

---

## 1. The rules payroll uses (from Masters)

| Item | Rule in demo Masters |
|---|---|
| **Proration factor** | payable days ÷ working days (calendar days of the month) |
| **Payable days** | days − absent − LOP (from the frozen attendance summary) |
| **Gross earnings** | BASIC + HRA + CONVEYANCE + SPL_ALLOW from the salary revision × proration factor |
| **PF wage** | BASIC × proration, capped at **₹15,000** |
| **PF employee** | 12% of PF wage |
| **PF employer** | 12% of PF wage, split into **EPS 8.33%** (pension) and **EPF = the rest** (3.67%) |
| **ESI** | only if the ESI flag is on and salary ≤ **₹21,000**: employee 0.75%, employer 3.25% of gross (nearest rupee) |
| **Professional Tax** | gross ₹0–21,000 → ₹0; above ₹21,000 → **₹208** a month |
| **Flat allowances** (by employee type) | Canteen ₹800 + Petrol ₹1,000 = **₹1,800, not cut for LOP** |
| **Allowances that are prorated** | Heat ₹500, Wash ₹200, Education ₹1,000 × proration |
| **Attendance bonus** | ₹500 × proration, only with **0 LOP** and ≥ 95% payable days |
| **Overtime** | hours × (salary ÷ days ÷ 8) × 1.5 (×1.5 more on weekly off, ×2 on holiday). Approved OT days only |
| **Night allowance** | ₹200 per night-shift day worked (from the shift master) |
| **LOM (late / early-out)** | chargeable minutes × (gross ÷ days ÷ 8 ÷ 60); 10-minute daily grace, 120-minute daily cap |
| **Health insurance** | 0.75% of gross |
| **LIC** | flat ₹1,500 from everyone |
| **Flat deduction rates** (everyone) | Uniform ₹150 + Advance Recovery ₹2,000 (from 1 Apr); Food ₹500 + "gfd"/canteen ₹500 (from **6 Nov**) |
| **LWF** | ₹12 in June (half-yearly), ₹10 in December (yearly) |
| **TDS** | new-regime projection: 0 for everyone (no one is above the ₹12 L rebate limit) |
| **Net pay** | gross + other earnings − PF − ESI − PT − TDS − other deductions |

---

## 2. Scenario results at a glance

| # | Scenario | Employee | Month | Net pay | Recalculated = stored? |
|---|---|---|---|---|---|
| 1 | Full month, no LOP, PF at ceiling, attendance bonus | DEMO022 | Oct | ₹49,695 | ✓ all |
| 2 | Salary raised from 1 Oct + 3 LOP days | 101 (DEMO001) | Oct | ₹1,04,584 | ✓ all |
| 3 | Half-day absences (unpaid, not shown as LOP) | 109 (DEMO009) | Oct | ₹42,694 | ✓ all |
| 4 | 4 absent days, LOP shows 0 | 102 (DEMO002) | Aug | ₹26,658 | ✓ (rates at that time) |
| 5 | Low wage: ESI on, PF below ceiling, no PT | DEMO024 | Oct | ₹14,759 | ✓ all |
| 6 | Overtime + ESI | DEMO026 | Oct | ₹11,744 | ✓ all |
| 7 | Overtime + night allowance | DEMO027 | Oct | ₹31,956 | ✓ (₹4,800 night allowance not itemised) |
| 8 | Late-coming deduction (LOM) | 115 (DEMO015) | Oct | ₹30,047 | ✓ all |
| 9 | Attendance bonus for a half-day month | 116 (DEMO016) | Oct | ₹34,366 | ✓ all |
| 10 | LWF month | 101 (DEMO001) | Jun | ₹27,746 | ✓ all |
| 11 | Paid days ≠ attendance today | 114 (DEMO014) | Sep | ₹27,812 | paid on old attendance (26 / 23.5 days) |
| 12 | HOLD: deductions above 60% of gross | DEMO025 | Nov | ₹2,871 (held) | ✓ all |
| 13 | HOLD: no attendance | 112 (DEMO012) | Nov | ₹0 (held) | ✓ zeroed |
| 14 | Left mid-month | DEMO029 | Oct | — | no salary line at all |

---

## 3. Scenarios in detail

### Scenario 1 — Full month, no LOP, PF at the ₹15,000 ceiling, attendance bonus
**DEMO022 Ganesh Shankar · October 2026 · salary ₹53,000**

| Item | How it was worked out | Value | Stored |
|---|---|---|---|
| Attendance | 31 − 0 absent − 0 LOP | 31 / 31 days | 31 / 31 ✓ |
| Proration | 31 ÷ 31 | 1.0000 | |
| Gross | BASIC 21,200 + HRA 10,600 + CONV 1,600 + SPL 19,600 | **₹53,000** | ✓ |
| PF wage | BASIC 21,200 → capped | ₹15,000 | |
| PF employee | 15,000 × 12% | **₹1,800** | ✓ |
| PF employer | EPS 15,000 × 8.33% = 1,250; EPF 1,800 − 1,250 = 550 | ₹1,800 | ✓ |
| ESI | ESI off (salary above ₹21,000) | ₹0 | ✓ |
| PT | gross 53,000 > 21,000 | **₹208** | ✓ |
| Other earnings | Canteen 800 + Petrol 1,000 + **Attendance bonus 500** (0 LOP, 100%) + Heat 500 + Wash 200 + Education 1,000 | **₹4,000** | ✓ |
| Health insurance | 53,000 × 0.75% | ₹398 | ✓ |
| LIC | flat | ₹1,500 | ✓ |
| LOM | ≈ 70 chargeable minutes × ₹3.56/min | ₹249 | ✓ |
| Flat rates | 150 + 2,000 + 500 + 500 | ₹3,150 | ✓ |
| Other deductions | 3,150 + 398 + 1,500 + 249 | **₹5,297** | ✓ |
| **Net** | 53,000 + 4,000 − 1,800 − 208 − 5,297 | **₹49,695** | ✓ |

**What the reports show:**
- **Salary Statement:** pay days 31, actual gross 53,000, total earning 57,000, PF 1,800, PT 208, other deduction 4,899, mediclaim 398, net 49,695.
- **PF register:** employee 1,800, employer 1,800.

### Scenario 2 — Salary raised from 1 October, 3 LOP days
**101 (DEMO001) Arun Kumar · October · salary ₹30,500 → ₹1,20,000 from 01-10-2026**

| Item | How | Value | Stored |
|---|---|---|---|
| Attendance | 31 − 0 − 3 LOP | 28 / 31 | ✓ |
| Proration | 28 ÷ 31 | 0.9032 | |
| Gross | (BASIC 48,000 + HRA 24,000 + CONV 6,295 + SPL 41,705) × 0.9032 | **₹1,08,387** | ✓ |
| PF | BASIC 43,355 → capped at 15,000 × 12% | ₹1,800 (EPF 550 + EPS 1,250) | ✓ |
| PT | above ₹21,000 | ₹208 | ✓ |
| Other earnings | Canteen 800 + Petrol 1,000 + Petrol claim 332 + Heat 452 + Wash 181 + Education 903 (Heat, Wash, Education × 0.9032; **no attendance bonus because of LOP**) | **₹3,668** | ✓ |
| Health insurance | 1,08,387 × 0.75% | ₹813 | ✓ |
| Other deductions | flat 3,150 + health 813 + LIC 1,500 | ₹5,463 | ✓ |
| **Net** | 1,08,387 + 3,668 − 1,800 − 208 − 5,463 | **₹1,04,584** | ✓ |
| TDS | projected yearly income ≈ ₹8.4 L, below the ₹12 L rebate | ₹0 | ✓ |

**What the reports show:**
- **Salary Statement:** pay days 28, LOP 3, actual gross 1,08,387, net 1,04,584.
- **Payroll Detail:** paid 28 / 3 LOP; attendance now the same.

### Scenario 3 — Half-day absences: unpaid, but not counted as LOP
**109 (DEMO009) Karthik Pillai · October · salary ₹50,500**

| Item | How | Value | Stored |
|---|---|---|---|
| Attendance | present 23.5, **absent 1.5**, LOP 1 → 31 − 1.5 − 1 | 28.5 / 31 | ✓ |
| Gross | ₹50,500 × 28.5 / 31 | ₹46,427 | ✓ |
| PF | capped at 15,000 | ₹1,800 | ✓ |
| Other earnings | 1,800 flat + Heat 460 + Wash 184 + Education 919 (no attendance bonus: LOP 1) | ₹3,363 | ✓ |
| Other deductions | 3,150 + health 348 + LIC 1,500 + LOM 90 | ₹5,088 | ✓ |
| **Net** | 46,427 + 3,363 − 1,800 − 208 − 5,088 | **₹42,694** | ✓ |

**Report note:** the Salary Statement shows **LOP 1** and pay days 28.5. The 1.5 absent days are unpaid too, but no report labels them as LOP.

### Scenario 4 — 4 absent days, LOP shows 0
**102 (DEMO002) Priya Raman · August · salary ₹33,000**

| Item | How | Value | Stored |
|---|---|---|---|
| Attendance | present 22, 3 missing-punch days and 2 half-days → **absent 4**, LOP 0 → 31 − 4 − 0 | 27 / 31 | ✓ |
| Gross | ₹33,000 × 27 / 31 | ₹28,742 | ✓ |
| PF wage | BASIC 13,200 × 0.8710 = 11,497 (below ceiling) | | |
| PF employee | 11,497 × 12% | **₹1,380** (EPF 422 + EPS 958) | ✓ |
| PT | gross ₹28,742 is in the ₹208 slab, **but PT was switched off on the August run** | **₹0** | ✓ (T10) |
| Other earnings | 1,800 + Heat 435 + Wash 174 + Education 871 | ₹3,280 | ✓ |
| Other deductions | flat rates **2,150** (the November rates didn't exist when August was calculated on 30 Oct) + health 216 + LIC 1,500 + LOM 118 | ₹3,984 | ✓ |
| **Net** | 28,742 + 3,280 − 1,380 − 3,984 | **₹26,658** | ✓ |

**Report note:** Salary Statement and Payroll Detail show **LOP 0, pay days 27**, so the 4 unpaid days are invisible as LOP.

### Scenario 5 — Low wage: ESI applies, PF below ceiling, no PT
**DEMO024 Rajesh Reddy · October · salary ₹28,000 → ₹18,000 from 01-10-2026**

| Item | How | Value | Stored |
|---|---|---|---|
| Attendance | 31 − 0.5 − 1 | 29.5 / 31 | ✓ |
| Gross | ₹18,000 × 0.9516 | ₹17,129 | ✓ |
| PF | BASIC 7,200 × 0.9516 = 6,852 × 12% | **₹822** (EPF 251 + EPS 571) | ✓ |
| ESI | salary 18,000 ≤ 21,000 → 17,129 × 0.75% = 128.47 | **₹128** employee | ✓ |
| ESI employer | 17,129 × 3.25% = 556.69 | ₹557 | ✓ |
| PT | gross 17,129 ≤ 21,000 | ₹0 | ✓ |
| Other earnings | 1,800 + Heat 476 + Wash 190 + Education 952 | ₹3,418 | ✓ |
| Other deductions | 3,150 + health 128 + LIC 1,500 + LOM 60 | ₹4,838 | ✓ |
| **Net** | 17,129 + 3,418 − 822 − 128 − 4,838 | **₹14,759** | ✓ |

**What the reports show:**
- **PF register:** employee 822, employer 822.
- **ESI register:** employee 128, employer 557.
- **PF and ESI warnings:** DEMO024 is listed as missing a UAN and an ESIC IP number, so they are **not in the ECR or MC file**.

**Rule notes:**
- ESIC rounds **up**, so the employee share would be ₹129.
- ESI is worked out on gross only; allowances are left out (T7).

### Scenario 6 — Overtime + ESI
**DEMO026 Nandini Krishnan · October · salary ₹15,000**

| Item | How | Value | Stored |
|---|---|---|---|
| Attendance | 31 − 0.5 − 2 | 28.5 / 31 | ✓ |
| Gross | ₹15,000 × 0.9194 | ₹13,790 | ✓ |
| **OT** | 13 Oct: 91 approved minutes = 1.517 h × hourly rate (15,000 ÷ 31 ÷ 8 = ₹60.48) × 1.5 | **₹138** | ✓ |
| PF | 5,516 × 12% | ₹662 | ✓ |
| ESI | 13,790 × 0.75% / 3.25% (OT not included) | ₹103 / ₹448 | ✓ |
| Other earnings | 1,800 + Heat 460 + Wash 184 + Education 919 + **OT 138** | ₹3,501 | ✓ |
| Other deductions | 3,150 + health 103 + LIC 1,500 + LOM 29 | ₹4,782 | ✓ |
| **Net** | 13,790 + 3,501 − 662 − 103 − 4,782 | **₹11,744** | ✓ |

**What the reports show:**
- **Overtime report:** 1.52 h paid, ₹138.
- **OT & Other Incentive:** OT ₹138.
- **ATM List:** ₹138, which is **also inside net pay** (F6).

### Scenario 7 — Overtime + night allowance
**DEMO027 Ashwin Varma · October · salary ₹32,000 · night shift**

| Item | How | Value | Stored |
|---|---|---|---|
| Gross | ₹32,000 × 29 / 31 | ₹29,935 | ✓ |
| **OT** | 5 Oct: 2 h × (32,000 ÷ 31 ÷ 8 = ₹129.03) × 1.5 | **₹387** | ✓ |
| **Night allowance** | 24 night-shift days present × ₹200 | **₹4,800** | ✓ (in total) |
| Other earnings | 1,800 + Heat 468 + Wash 187 + Education 935 + OT 387 + night 4,800 | **₹8,577** | ✓ |
| PF | 11,974 × 12% | ₹1,437 | ✓ |
| PT | above ₹21,000 | ₹208 | ✓ |
| Other deductions | 3,150 + health 225 + LIC 1,500 + LOM 36 | ₹4,911 | ✓ |
| **Net** | 29,935 + 8,577 − 1,437 − 208 − 4,911 | **₹31,956** | ✓ |

**Finding:** the ₹4,800 night allowance is paid, but **no "NIGHT_ALLOWANCE" salary component exists in Masters**. So it isn't itemised: the payslip shows it only inside "other", and the GL shows "Other earnings — not itemised".

### Scenario 8 — Late-coming deduction (LOM)
**115 (DEMO015) Meena Raman · October · salary ₹35,500**

| Item | How | Value | Stored |
|---|---|---|---|
| Late / early-out | 152 min late + 103 min early in the month, less 10 min daily grace | ≈ 185 chargeable min | |
| Per-minute rate | gross 33,782 ÷ 31 ÷ 8 ÷ 60 | ₹2.27 | |
| **LOM** | 185 × 2.27 | **₹420** | ✓ |
| Other deductions | 3,150 + health 253 + LIC 1,500 + **LOM 420** | ₹5,323 | ✓ |
| **Net** | 33,782 + 3,418 − 1,622 − 208 − 5,323 | **₹30,047** | ✓ |

### Scenario 9 — Attendance bonus for a month with a half-day absence
**116 (DEMO016) Prakash Pillai · October · salary ₹38,000**

| Item | How | Value | Stored |
|---|---|---|---|
| Attendance | absent 0.5, **LOP 0** → 30.5 / 31 = 98.4% (≥ 95%) | qualifies | |
| **Attendance bonus** | ₹500 × 30.5 / 31 | **₹492** | ✓ |
| PF wage | BASIC 15,200 × 0.9839 = 14,955 (just under the ceiling) | ₹1,795 | ✓ |
| **Net** | 37,387 + 3,965 − 1,795 − 208 − 4,983 | **₹34,366** | ✓ |

The bonus needs 0 LOP, not 0 absence, so a half-day absence still earns a pro-rated bonus. Compare scenario 3: DEMO009 had 1 LOP day and got no bonus.

### Scenario 10 — LWF month (June)
**101 (DEMO001) Arun Kumar · June · salary ₹30,500**

| Item | How | Value | Stored |
|---|---|---|---|
| Gross | full month | ₹30,500 | ✓ |
| PF | BASIC 12,200 × 12% | ₹1,464 | ✓ |
| **LWF** | half-yearly rate, June is its month | **₹12** | ✓ |
| Other deductions | 3,150 + health 229 + LIC 1,500 + LOM 191 + LWF 12 | ₹5,082 | ✓ |
| **Net** | 30,500 + 4,000 − 1,464 − 208 − 5,082 | **₹27,746** | ✓ |

**What the reports show:** LWF register June: ₹12 employee share. The employer share is never calculated (T13).

### Scenario 11 — Paid days differ from attendance
**114 (DEMO014) Senthil Kumar · September · salary ₹33,000**

| Item | Paid by payroll (7 Oct) | Attendance now |
|---|---|---|
| Working / payable days | **26 / 23.5**, LOP 2 | **30 / 28.5**, LOP 0 |
| Gross | 33,000 × 23.5 / 26 = **₹29,827** | would be 33,000 × 28.5 / 30 = ₹31,350 |
| PF | ₹1,800 | |
| Allowances, LIC, health, flat rates | **none**: September was calculated before those masters were set up | |
| **Net paid** | **₹27,812** | |

- **What the reports show now:** Salary Statement 23.5 days; Payroll Detail paid 23.5 ⚠ (attendance now 28.5); Exceptions **PAID_DAYS_MISMATCH**.
- **Meaning:** attendance changed after the month was paid, and nothing paid the 5-day difference.

### Scenario 12 — HOLD: deductions above 60% of gross
**DEMO025 Vikram Shetty · November (not approved yet) · salary ₹16,500**

| Item | How | Value |
|---|---|---|
| Attendance | 10 present, LOP 20 | 10 / 30 |
| Gross | 16,500 × 10 / 30 | ₹5,500 |
| Other earnings | **flat 1,800 (not cut for LOP)** + Heat 167 + Wash 67 + Education 333 | ₹2,367 |
| PF / ESI | 2,200 × 12% / 5,500 × 0.75% | ₹264 / ₹41 |
| Other deductions | **flat 3,150 + LIC 1,500 (not cut for LOP)** + health 41 | ₹4,691 |
| Net | 5,500 + 2,367 − 264 − 41 − 4,691 | ₹2,871 |
| **Result** | deductions = 90.8% of gross > 60% limit → **HOLD** | |

**What the reports show:** Salary Statement shows the row as 0 with the remark "Total deductions 90.8% exceed max 60%". Bank letter: not included. Exceptions: HOLD.

### Scenario 13 — HOLD: no attendance
**112 (DEMO012) Kavitha Menon · November.** There is no attendance summary, so payroll puts the line on HOLD and pays **₹0**. Every value is zero. The reports show it the same way, with the remark "No attendance record for this period".

### Scenario 14 — Left mid-month
**DEMO029 Harish Chandran · left on 22-10-2026.** No attendance summary and **no October salary line**: 22 days of work are unpaid in payroll. They would have to come through Full & Final. Exceptions shows **LEAVER_NOT_PAID**.

---

## 4. What these scenarios prove

**✓ Calculated correctly** (matches the Masters rules in every scenario):
- gross proration
- PF (ceiling, EPS split)
- ESI (ceiling, rates)
- PT slab
- OT
- attendance bonus
- health insurance
- LOM
- LWF
- net pay

**✗ Problems the scenarios expose:**
1. **FIXED in code 2026-11-14:** payroll now uses only deduction rates in
   force during the payroll month (`src/lib/payrollCalculation.ts`; the Salary
   tab preview uses rates in force today). The fix was proven by recalculating
   October on a backup: all 27 lines went from flat ₹3,150 to ₹2,150 and net
   rose by ₹1,000 each. October was then restored, so **the posted October
   still carries the wrong ₹27,000** until it is re-run.
   **The original finding: deduction rates that start 6 Nov were taken in October.** October was recalculated on 13 Nov, and payroll ignores a rate's start date, so the October rows carry Food ₹500 + "gfd" ₹500 = **₹1,000 per employee (₹27,000 in total)** that should not apply until November. Compare scenario 4: August, calculated earlier, has only ₹2,150 of flat rates.
2. **Flat amounts aren't cut for LOP**: Canteen/Petrol ₹1,800, flat rates ₹3,150 and LIC ₹1,500. Someone who works 10 days (scenario 12) loses most of the pay to deductions and is put on hold.
3. **Absent days are unpaid but not labelled LOP** (scenarios 3 and 4). Reports show LOP lower than the days actually not paid.
4. **The night allowance (₹4,800) is paid without its own salary component** (scenario 7), so the payslip and GL can't show it by name.
5. **PT was not deducted in August or September** (scenario 4), although gross was in the ₹208 slab.
6. **The leaver's last month is not paid** (scenario 14), and **attendance changed after payment** isn't settled (scenario 11).
7. **ESI rounds to the nearest rupee** (ESIC rounds up), and allowances are left out of the ESI base (scenario 5).
8. **FIXED in code 2026-11-14: per-employee deduction exclusions and overrides
   are now applied by payroll** (they were ignored). Shown on an October test
   recalculation: DEMO028's excluded Advance Recovery and DEMO013's excluded
   LIC are no longer deducted. The posted October is unchanged until it is
   re-run.
