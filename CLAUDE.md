@AGENTS.md

## Current scope: UI redesign (set 2026-09-25, updated 2026-09-25)

The active goal is a UI redesign of the HR Admin pages. Masters (72 pages)
is complete — see [docs/UI_REDESIGN_MASTERS.md](docs/UI_REDESIGN_MASTERS.md)
for what the shared components gained and the rules for a new page.
Employees is complete (profile page Batches A–E, plus the Activity/
Confirmation/Exit Form pages, list, wizard, and bulk upload). The module
**Workforce** is complete (all 16 pages, Batches A–G —
[docs/WORKFORCE_INVENTORY_2026-09-25.md](docs/WORKFORCE_INVENTORY_2026-09-25.md)).
**Payroll** is complete (all 18 existing pages, Batches P-A–P-D —
[docs/PAYROLL_INVENTORY_2026-09-26.md](docs/PAYROLL_INVENTORY_2026-09-26.md)).
All originally-planned HR Admin modules are now done, and **Approvals**
is complete too (all 18 pages, Batches Q-A–Q-B —
[docs/APPROVALS_INVENTORY_2026-09-26.md](docs/APPROVALS_INVENTORY_2026-09-26.md)).
**Reports** is complete too (all 18 real pages, Batches R-A–R-D —
[docs/REPORTS_INVENTORY_2026-09-26.md](docs/REPORTS_INVENTORY_2026-09-26.md)).
**ESS** is complete too (all 22 pages, Batches E-A–E-D —
[docs/ESS_INVENTORY_2026-09-26.md](docs/ESS_INVENTORY_2026-09-26.md)).
A follow-on pass swept the remaining surface — **Learning** (~30 pages,
batches X-A–X-E), **Dashboard** analytics (9), **Recruitment** (6),
**Admin** (6), **Performance** (4), **Visitor** (3), and misc
(`portal`, `documents/types`, `superadmin/companies`, `[...slug]`) —
plus a residual token sweep over early-pass Masters/Employees/Workforce
files. **Every `page.tsx` in `src/app` is now on the shared design
system; zero legacy tokens and zero native confirm/prompt/alert
remain app-wide.**

**Post-redesign state (2026-09-28, see docs/WORKLOG_2026-09-28.md):**
`origin/main`'s 26 feature commits were merged into the redesign — the
design-system UI stayed the visual base, incoming logic was spliced in
and retokened. New shared components since: `MultiSelect`, `Checkbox`,
`useModuleStats`/`StatusPillTabs`/`ModuleKpiRow` (incoming),
`OrgChartCanvas`, `SingleConfigPage`; `DataTable` gained `onRowClick` and
id-less rows (`rowKey` required there), `SectionCard.title` accepts
`ReactNode`. 61 nav leaves are still unbuilt — inventoried in
docs/MISSING_PAGES_2026-09-28.md; all render the `[...slug]` placeholder.
Known env-dependent test noise: `.claude/worktrees/` stale worktree, 2
double-machine tests asserting dev-DB state.

- Only change visual/UI code: layout, styling, components, spacing, tables, forms, icons, empty/loading states.
- Don't touch API routes, database, Prisma schema, RBAC/permissions, auth, scripts, migrations, or git history unless the user asks.
- **One narrow exception**, for the module currently being redesigned only:
  a `GET` list endpoint may gain `sortBy` / `sortDir` and filter query
  parameters, so a large table (Employees, Attendance, Payroll — too many
  rows to load in one fetch and sort client-side, unlike Masters) can get
  real server-side sort/filter instead of staying search-only.
  - Sort fields must come from a fixed per-endpoint allowlist — never pass
    a client-supplied field straight into `orderBy`/`ORDER BY`.
  - No schema changes, no changes to write endpoints (`POST`/`PATCH`/`DELETE`).
  - Default behavior is unchanged when the new parameters are absent —
    existing callers of the endpoint are unaffected.
  - Still ask before touching anything else in the route (auth, other
    query params, response shape).
- Don't work on modules outside the current one unless the user asks.
- If you find a non-UI problem while working, write it in one line under "Noted, not fixed" at the end of your reply, and keep going with the UI work — don't fix it, don't investigate further, don't file it as a background task unless asked.
- Ask before doing anything outside this scope.
- Never disable the sandbox for a command without asking first, even if a previous command in this scope was pre-approved.
- Never run `git reset --hard`, `git checkout -- <file>`, `git clean`, or `git restore` without asking first — every time, no matter how narrowly scoped the intended fix looks. Before asking, run `git status` and `git stash` (`-u` if untracked files are involved) so nothing currently in the working tree is at risk if the answer is yes. (2026-09-25: `git reset --hard` run to fix one broken commit discarded 37 other files' uncommitted work because this check was skipped — see docs/WORKLOG_2026-09-25.md.)
