# Missing nav pages — inventory (2026-09-28)

Every `NavLeaf` in `src/components/layout/navigation.ts` whose `href` has no
`page.tsx` (direct or via a `[param]` dynamic segment). These routes render
the `[...slug]` "coming soon" placeholder today, so nothing is a hard 404 —
each entry below is a **new-build task**, not a restyle, and most need an API
endpoint that does not exist yet. `ready: true` flags were synced to reality
in the same pass (47 built pages were unflagged).

## Reports — 27

| Group | Hrefs |
|---|---|
| Employee | `/reports/employee/summary`, `/reports/employee/birthday`, `/reports/employee/kyc` |
| Payroll | `/reports/payroll/salary-statement`, `/reports/payroll/bank-statement`, `/reports/payroll/reconciliation`, `/reports/payroll/arrears`, `/reports/payroll/salary-revision`, `/reports/payroll/ot-comparison` |
| Statutory | `/reports/statutory/pf`, `/reports/statutory/esi`, `/reports/statutory/esi-return`, `/reports/statutory/lwf` |
| Finance | `/reports/finance/department-salary`, `/reports/finance/salary-to-bank`, `/reports/finance/unpaid-salary-ot`, `/reports/finance/atm-list`, `/reports/finance/revised-salary`, `/reports/finance/headcount`, `/reports/finance/quarterly-tds`, `/reports/finance/esi-pf-comparison`, `/reports/finance/budget-comparison`, `/reports/finance/project-cost` |
| Business | `/reports/business/attrition`, `/reports/business/increment`, `/reports/business/bonus`, `/reports/business/budget` |

## Payroll — 9

- Outputs: `/payroll/outputs/bank-transfer`, `/payroll/outputs/payslip-bulk`
- Processing: `/payroll/processing/leave-encashment`, `/payroll/processing/professional-tax`
- Statutory: `/payroll/statutory/pf`, `/payroll/statutory/esi`, `/payroll/statutory/lwf`, `/payroll/statutory/professional-tax`, `/payroll/statutory/tds`

## Employees — 6

- Lifecycle actions: `/employees/lifecycle/promotion`, `/employees/lifecycle/transfer`, `/employees/lifecycle/designation-change`, `/employees/lifecycle/increment`
- Separation: `/employees/separation/exit-interview`, `/employees/separation/no-due-form`

## Approvals — 4

- `/approvals/employees/promotion`, `/approvals/employees/transfer`, `/approvals/employees/designation-change`, `/approvals/employees/increment`
  (approval counterparts of the lifecycle actions above — they share one workflow engine)

## Admin — 7

- `/admin/company-profile`, `/admin/branch-configuration`, `/admin/email-configuration`, `/admin/whatsapp-configuration`, `/admin/salary-logic`, `/admin/utility-settings`, `/admin/page-permissions`

## Compliance — 6

- `/compliance/form-15`, `/compliance/form-21`, `/compliance/form-22`, `/compliance/form-25`, `/compliance/form-25b`, `/compliance/form-25c`

## Masters — 1, Workforce — 1

- `/masters/income-tax-slabs`
- `/workforce/overtime/process`

## Suggested priority

1. **Employee lifecycle actions + approvals** (10) — one workflow (Promotion / Transfer / Designation / Increment) powering both the employee-initiation and approval-inbox sides; highest user-visible value.
2. **Payroll statutory + outputs** (9) — statutory registers are usually table-over-API; PF/ESI/PT already have masters (rates/slabs) to draw on.
3. **Reports** (27) — mostly read-only table/report pages over existing data; cheap per page once `/api/reports/*` endpoints exist.
4. **Admin config** (7) — straightforward config CRUD on the existing `SingleConfigPage`/master patterns.
5. **Compliance forms** (6) — format-specific statutory outputs; needs per-form spec.
6. **Masters/Workforce singles** (2) — income-tax slabs (a `SlabPage` exists for similar masters) and OT process screen.

Each page needs an explicit product decision: which API endpoint backs it,
whether it's read-only or workflow-bearing, and which role sees it.
