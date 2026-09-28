# Development plan — post-redesign (2026-09-28)

Goal: turn the 61 placeholder nav leaves
([docs/MISSING_PAGES_2026-09-28.md](MISSING_PAGES_2026-09-28.md)) into real
screens, working outward from highest business value. Backend reality check
first — several engines already exist and only need UI + a list endpoint.

Every phase ships with: design-system UI (no new hand-rolled tables/modals),
integration tests for new endpoints, `tsc` + targeted lint clean, worklog
entry. RBAC per page mirrors the pattern of its module siblings.

---

## Phase 0 — Housekeeping (½ day, unblock clean runs)

1. `git worktree remove .claude/worktrees/vibrant-roentgen-cc8ede` — stale
   worktree doubles vitest time and injects old-code failures.
2. Rebaseline the 2 `double-machine-payroll` tests that assert dev-DB state
   (baseline on HOLD; "2026-08 LOCKED" vs APPROVED) — either reseed the
   fixture expectation or mark them environment-dependent.
3. `npm audit` pass — flagged issues at install were never reviewed.
4. Manual smoke: `/ess/profile` (EMP login) + `/profile` (admin login) —
   tests cover the API, not the rendered page.

## Phase 1 — Employee lifecycle actions + approvals (10 pages)

Highest value: one workflow powers both sides. Backend partially exists:
`POST /api/employees/[id]/lifecycle/job-change` + `transition` already mutate
job records; what may be missing is a **pending-requests list** for the
approval inboxes (verify `ApprovalChainConfig`/a request model first).

- `/employees/lifecycle/{promotion,transfer,designation-change,increment}` —
  initiation/list screens on the employee directory (like exit-form).
- `/approvals/employees/{promotion,transfer,designation-change,increment}` —
  approval queues on the shared approval-page pattern
  (StatusPillTabs + DataTable + ConfirmDialog w/ reason).
- If no request model exists: one `LifecycleRequest` table + list/decide
  endpoints feeds all four pairs — single backend, eight pages.

## Phase 2 — Payroll statutory + outputs (9 pages)

- Statutory registers: `/payroll/statutory/{pf,esi,lwf,professional-tax,tds}`
  — table-over-API + export; PF/ESI rate masters already exist.
- Outputs: `/payroll/outputs/bank-transfer`, `/payroll/outputs/payslip-bulk`
  — payslip-pdf + archive endpoints exist; bank-file pattern exists in F&F.
- Processing: `/payroll/processing/leave-encashment` (API exists!),
  `/payroll/processing/professional-tax`.

## Phase 3 — Reports (27 pages)

Cheapest per page once the shell exists. First build a **ReportShell**
component (filters row + DataTable + export/downloadUrl, matching the
pattern the 18 existing report pages already use), then map each missing
page to an API:

- `/api/reports/*` already covers: headcount, leave, attendance-summary,
  payroll-summary/detail/export, fnf, ot, professional-tax, exceptions —
  reuse where it lines up.
- Net-new endpoints needed for: employee summary/birthday/kyc, statutory
  PF/ESI/LWF/ESI-return, finance (department-salary, salary-to-bank,
  quarterly-tds…), business (attrition, increment, bonus, budget).
- Batch by group (employee → payroll → statutory → finance → business) so
  each group's filter/export conventions settle once.

## Phase 4 — Admin configuration (7 pages)

`/admin/{company-profile,branch-configuration,email-configuration,
whatsapp-configuration,salary-logic,utility-settings,page-permissions}` —
config CRUD on the `SingleConfigPage`/master patterns; mostly additive
`admin.*` routes with the existing permission codes.

## Phase 5 — Compliance + singles (8 pages)

- `/compliance/form-{15,21,22,25,25b,25c}` — statutory form outputs; needs a
  per-form spec before building (formats are legally prescribed).
- `/masters/income-tax-slabs` — `SlabPage` pattern fits.
- `/workforce/overtime/process` — OT processing screen over the existing
  OT-request model.

## Phase 6 — Polish (ongoing, last)

- `ess/team`, `ess/team/[id]`, `approvals/workforce/leave-conflicts` —
  retokened but still hand-rolled markup; bring onto shared components.
- `GNR_STATUSES` unused export + remaining `set-state-in-effect` lints.

## Risks / decisions needed before building

- **Lifecycle requests**: does a pending-request model exist for employee
  changes, or is `job-change` immediate-apply? Determins whether Phase 1 is
  pure UI or UI + a small schema addition.
- **Report specs**: finance/business reports need field lists — grab the
  column definitions from the BRD before writing endpoints.
- **Compliance forms**: legally prescribed formats; need template samples.
- **Teammate coordination**: they must merge `origin/main` (now contains the
  full redesign + merge) before touching shared files again.
