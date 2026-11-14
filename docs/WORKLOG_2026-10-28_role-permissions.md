# Worklog — 2026-10-28 (Role permissions: audit, Role Permissions page)

## Summary

* **Audit (read-only):** the Employee, Company Admin, HR Admin and HR Viewer roles and their sidebar menus are not strictly enforced. Findings are below; no grants were changed.
* **Built:** Administration › User & Access › **Role Permissions** (`/admin/role-permissions`). It is a read-only page listing every sidebar module and page. For each role it shows whether a page appears in the menu and which permission codes the role holds there.
* **Commit:** `4bbae08e` on `main`, now on `origin/main` (pushed together with later work). Not on `ace`.
* **Not done yet:** no grant has been cut down, no HR Manager role exists, and no page or API enforcement has changed. Those wait for Suresh's decisions (see "Next").

## Audit findings (dev DB, company 1, 2026-10-28)

| Role | Users | Grants |
|---|---|---|
| Company Admin (`company-admin`) | 2 | 93 |
| HR Admin (`hr-admin`) | 1 | 93 |
| HR Viewer (`hr-viewer`) | 0 | 33 |
| TeamLead | 1 | 0 |
| Employee (`EMP`) | 39 | 0 |
| Security / Security Lead | 0 | 4 each |

1. **HR Viewer is not read-only.**
   * It holds `payroll.processing.manage`, which unlocks 26 write endpoints: loan approve/reject/disburse, F&F approve and mark-paid, TDS declaration approve/reject, manual arrears, leave-encashment decisions, and payroll run calculate.
   * It also holds `platform.workflow.act`.
   * The seed list (`HR_VIEWER_CODES` in `bootstrap-admin/route.ts`) has neither. The DB has drifted from the seed.
2. **HR Admin = Company Admin.** Both hold the same 93 grants, including `admin.users.edit` and `admin.roles.edit`. The seed says HR Admin has "no user/role administration". Because of this, HR Admin lands on Admin Overview, not HR Overview: the home page sends any role holding an `admin.*` grant to Admin Overview.
3. **No HR Manager role exists.**
4. **The sidebar and `proxy.ts` gate by permission module only, not by action.**
   * View and Edit grants show the same menus and open the same pages.
   * Only about 20 of 400 pages hide Add/Edit/Approve buttons by permission (mostly Masters). Elsewhere the server returns 403 after the click.
5. **`requiredRole` / `hiddenForRole` menu items are hidden in the sidebar only.** `proxy.ts` has no matching rule, so the page shell opens by URL.
6. **Performance, Learning, Approval Center and Dashboard** are open to every HR-side login.
7. **What works:** the Employee role (no grants) gets self-service only, blocked from HR pages by `proxy.ts`. Grants are re-read on every API request.

## Branch comparison (`main` vs `ace`)

* The two branches split on 2026-10-23 (`085f745`).
* **Only on `ace`:**
  * Unit-scoped data access on about 35 Workforce APIs (`visibleEmployeeWhere` / `canSeeEmployee`, `e31afae`).
  * The ACE import scripts.
  * On the ACE DB, `hr-viewer` is renamed **Plant HR** and given edit/approve grants.
* **Only on `main` at the time:** the Employee Master export as a filled bulk-upload template.
* **How the two ideas relate:** `ace` controls *which employees' data* a person sees (row scope). The permission matrix controls *which pages and actions* a role gets. They are complementary.
* **Conflict to watch:** making HR Viewer read-only would break ACE's Plant HR. Plant HR should become its own role, and grant changes stay per-DB SQL, never seed code.
* **Overlap:** none of the files this page touches differ on `ace`, so merging `main` into `ace` should not conflict on them. The later enforcement step would touch Workforce routes that `ace` rewrote.

## Role Permissions page

* **Layout:**
  * Left: the role list, with each role's grant count ("ESS" when a role has none).
  * Right: every sidebar module with an arrow and an Expand all button.
  * Page rows are grouped like the sidebar. Combined tab links are listed page by page ("tab in Departments").
* **Menu column:** `Shown`, `Hidden`, `If manager`, `If interviewer`, `If approver`, or `On hold`.
  * Computed with the sidebar's own rules, so the page cannot drift from the rail.
  * Masters › Approval Chain Live/Hold is applied the same way the sidebar applies it.
* **View / Create / Edit / Delete / Approve / Other columns:**
  * Each page's permission area is matched from its path (`pageAreas.ts`); Masters pages use the Masters API group table.
  * A tick means granted, a cross means not granted, a dash means the page has no such action.
  * **Menu only** means no permission code guards the page today. That covers 99 pages: Recruitment, Performance, Learning, self-service, most of the Approval Center, and others.
* **Read-only:** it reports today's grants. Grants are still changed on Roles.
* **Code moved, behaviour unchanged:**
  * `components/layout/navAccess.ts`: the rail's visibility rules (`navigationFor`, `canSeeLeaf`, `MODULE_PERMISSIONS`), moved out of `Sidebar.tsx`.
  * `lib/masterGroups.ts`: the Masters API group table. `rbac-masters.ts` re-exports `MASTER_GROUPS` / `MasterGroup`.
  * `lib/dashboardRoleMatch.ts`: `looksLikeReportingManager`. `dashboardRole.ts` re-exports it.
* **Uses existing APIs only:** `/api/admin/roles`, `/api/admin/permissions`, `/api/admin/roles/[id]/permissions`, `/api/auth/me`, `/api/masters/approval-chain/status`. No API, schema or grant changes.

## Pull and merge (same day)

* Pulled 4 commits into `main` (to `536b0947`) with the page uncommitted: stashed, fast-forwarded, popped.
* Resolved two conflicts by hand, carrying upstream's changes into the moved code:
  * The new `/api/masters/reporting-structure` → `org` entry went into `masterGroups.ts`.
  * The new "admins don't get the personal My Dashboard" rule went into `navAccess.ts`.
* Upstream's tabbed menu links (`NavLeaf.tabs`, `leafHrefs`) merged cleanly. The page was extended to list tab pages.
* The pre-pull stash (`role-permissions page (before pull 2026-10-28)`) is still kept and can be dropped.

## Verification

* ESLint and `tsc` clean on every changed file. The full `tsc` run shows pre-existing errors elsewhere, from a stale generated Prisma client.
* **Browser check, logged in as Company Admin on `localhost:3000`:**
  * Every non-tab page the page marks Shown is in the real sidebar, and every sidebar link is listed.
  * Differences are only the expected per-person states: Team Assessment and Team Incentive show `If manager`, My Interviews shows `If interviewer`, and Shift Change Request shows `On hold` (its flow is on Hold).
  * 55 tab pages sit inside combined links.
* HR Viewer and Employee render as expected. HR Viewer shows Payroll, Compliance, Reports and Recruitment all in its menu.
* Dark mode checked via computed colours.
* **Mistake during the check:** a script that clicked every sidebar button also clicked **Sign out** and logged the user out. No data changed. Later checks skip that button.

## Next (waiting on Suresh)

1. **HR Viewer:** remove `payroll.processing.manage` (and decide on `platform.workflow.act`) with a per-DB SQL delta, not the seed.
2. **HR Admin:** decide whether it keeps user/role administration. The seed says no; the DB says yes.
3. **HR Manager:** create the role. Proposed default: HR Admin minus Administration, with approvals.
4. **Plant HR:** make it its own role so HR Viewer can be read-only without breaking ACE.
5. **Then enforce:** gate pages by action, not just module; hide Add/Edit/Approve buttons for view-only roles; give the "Menu only" modules permission codes; add `requiredRole` pages to `proxy.ts`.
6. Optionally make the page editable once the cut-down list is agreed.

## Noted, not fixed

* The comp-off API checks `workforce.attendance.manage`, which is not in the permission catalog, so only a superadmin passes that check.
* Masters › Approval Chain's API is not in the Masters group table, so `checkMasterPermission` lets any login through. Reporting Structure was fixed upstream the same day.
* Login failed several times with Prisma connection-pool timeouts (limit 20).
* The `app-sync` biometric job keeps failing because device `192.168.1.162:8080` is unreachable.
