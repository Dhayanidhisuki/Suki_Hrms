# Report period filter (Monthly / Weekly / Day): plan, 2026-11-16

Status: **confirmed by Suresh and built 2026-11-16** (uncommitted). Defaults
accepted: Mon–Sun week, read-only label on FY / snapshot pages, date range added
to `api/visitor/audit`.

## What was built

- `src/lib/reportPeriod.ts` — shared date maths + `parseReportPeriod()` for routes.
- `src/hooks/useReportPeriod.ts` — page state (remembered per page per tab).
- `src/components/ui/PeriodFilter.tsx` — `PeriodFilter`, `PeriodBadge`,
  `MonthlyRunPeriod` (run-picker pages), `MonthlyAmountsNote` (mixed pages).
- Range support (`?period=week|day&from=&to=`, max 31 days, 400 on bad input,
  unchanged without it) in: attendance/statement, ot-justification,
  ot-comparison, comp-off, leave-summary, overtime, exceptions,
  payroll/double-machine, payroll/ot, visitor/audit; attendance-summary range
  CSV now works too. Mixed routes return `period.amountsMonthly: true` and skip
  the monthly summary / payroll run for a range.
- Pages: 13 day-level pages carry the full control; 33 monthly pages carry it
  locked to Monthly (run pages show the run's month read-only); 17 FY /
  half-year / snapshot pages carry a read-only `PeriodBadge`.
- Shared components gained props: `GatePassList` / `GNRList`
  (`periodFilter`, `periodBadge`), `OtComparisonTab` (`period`, compares with
  the previous month / week / day), `SalaryRevisionReportPage` (`periodBadge`).
- A week that straddles two months uses the month it starts in for any
  month-based lookup (e.g. Exceptions' leaver check).

Pages in scope: 55 report pages under `src/app/reports/**` (59 files, minus the
hub `reports/page.tsx` and 3 that only redirect: `finance/headcount`,
`payroll/bank-statement`, `payroll/ot-comparison`), plus the hub and the 7
pages under `src/app/payroll/outputs/**`: 63 pages in all.

## 1. Which pages can filter by week or day

### A. Day-level: Monthly, Weekly and Day all work (13 pages)

Each row in the source table has its own date, so a week or a single day gives
real rows.

| Page | Source | API today | API work needed |
|---|---|---|---|
| reports/attendance-summary | DailyAttendance | `from`/`to` already supported | page only |
| attendance/statement | DailyAttendance | year/month | add range |
| attendance/ot-justification (+ OT comparison tab) | DailyAttendance + leave | year/month | add range (both routes) |
| attendance/comp-off | CompOff txns/requests + DailyAttendance | year/month | add range (balance stays "as of today") |
| attendance/leave-summary | LeaveApplication (days in range) | year/month | add range (balances stay per year) |
| visitor/visitor-register | gate passes | `dateFrom`/`dateTo` already supported | page only |
| visitor/gnr-register | GNR | `dateFrom`/`dateTo` already supported | page only |
| visitor/gate-audit | visitor audit log | none | add range (route is `api/visitor/audit`, **outside `api/reports`, needs your OK**) |
| payroll/full-and-final | settlement date | `from`/`to` already supported | page only (replace its two date boxes) |
| attendance/overtime | DailyAttendance OT hrs | year/month | **mixed**: hours by range; ₹ amount columns are monthly |
| exceptions | missing punch, leave, exits, payroll lines | year/month | **mixed**: punch/leave/exit by range; payroll exceptions monthly |
| payroll/double-machine | DoubleMachineEntry | year/month | **mixed**: entries by range; incentive ₹ monthly |
| payroll/ot (OT register) | DailyAttendance + payroll | year/month | **mixed**: daily breakdown by range; paid totals monthly |

"Mixed" pages: in Weekly/Day mode they show the day rows and hide the monthly
₹ columns, with a one-line note "Amounts are paid monthly. Switch to Monthly to
see them."

### B. Monthly-only: payroll run / statutory (33 pages)

These come from a payroll run, so there is no weekly or daily number.

- Reports by month: payroll-summary, payroll/detail, payroll/salary-statement,
  payroll/payslip, payroll/performance-incentive, payroll/ot-other-incentive,
  payroll/reconciliation, finance/salary-comparison, payroll/arrears
- Reports by payroll run: payroll/pt-slab, payroll/bank-letters,
  finance/atm-list, finance/budget-comparison, finance/department-salary,
  finance/project-cost, finance/salary-jv, finance/cost-centre,
  finance/general-ledger, finance/salary-overhead, finance/salary-to-bank,
  finance/unpaid-salary-ot, statutory/pf, statutory/esi, statutory/esi-return,
  statutory/lwf
- Payroll outputs (all by run): summary, reconciliation, payslip, payslip-bulk,
  bank-file, bank-mail, bank-transfer
- Hub: reports/page.tsx (shows the latest final run)

### C. Longer period: financial year / half-year / month range (10 pages)

business/attrition, business/budget, business/bonus, finance/comparison-statement,
finance/tds-24q, finance/quarterly-tds, finance/esi-pf-comparison, headcount
(all FY), statutory/professional-tax (half-year), business/increment (month range).

### D. No period: snapshot or cycle (7 pages)

employee/birthday, employee/kyc, employee/summary (current master data),
performance/goal-coverage (appraisal cycle), payroll/salary-revision,
finance/revised-salary (revision list), visitor/current-inside (live "who is
inside now").

## 2. The shared control

`src/components/ui/PeriodFilter.tsx`, exported from `@/components/ui`, built
from existing pieces (`StatusPillTabs`, `SearchableSelect`, `DateInput`, design
tokens only). It sits in the `PageHeader` `actions` slot where the month/year
selects are now.

```
[ Monthly | Weekly | Day ]   ‹  November 2026  ›          (Monthly)
[ Monthly | Weekly | Day ]   ‹  Mon 9 – Sun 15 Nov 2026  ›  (Weekly)
[ Monthly | Weekly | Day ]   ‹  Mon 16 Nov 2026  ›          (Day)
```

- Monthly: month select + year (same as today). Weekly: pick any date and it
  snaps to the Mon–Sun week. Day: date picker. ‹ › step one month, week or day.
- Props: `value`, `onChange`, `modes` (default all three), `monthlyNote`.
- The choice is remembered per page (`usePersistedState`, as the month is today).

### Query params

| Mode | Sent to the API |
|---|---|
| Monthly | `year=2026&month=11` (unchanged, so current callers and exports keep working) |
| Weekly | `period=week&from=2026-11-09&to=2026-11-15` |
| Day | `period=day&from=2026-11-16&to=2026-11-16` |

One server helper, `src/lib/reportPeriod.ts` → `parseReportPeriod(searchParams)`,
returns `{ mode, start, endExclusive, year, month, label }`. With no `from`/`to`
it falls back to `year`/`month`, so the default behaviour of every route is
unchanged. Ranges are capped at 31 days; bad dates return 400. Only GET routes
change, no schema or RBAC changes.

### How monthly-only pages say they are monthly

- Group B pages get the same control with Weekly and Day **shown but
  disabled**, with the tooltip "Payroll is processed monthly". Pages that pick a
  payroll run keep their run picker, and the control shows the run's month as
  read-only.
- Groups C and D keep their own FY / half-year / cycle selector and show a
  small read-only badge in the same spot: "Financial year", "Half-year",
  "Current data" or "Live". A Monthly/Weekly/Day switch there would be fake.

## 3. Open questions

1. Is this split right (13 day-level, 33 monthly incl. 7 payroll outputs and the hub, 10 FY, 7 snapshot)?
2. Should a week run Mon–Sun? (Sun–Sat is the other common choice.)
3. Can `api/visitor/audit` (outside `api/reports`) get a date range for Gate Audit?
4. Groups C and D: is a read-only badge OK, or do you want the switch there too?
