# Suki HRMS — Security audit (2026-11-07)

Scope: the `main` checkout at `D:\HRMS` (Next.js 16.3.6 + Prisma 6 + SQL Server), plus the
`ace-biometric-etimetrack` branch's eTimeTrack reader. The review itself was read-only: code
reading, scripted sweeps of all 843 `route.ts` files, and `npm audit`.

## Fix status (updated 2026-11-07, evening)

The user approved fixing everything on both code lines, with these choices:
- idle timeout of 30 minutes;
- "Remember me" removed;
- database changes included.

The fixes are on two branches, **not committed, not pushed, not deployed**:

| Branch | Base | Worktree |
|---|---|---|
| `security-hardening-2026-11-07` | local `main` (60d3a4f0) | `D:\HRMS\.claude\worktrees\security-hardening` |
| `security-hardening-ace-2026-11-07` | `gitlab/ace` (b86f1ba5) | `D:\HRMS\.claude\worktrees\security-hardening-ace` |

The ACE branch received the same security patch, re-applied onto ACE's own code. Twenty files
were merged by hand: they keep ACE's per-user scope checks and add the new checks next to them.
No main-only code is in it, and both branches touch the same 236 files.

**Checks run on both branches:**
- Type-check of all of `src/` is clean.
- 30 security unit tests pass (`npx vitest run -c vitest.security.config.mts`). They cover
  the session rules, password rule, rate limit, upload content check, error masking, field
  encryption, and the **route-coverage guard** that fails when an API route has no auth or
  permission check.
- The changed files pass lint. Two `set-state-in-effect` errors remain, and both already
  exist on `main`.

### Live browser test (main branch, against the `hrmsdemo` database)
Run on a local test server at `localhost:3100`, started from the main security branch with
Next 16.4.5. Background jobs were off and a test-only login key was used. Beforehand, the
user applied `20261105100000_grade_designation_mapping` and `20261107120000_security_hardening`
to `hrmsdemo`. Both are add-only, so the live demo site keeps working.

| Test | Result |
|---|---|
| Not signed in, forged `x-user-id` / `x-role-id` / `x-company-id` / `x-is-superadmin` headers on 5 APIs | All refused (401) |
| Not signed in, opening protected pages | All redirect to login |
| Security headers; `X-Powered-By` | Present; removed |
| Session cookie | `HttpOnly`, `SameSite=Lax`, **no expiry date** (ends with the browser). JavaScript can't read it. |
| Refresh, and a second tab opened while the first is signed in | Stay signed in |
| **Close every tab, then reopen `/employees`** | **Login page; the old session gets 401** |
| Employee typing `/masters/departments` | **Access denied** page |
| Employee: masters, employee list, another employee's KYC, petrol list/approve, benefits overview, Learning budgets, question bank, creating a training programme, recruitment | All refused (403) |
| Employee: own ESS profile, My Trainings | Work (200) |
| Employee: another employee's site visits, shift-change notifications, document status | Empty / 403 / 403 |
| A data-changing request from another website (`Origin: evil.example`) | Refused (403); the same request from the app works |
| 5 wrong passwords | 6th try gets 429; the correct password is also refused while locked; alert logged |
| Admin › Users › **Locked** → **Unlock** | Works; sign-in allowed again |
| Idle 29½ min | "Are you still there?" warning with countdown |
| Idle 30 min | Signed out to the login page with "Your session ended…". *A bug found here was fixed:* the tab's own sign-out broadcast redirected it a second time, so the message was lost. |
| Token taken from a second client, then **Sign Out** in the browser | The second client's token stops working (401) |
| Back button after logout | Login page, not the old screen |
| HR KYC view | Bank number masked (`XXXXXXX0002`) |
| **Regression, company admin:** 18 screens (employees list and profile, masters, leave, attendance, benefits, payroll, reports, admin users/roles, document types, learning, recruitment, approvals, visitor, performance, HR dashboard) | **0 failed API calls, 0 crashes** (about 270 calls) |
| **Regression, employee:** 16 ESS screens (dashboard, profile, leave, attendance, payslip, my trainings, documents, loans, benefits, WFH, on-duty, shift change, holidays, approval history, chat, F&F) | **0 failed API calls, 0 crashes** |
| **Regression, HR admin:** 10 screens (benefits, leave, approvals, employee profile, learning programmes, question bank, recruitment, document types, payroll, reports) | **0 failed API calls, 0 crashes** |

Not covered live:
- **Manager checks:** the demo manager login's password didn't match the one supplied, so they're covered by code and tests only.
- **Cross-company checks:** the demo has a single company.
- **Self-approval:** HR had no pending requests of their own, and no fake ones were created in the demo.
- **ACE:** there is no ACE test database; ACE was checked by type-check and the 30 security tests.

### What changed, by finding

| # | Status | What was done |
|---|---|---|
| H1 | Fixed | **Sessions:** a 30-minute idle token, renewed only on real keyboard, mouse or touch activity, so background polling can't keep a session alive. A warning appears 1 minute before sign-out. 12-hour absolute limit. Browser-session cookie. A per-tab check means closing the tab and reopening the site shows the login page, never the last page. Every request re-checks the user: active, not deleted, same role and company, same password, not signed out. Logout ends the session on every device (`User.sessionVersion`). Signed-in pages are sent with `no-store`, so the Back button after logout shows nothing. "Remember me" removed. Any API reply saying the session ended sends the browser to the login page. |
| M3 / L7 | Fixed | The proxy is now **default-deny** for every page and API except login, password reset, the candidate portal and Access denied. It **strips forged identity headers** (`x-user-id`, `x-role-*`, `x-company-id`, `x-is-superadmin`, `x-employee-id`) from every request. Change-password works. |
| — | Added | An employee typing a URL they may not open, e.g. `/masters/...`, sees an **Access denied** page instead of a silent redirect. |
| H2 / H3 | Fixed | Petrol claims and entries need the Benefits approver permission. The two permission helpers now **refuse** paths they don't know. |
| A4 | Fixed | No self-approval in 49 approve/reject handlers and in the shared approval engine. |
| A1, A2, A5, M4, M6, L10, L11, L12 | Fixed | Managers see only their own team in PMS. Shift-change ROLE stages are checked. The PMS audit trail is limited to HR or the employee's manager. Site visits are limited to the manager's own team. Salary and CTC need the salary permission. Notifications and document completeness are scoped. Chat moderation needs HR (employee-module) permissions. |
| H4 | Fixed | Learning: employees without any HR permission keep only their own screens (My Trainings, assessments, feedback, check-in, trainer/mentor and approver steps). The question bank, budgets, costs, reports and all master edits are HR-only. `x-employee-id` is no longer trusted. "Admin" in a role name alone no longer counts as admin. |
| H5, A3 | Fixed | Any `/api/employees/<id>/…` or `/employees/<id>` request is checked against the caller's company in the proxy. 19 approval routes got company-scoped lookups. |
| H6 | Fixed (DB) | `Candidate.companyId` and `JobPosting.companyId` added and back-filled. All recruitment lists and creates are company-scoped, and records opened by id are checked in the proxy. Legacy rows the migration can't assign stay visible. |
| H8 | Added | New document class **HR only**, set per type in Documents › Types under "Who can see it". The employee and their manager can't see these documents; every view and download is logged. |
| M5 | Fixed (DB) | Bank account numbers and Aadhaar on candidate, ESI and PF records are encrypted at rest, done centrally in the Prisma client so existing screens and reports work unchanged. The HR KYC screen masks the bank number; the full number comes from the audited Reveal action. The candidate duplicate check uses a keyed hash. |
| M1 / M2 / M10 | Fixed | Reset links are built only from `APP_BASE_URL` / `NEXTAUTH_URL`. 5 wrong passwords lock the account for 15 minutes; there is a per-IP limit; reset emails are capped. Admin › Users shows **Locked** with an **Unlock** button. Email bodies (reset links) are never logged in production. |
| L1 / L2 / L4 / L6 / L8 | Fixed | Passwords need at least 10 characters, two character types, and must not be a common password; bcrypt cost raised to 12. Internal and database error text is hidden from responses. Excel/CSV formula injection is blocked. Uploads are checked by content and size. PMS files moved out of `public/` (they were downloadable without login). Candidate portal links must be `https://`. |
| M7 / L3 | Fixed | Security headers (HSTS, frame-ancestors, nosniff, Referrer-Policy, Permissions-Policy, COOP). Cross-site data-changing requests are refused. |
| H7 | Mostly fixed | Next 16.4.5, undici 6.29.1, nodemailer 10.3.1, zod 4.6.7, dompurify 3.4.17, SheetJS 0.20.3 (stored in `vendor/`, because the CI sandbox can't reach cdn.sheetjs.com). Before: 2 critical, 9 high. After: **0 critical**, 3 high and 2 moderate, all in the Prisma CLI's build-time `deepmerge-ts` and in a `uuid` function `exceljs` doesn't call. Accepted for now. |
| Monitoring | Added | A GitLab `test` stage runs the security tests and `npm audit --audit-level=critical` **before** the image build, so a failure means nothing is pushed or deployed. Alert emails (to `SECURITY_ALERT_EMAIL`) go out on an account lockout and on any superadmin sign-in. |
| M8 | Fixed | Removed `gen-token.js`, the `test-*.mjs` scripts with `admin123`, and `scripts/create-company-admin.mjs`, which reset KUN's admin password to `admin123` and shipped in the image. |
| New | Fixed in code | **`backups/` was tracked in git**: employee addresses, mobiles, CTC and net pay, already pushed to all three remotes. It's untracked now and ignored, along with the other client data patterns. |

### Still to do — needs you or IT (no code can fix these)
1. **C1** — give each server its own new `JWT_SECRET`, and check none still uses the leaked
   one. This logs everyone out once.
2. **C2** — Neo Heights:
   - close port 1433 to the internet;
   - replace `sa` with a limited login;
   - rotate the DB password, SMTP password, MS365 secret, JWT secret and encryption key.
3. **M9** — encrypted DB connections with proper certificates, especially ACE's eTimeTrack
   DB on its public IP.
4. **History clean-up** — rewrite git history on all three remotes to remove the old `.env`
   and `backups/`. Rotation (step 1) is what actually protects you; the history rewrite
   removes the copies.
5. **KUN** — check whether the KUN company-admin login still accepts the old default password, and change it
   if so.
6. Move the client files out of the repo folder: `Suki-Increment-*.xlsx`, `employee_summary-*.zip`,
   `kun_shared/`, `db-export-*`, the `divya-*.txt` dumps and the `.env.bak-*` files.

### Before release (per server, in this order)
1. **Database backup.**
2. Apply the migration:
   `node scripts/apply-migration.mjs 20261107120000_security_hardening --apply`.
   This must happen **before** the new build starts, or sign-in fails.
3. Set `APP_BASE_URL` (the site's https address). Optionally set `SECURITY_ALERT_EMAIL`.
4. Grant permissions where needed:
   - HR roles that approve petrol claims need the Benefits approver permission (the Benefit
     Request flow's HR permission, default `workforce.leave.approve`).
   - Roles that read CTC need `employee.salary.view`.
5. Deploy. Tell users they will be signed out once.
6. Encrypt existing rows: run `node scripts/encrypt-sensitive-fields.mjs` (dry run, counts
   only), then the same command with `--apply`.
7. Old PMS files under `public/uploads/pms/` now need a payroll login to download. Moving
   them into private storage is a follow-up.
8. **Deploy demo first.** Run the browser test list there before Suki, KUN or ACE.

### Follow-ups done (second pass, same day)
- **Candidate Aadhaar masked on screen.** The candidate list, detail and 360 views, and the
  ESI/PF statutory forms, show `XXXXXXXX1234`. A form that saves the masked value back leaves
  the stored number unchanged; this is enforced centrally in the encryption layer.
- **"Show full numbers" on the employee KYC tab.** It shows full PAN, Aadhaar and bank
  account through the audited reveal API (needs `employee.kyc.reveal`). One unreadable value
  shows "—" instead of failing the whole reveal. Tested in the browser.
- **Old PMS files.** New script `scripts/move-pms-uploads-private.mjs` (dry run by default,
  `--apply` to move) moves files from `public/uploads/pms/` into private storage and updates
  each row.
- **Script Content-Security-Policy.** Each page gets a fresh nonce from the proxy, with
  `'strict-dynamic'` and workers allowed from the site. The theme script carries the nonce;
  the table print window now prints without an inline script. Tested in the browser: login
  and app pages render with no blocked scripts.

### Known gaps left open (small)
- Rate-limit counters live in server memory: they reset on restart and are per server.
- `style-src` is not restricted yet; inline styles are used widely.

---

*Original audit report follows.*

Not done, on purpose:
- **No live session test in the browser.** `.env` points at the shared `suki_hrms` SQL
  Server (192.168.1.160). Starting the dev server also starts the notification, escalation,
  leave-credit, document-expiry and learning schedulers (`src/instrumentation.ts`), which
  write to that database and can send real email. The session findings come from code
  (cookie and JWT lifetimes are set in two places and are unambiguous).
- No tests run, and no live client site or database was touched or probed.

Severity scale: **Critical** = exploitable now by an outsider, or full takeover.
**High** = an ordinary logged-in user can read or change data they should not, or money moves.
**Medium** = needs extra conditions, or exposes sensitive data in a narrower way.
**Low** = hardening and hygiene.

Effort: **S** ≤ half a day · **M** 1–3 days · **L** 1–2 weeks.

---

## Summary for approval

| # | Severity | Finding | Effort |
|---|----------|---------|--------|
| C1 | Critical | The JWT signing secret is in git history, pushed to GitHub and GitLab, and the local `.env` still uses it. Anyone with that secret can mint a login as any user, superadmin included. | S per server (ops) |
| C2 | Critical | Neo Heights: SQL Server port 1433 is open to the internet with the `sa` login, and that server's secrets were pasted into a chat. | S (ops) |
| H1 | High | **No session timeout (your finding #1).** Sessions last 24 h even after the browser closes, or 30 days with "Remember me". There is no idle timeout. Logout, a password change or deactivating a user does not end their existing sessions. | M |
| H2 | High | Any signed-in employee can approve petrol-allowance claims and entries, their own included. On entries they can **set any approved amount**, which flows into payroll. They can also read every claim and the benefits overview. | S |
| H3 | High | Two shared permission helpers "fail open": any path missing from their lookup table is allowed for everyone. H2 is one result of this. | S |
| H4 | High | Learning module (about 60 routes): no permission checks at all, and it trusts a header the browser can forge (`x-employee-id`). Any employee can edit or delete training data, read assessment questions, and act as another employee. | M |
| H5 | High | 29 `/api/employees/[id]/…` routes never check that the employee belongs to the caller's company. That includes **KYC reveal (full PAN and Aadhaar)**, CTC, bank details and personal data. | M |
| H6 | High | Recruitment has no company scoping (candidates have no `companyId`) and no per-route permission checks. Every HR user in an install sees and edits every company's candidates, including plaintext Aadhaar. | M–L |
| H7 | High | Vulnerable dependencies: `next` 16.3.6 (2 critical advisories), `undici` (TLS validation bypass), `nodemailer`, `dompurify`. `xlsx` has no fix and parses uploaded files on the server. | S (+M for xlsx) |
| H8 | High | Confidential HR files about an employee (CONFIDENTIAL / RESTRICTED class) can be listed and downloaded by that employee; there is no "HR only" visibility. | S–M |
| A1 | High | A reporting manager can read any other team's PMS salary and incentive rows with `?managerId=`. | S |
| A2 | High* | Shift-change approve/reject has no check at a `ROLE` approval stage, so any employee, the requester included, can approve. (*Only where a SHIFT_CHANGE chain uses a ROLE stage.) | S |
| A3 | Medium | About 15 workforce approve/reject routes (OT, LOM, on-duty, WFH, mispunch, OT conversion) look up by id with no company filter, so HR of company A can decide company B's requests. | S–M |
| A4 | Medium | Self-approval is never blocked: an HR user can approve their own leave, OT, loan or benefit request. | S |
| A5 | Medium | Any reporting manager can read the PMS audit trail of any employee in the company. | S |
| M1 | Medium | Password-reset links are built from the request's Host header when `NEXTAUTH_URL` is unset, so an attacker can make the reset email point at their own site. | S |
| M2 | Medium | No brute-force protection or rate limit on login, forgot-password, reset or change-password. | M |
| M3 | Medium | `/api/auth/change-password` is outside the proxy. The feature always fails with 401, and the route accepts a forged `x-user-id` header. | S |
| M4 | Medium | Any employee can read any other employee's site-visit check-ins: `/api/ess/site-visits?scope=manager&employeeId=…`. | S |
| M5 | Medium | Bank account numbers and some Aadhaar numbers are stored in plaintext. The HR KYC view returns the full bank number. | M |
| M6 | Medium | CTC and salary history need only `employee.view`, not `employee.salary.view`. | S |
| M7 | Medium | No security headers (CSP, HSTS, frame-ancestors/X-Frame-Options, nosniff, Referrer-Policy). | S |
| M8 | Medium | Hard-coded default passwords in shipped and tracked scripts (`admin123`), plus a tracked token-minting script. | S |
| M9 | Medium | Connections to the external SQL databases skip certificate checks (`trustServerCertificate=true`), and the eSSL connection is unencrypted. | S (ops) |
| M10 | Medium | When mail is not configured, every email is printed in full to the server log, password-reset links included. | S |
| L1–L12 | Low | Other employees' shift-change notifications and document-completeness status readable; any role with one permission is a chat moderator; weak password policy, raw error text in responses, CSRF defence is SameSite only, CSV formula injection, masters shared across companies, upload hardening, superadmin header passthrough, role-name-based "admin" test, logging of login emails. | S each |

A1–A5 and L10–L12 come from a second sweep of the ESS, manager, approvals, workforce,
payroll-PMS, platform and chat routes. See "Additional authorisation findings" below.

**Suggested order:** C1 and C2 today (ops only, no code). Then H1, H2+H3, H8, A1, A2, H5, H4
and H7 as the first code batch. H6, A3–A5, M5 and the Medium/Low items after that.

---

## Critical

### C1. JWT signing secret leaked in git history and still in use — Critical
- **Where:** commit `2773f925` (2026-09-14) added `.env` with `JWT_SECRET` and
  `AUTH_JWT_SECRET`. It was removed from tracking in `fb643a8d`, but the commit is still in
  history on `origin` (GitHub roshinisuki), `dhaya` (GitHub Dhayanidhisuki) and `gitlab`
  (git.sukierp.com) — `main`, `ace` and other branches contain it.
  The current local `.env` and `.env.bak-pre-demo*` use **the same JWT secret** (checked by
  comparing values, not printed). `gen-token.js:7` (tracked) shows how to mint a token and
  has its own hard-coded fallback secret.
  The `ENCRYPTION_KEY` was rotated after that commit; the JWT secret was not.
- **Exploit:** anyone who has ever had read access to any of the three remotes can sign a
  token like `{ userId: 1, isSuperAdmin: true }`, put it in the `hrms-token` cookie, and
  become superadmin on every server that uses this secret. They need no password.
- **Fix:**
  1. On every server (Suki, KUN, demo, acehrms, neohrms), check whether its `JWT_SECRET`
     equals the leaked one, without printing it (compare a hash).
  2. Give each server its own new random secret of 64 bytes or more. This logs everyone
     out once.
  3. Delete `gen-token.js` from the repo.
  4. Optionally rewrite history (BFG / `git filter-repo`) on all three remotes. Rotation is
     what actually protects you; rewriting only removes the record.
  5. Treat the other values in that old `.env` (DB password, biometric API key) as leaked
     too, and rotate any that are still in use.
- **Effort:** S per server (ops). History rewrite: S, but it needs coordination with
  everyone who has a clone.

### C2. Neo Heights database exposed to the internet; its secrets were pasted into chat — Critical (operational)
- **Where:** neohrms.sukierp.com's SQL Server. Port 1433 answers from the internet and the
  app connects as `sa`. That server's DB password, SMTP password, MS365 client secret, JWT
  secret and encryption key were pasted into a chat session during other work. They are not
  repeated here.
- **Exploit:** anyone on the internet can try passwords against `sa`, which has full control
  of the instance. With the leaked JWT secret, someone can also forge app logins. With the
  MS365 secret, someone can send mail as the company mailbox.
- **Fix:**
  1. Firewall 1433 so only the app host (and a VPN, if needed) can reach it.
  2. Create a least-privilege SQL login for the app (`db_datareader`, `db_datawriter`, plus
     the DDL needed for migrations only during deploys) and disable remote `sa`.
  3. Rotate all five secrets.
  4. Rotating the `ENCRYPTION_KEY` needs a re-encryption script, because the KYC ciphertext
     was written under the old key. Plan it rather than just swapping the value.
- **Effort:** S (ops). Re-encryption script: M.

---

## High

### H1. No session timeout; sessions cannot be revoked (your finding #1) — High
What happens today, from the code:

| Behaviour | Today | Where |
|-----------|-------|-------|
| Token lifetime | 24 h, or 30 days with "Remember me" | `src/lib/jwt.ts:21`, `src/app/api/auth/login/route.ts:89` |
| Cookie lifetime | Persistent `maxAge` of 24 h or 30 days, so it **survives closing the browser** | `login/route.ts:110` |
| Idle timeout | None, on the server or the client | — |
| Absolute session limit | None beyond the 24 h / 30 d expiry | — |
| Token refresh | None. The token is fixed at login; the session silently dies at expiry. | — |
| Logout | Only clears the cookie in that browser. The token stays valid until it expires, so a copied or stolen token keeps working. | `src/app/api/auth/logout/route.ts` |
| "Log out everywhere" | Not possible: there is no server-side session record | — |
| Password change or reset | Existing sessions stay alive | `change-password`, `reset-password` routes |
| User deactivated, deleted, or employee exited | Their token still works until expiry. `role.isActive` is re-checked per request, but `user.isActive` and `user.deletedAt` are not. | `src/proxy.ts` (only verifies the signature), `src/lib/rbac.ts:31` |
| Role or company moved | `roleId` and `companyId` are baked into the token until expiry | `src/lib/jwt.ts` |
| Cookie flags | `HttpOnly` yes. `Secure` only when `NODE_ENV=production`. `SameSite=Lax`. No `__Host-` prefix. | `login/route.ts:105-111` |
| Expiry while a page is open | No global 401 handler, so the page shows errors instead of going to the login screen | only `PendingSalarySection.tsx` checks 401 |

- **Exploit:** someone at a shared or office PC opens the browser hours later (or up to 30
  days later with Remember me) and is logged in as HR. An employee dismissed today keeps
  ESS and HR access until the token expires. A token copied from a browser cannot be killed.
- **Fix (proposed design):**
  1. Add a `UserSession` table: id, userId, createdAt, lastSeenAt, expiresAt, revokedAt,
     ip, userAgent. Put its id (`sid`) in the JWT. `proxy.ts` already runs on Node and
     already queries the DB, so it can check
     `sid` → session row not revoked, `lastSeenAt` within the idle limit, `expiresAt` not
     passed, and `user.isActive && !deletedAt`. Update `lastSeenAt` at most once a minute.
  2. Defaults (to agree with you): idle timeout 30 min for HR/admin and 60 min for ESS;
     absolute limit 12 h. Remember me either removed for HR roles or capped at 7 days.
  3. Make the cookie a **browser-session cookie** (no `maxAge`) unless Remember me is
     ticked, so closing the browser logs out.
  4. Logout revokes the session row. Password change or reset, deactivation, delete, role
     change and company deactivation revoke all of that user's sessions. Add a
     "log out all devices" button to the profile page and to Admin > Users.
  5. Client: an idle timer with a "you'll be signed out in 60 s" warning, plus a global
     `fetch` wrapper that sends any 401 to `/login?expired=1`.
  6. Rename the cookie to `__Host-hrms-token`, with `Secure` always on except on localhost.
- **Effort:** M (2–3 days with tests). It touches auth, the proxy and one schema
  migration, so it needs your explicit go-ahead under CLAUDE.md.

### H2. Any employee can approve petrol claims and read all claims — High
- **Where:** `src/app/api/workforce/petrol-claims/[id]/route.ts:27` (PUT approve/reject),
  `petrol-claims/route.ts:16` (GET all claims), `petrol-entries/route.ts:14` and
  `petrol-entries/[id]/route.ts:22`, and `benefits/overview/route.ts:11`. All of them call
  `checkEmployeePermission`, which allows any path that does not start with
  `/api/employees` (see H3). The proxy only blocks ESS logins from `/api/recruitment`,
  `/api/jd-master` and two other prefixes, not `/api/workforce`.
- **Exploit:** an ordinary employee sends
  `PUT /api/workforce/petrol-claims/<their claim id>` with `{"action":"APPROVED"}`. The
  approved amount is written to `approvedAmount`, which payroll pays as the PETROL earning.
  Worse, `PUT /api/workforce/petrol-entries/<their entry id>` with
  `{"action":"APPROVED","approvedAmount":50000}` stores **whatever amount they send**
  (`petrol-entries/[id]/route.ts:51`, `approvedAmount ?? entry.eligibleAmount`). They can
  also list every employee's claims and entries.
- **Fix:**
  - Replace these calls with
    `checkSpecificPermission(request, 'workforce.benefits.view' / '.approve')` (codes to
    match your permission catalogue).
  - Cap `approvedAmount` at `eligibleAmount`.
  - Block self-approval.
- **Effort:** S.

### H3. Permission helpers fail open for unmapped paths — High (root cause)
- **Where:** `src/lib/rbac-employee.ts:72` (`if (!codes) return null; // not a route this helper governs`)
  and `src/lib/rbac-masters.ts:38` (`if (!group) return null`).
- **Exploit:** any route that calls one of these helpers from a path missing from their
  table has no permission check at all. Today that affects the five routes in H2. Masters
  routes are all mapped today, but the next new master that someone forgets to add to
  `MASTER_PATH_TO_GROUP` will be open to every employee, for every method.
- **Fix:** return 403, and log, when the path is not mapped. Add a unit test that walks
  `src/app/api/**/route.ts` and fails if a route using these helpers is not mapped.
- **Effort:** S.

### H4. Learning module: no permission checks, and it trusts a forgeable header — High
- **Where:** `src/lib/learning/shared.ts:23-39` (`learningAuth` only checks that a role and
  company exist) and `:33` / `:90-99` (`callerEmployeeId` takes `x-employee-id` from the
  request). The proxy never sets or strips that header, so it comes straight from the
  browser. `src/app/api/skill-matrix/route.ts:36,372` and
  `src/app/api/training-plans/[id]/route.ts:14` read it directly too.
  This covers about 60 routes: `/api/training-*`, `/api/assessments`, `/api/question-bank*`,
  `/api/assessment-attempts`, `/api/idp`, `/api/skills`, `/api/induction-*`,
  `/api/ojt-assignments`, `/api/external-trainings`, `/api/certification-masters`,
  `/api/competencies` and others.
- **Exploit:** any employee can:
  - create, edit or delete training budgets, policies, programmes, certificates and
    nominations for the whole company;
  - `GET /api/question-bank` to read questions and answers before an assessment;
  - `GET /api/assessment-attempts?pendingGrading=1` to see everyone's attempts;
  - send `x-employee-id: <colleague>` to submit or read assessment attempts, nominations
    and skill levels as that colleague (`assessment-attempts/route.ts:104-121`).
  `isLearningAdmin` (`shared.ts:75`) decides "admin" by checking whether the role *name*
  contains "admin", so a role called "Canteen Admin" counts.
- **Fix:**
  1. Strip `x-employee-id` in `proxy.ts` and resolve the employee from `x-user-id` only.
  2. Add `checkSpecificPermission(request, 'learning.<area>.view|edit')` on the HR-side
     routes. Keep the `my-trainings` and attempt routes self-scoped.
  3. Replace the role-name regex with a permission check.
- **Effort:** M.

### H5. Cross-company IDOR on employee sub-resources, including KYC reveal — High
- **Where:** 29 route files under `src/app/api/employees/[id]/` look the employee up by `id`
  alone, with no `companyId`. Among them:
  - `kyc/reveal/route.ts:24`: decrypts and returns full PAN and Aadhaar;
  - `kyc/route.ts`: bank details, unmasked (see M5);
  - `ctc/route.ts`, `personal/route.ts`, `contact/route.ts`, `dependents`, `documents`,
    `passport`, `photo`, `job-profile`, `assets`, `confirmation/*` and `reactivate`.
  `src/lib/companyScope.ts` already has `findEmployeeInCompany`, and its own comment notes
  this gap.
- **Exploit:** an HR user of company A who holds `employee.kyc.reveal` calls
  `POST /api/employees/<company B employee id>/kyc/reveal` and gets the full PAN and Aadhaar.
  Ids are sequential, so they can be walked. This matters on any install with more than one
  company (KUN, Suki group, demo).
- **Fix:** one `requireEmployeeInCompany(request, id)` helper called at the top of every
  `[id]` handler (404 on mismatch). Add a test that fails on any `[id]` route that lacks it.
- **Effort:** M (mechanical, about 30 files).

### H6. Recruitment is global across companies and has no per-route permission checks — High
- **Where:** `prisma/schema.prisma:6718` — `Candidate` has no `companyId` and stores
  `aadhaar` as plaintext. Example: `src/app/api/recruitment/candidates/[candidateId]/route.ts:22`
  (GET), `:37` (PUT `update({ where: { id } })` with no ownership check) and DELETE. The only
  gate is the proxy's "holds any `masters` or `employee` permission" rule
  (`src/proxy.ts`, `HR_ONLY_API_RULES`).
  About 80 recruitment handlers have no check of their own (offer letters, appointment
  orders, BGV, documents, portal tokens, push-to-employee).
- **Exploit:** a payroll clerk or masters editor in any company can list, edit or delete
  every company's candidates and offers, read their Aadhaar, and issue portal tokens.
- **Fix:**
  1. Add `companyId` to `Candidate`, `Requisition` and `JobPosting`, backfilled from the
     requisition, department or creator.
  2. Scope every query by company.
  3. Add `recruitment.*` permission codes.
  4. Encrypt `Candidate.aadhaar` the way employee KYC already is.
- **Effort:** M–L (schema change and migration on each client DB).

### H7. Vulnerable dependencies — High
`npm audit --omit=dev`: 2 critical, 9 high, 3 moderate.

| Package | Installed | Issue | Fix |
|---|---|---|---|
| `next` | 16.3.6 | Cache poisoning, SSRF in image optimisation, Server Actions DoS, RCE via the image optimiser with SVG (not enabled here), `use cache` leaks | 16.4.5 (same major) |
| `undici` | ≤6.29 | **TLS certificate validation bypass**, several DoS issues. Used directly for the biometric API. | latest 6.x |
| `nodemailer` | ≤10.1.3 | Address-parser flaws that can add recipients | latest |
| `dompurify` (via jspdf) | 3.4.15 | DOM XSS bypasses (client side) | ≥3.4.17 |
| `xlsx` (SheetJS 0.18.5) | — | Prototype pollution and ReDoS, **no fix on npm**. The server parses uploaded files with it (`employee-bulk-import.ts`, `leave-bulk-import.ts`, `pms-bulk-import.ts`, `bulk-shift-upload`, `jd-master/bulk-upload`). | move to `exceljs` (already a dependency) or the SheetJS CDN build 0.20.x |
| `zod`, `prisma`, `@azure/msal-node`, `deepmerge-ts`, `uuid`, `exceljs` | — | DoS or minor | `npm audit fix` |

- **Effort:** S for the upgrades, then a smoke test of login, payroll run, PDF and bulk
  upload. M to replace `xlsx` on the server.

### H8. Confidential HR files are visible to the employee they concern — High
- **Where:** `src/lib/platform/document/service.ts:939` (`canAccessDocument`): the owner
  employee is allowed whatever the document's class. `src/app/api/platform/document/route.ts:37-46`
  lists every document under the caller's own record. CONFIDENTIAL and RESTRICTED hide a
  file from managers only. HR access is decided by two fixed role codes
  (`HR_MANAGER_ROLE_CODES = ['hr-admin', 'company-admin']` in
  `src/lib/platform/document/rules.ts:69`), not by a permission.
- **Exploit:** HR files a warning draft, an investigation report or a legal note under an
  employee's record. The employee opens their documents in ESS, or calls
  `GET /api/platform/document?ownerEntityType=EMPLOYEE&ownerEntityId=<own id>` and then
  the download route, and gets the file.
- **Fix:**
  - Add an "HR only" visibility on document types, never served to the owner or their
    manager.
  - Enforce it in list, search, view, download, versions and completeness.
  - Replace the fixed role codes with a document permission.
  - Audit every view and download of HR-only files.
- **Effort:** S–M.

---

## Medium

### M1. Password-reset link can be pointed at an attacker's site — Medium
- **Where:** `src/app/api/auth/forgot-password/route.ts:49`
  (`process.env.NEXTAUTH_URL || request.nextUrl.origin`). Same pattern at
  `src/app/api/recruitment/applicants/[id]/push-to-employee/route.ts:44`.
- **Exploit:** on a server where `NEXTAUTH_URL` is unset, an attacker requests a reset for
  the victim's email with `Host: evil.example`. The real email the victim receives then links
  to `evil.example/reset-password?token=…`. When the victim clicks it, the attacker gets the
  token and resets the password.
- **Fix:** require `APP_BASE_URL` / `NEXTAUTH_URL` in production (refuse to send without it)
  and never fall back to the request origin. Check it is set on every server today.
- **Effort:** S.

### M2. No brute-force protection or rate limiting — Medium
- **Where:** `src/app/api/auth/login/route.ts`, `forgot-password`, `reset-password`,
  `change-password`, and the candidate portal (`/api/portal?t=`). Nothing in `src/`
  counts failures or returns 429.
- **Exploit:** unlimited password guessing against known emails (they follow a pattern,
  e.g. `admin@<company>.suki.hrms`). Unlimited reset emails to a victim (mail bombing,
  plus cost on MS365).
- **Fix:**
  - Per-account lockout: after 5 failures, a 15-minute cool-down, stored on the `User` row.
  - Per-IP limit in the proxy (an in-memory token bucket is fine on one instance).
  - A 1-per-minute and 5-per-hour cap on forgot-password per email.
  - Log failures to the audit table.
- **Effort:** M.

### M3. `change-password` is outside the proxy: broken, and accepts a forged identity — Medium
- **Where:** `src/proxy.ts:159` / `:444` cover only `/api/auth/me` under `/api/auth`, yet
  `src/app/api/auth/change-password/route.ts:18` reads `x-user-id`. This is the same failure
  as the old `/api/approvals` 401, which has since been fixed for approvals.
- **Exploit:**
  - Real users always get 401, so the "Change password" panel
    (`src/components/profile/AccountProfilePanel.tsx`) never works.
  - An attacker can send `x-user-id: 7` with password guesses. The route works as an
    unthrottled password oracle by user id, and changes the password on success.
- **Fix:** add `/api/auth/change-password` to both the matcher and `isApiRoute`. More
  generally, have the proxy **delete** any incoming `x-user-id`, `x-role-*`, `x-company-id`,
  `x-is-superadmin` or `x-employee-id` header on every request, matched or not.
- **Effort:** S.

### M4. Employees can read other employees' site visits — Medium
- **Where:** `src/app/api/ess/site-visits/route.ts:73-75`. With `scope=manager`, an
  `employeeId` query parameter replaces the "my reports" filter and has no company check.
- **Exploit:** `GET /api/ess/site-visits?scope=manager&employeeId=<anyone>` returns that
  person's check-in and check-out times and sites, in any company.
- **Fix:** keep the reports filter and AND it with `employeeId`, i.e. require the target to
  be a direct report in the same company.
- **Effort:** S.

### M5. Bank account numbers and some Aadhaar numbers stored in plaintext — Medium
- **Where:**
  - `prisma/schema.prisma:1757` `EmployeeBankDetail.accountNumber`;
  - `:6718` `Candidate.aadhaar`, `:7160` `EsiApplication.aadhaar` / `bankAccount`,
    `:7856` `PfNomination.aadhaar`;
  - full bank number returned by `src/app/api/employees/[id]/kyc/route.ts:48` to anyone
    with `employee.kyc.view`.
  PAN and Aadhaar on `EmployeeKyc` are properly AES-256-GCM encrypted (`src/lib/crypto.ts`).
- **Exploit:** anyone with a DB backup, a read-only DB login (see C2) or `kyc.view` gets
  full account numbers, the key input for payroll-diversion fraud.
- **Fix:**
  - Encrypt these columns with the existing `encryptField`.
  - Mask them in normal GETs and reveal them only through an audited `…/reveal` action, as
    PAN and Aadhaar already work.
  - Bank-file and ATM exports decrypt at export time.
- **Effort:** M (with a data migration per client DB).

### M6. Salary data readable with only `employee.view` — Medium
- **Where:** `src/lib/rbac-employee.ts:21-45` maps only `/api/employees/[id]/salary` to
  `employee.salary.*`. `/api/employees/[id]/ctc`, `ctc/components` and
  `deduction-exclusions` fall back to plain `employee.view` / `employee.edit`.
- **Exploit:** a role that is allowed to see the employee directory but not salaries can
  read every CTC revision, and with `employee.edit` can change it.
- **Fix:** add `ctc` and `deduction-exclusions` to the salary rule.
- **Effort:** S.

### M7. No security headers — Medium
- **Where:** `next.config.ts` has no `headers()`, and the proxy sets none. Only three file
  routes set `nosniff` or `X-Frame-Options`.
- **Exploit:**
  - The app can be framed by another site (clickjacking on approve or payroll buttons).
  - Without HSTS, a first visit over plain http can be downgraded.
  - Portal tokens in `?t=` leak through the Referer header to any external link.
- **Fix:**
  - In `next.config.ts`: `Strict-Transport-Security`,
    `Content-Security-Policy: frame-ancestors 'none'` (a full CSP later),
    `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, and a
    `Permissions-Policy` that allows camera and geolocation only for self (the punch feature
    needs them).
  - Also confirm what the reverse proxy on 202-vm already adds.
- **Effort:** S.

### M8. Hard-coded default credentials in tracked and shipped scripts — Medium
- **Where:**
  - `scripts/create-company-admin.mjs:13` creates an admin with password `admin123`.
    `scripts/` is copied into the production image (`Dockerfile`, runner stage).
  - `test-api.mjs`, `test-api2.mjs`, `test-login.mjs` and `test-overview.mjs` (tracked) log in
    as the KUN company admin with the old default password.
  - `gen-token.js` (tracked) mints tokens.
- **Exploit:** if that KUN admin login still has that password on the KUN server, anyone who
  has read the repo can log in as KUN's company admin. **Please have someone check that
  login on KUN** (I did not try it).
- **Fix:**
  - Change that password if it works.
  - Make `create-company-admin.mjs` take the password from an env var or generate one, as
    `seed-kun-admin.mjs` already does.
  - Delete the `test-*.mjs` and `gen-token.js` files from the repo root.
- **Effort:** S.

### M9. External SQL connections without certificate validation — Medium (ops)
- **Where:**
  - `.env`: `ESSL_DB_ENCRYPT=false`, `ESSL_DB_TRUST_CERT=true`;
  - `ETT_DB_TRUST_CERT=true` for ACE's eTimeTrack DB on a public IP;
  - `DATABASE_URL` uses `trustServerCertificate=true`.
- **Exploit:** anyone on the network path can read or alter the SQL traffic and capture the
  SQL login. For ACE that path crosses the internet.
- **Fix:** turn on encryption, install a proper certificate (or pin the server certificate)
  and set `trustServerCertificate=false`. For the public eTimeTrack DB, prefer a VPN or IP
  allow-list as well.
- **Effort:** S per server (ops).

### M10. Emails, including password-reset links, printed to the log when mail is off — Medium
- **Where:** `src/lib/email/sendEmail.ts:36` logs `to`, `subject` and the full text when
  no transport is configured.
- **Exploit:** on a server without SMTP or MS365 set up, anyone who can read container logs
  (ops staff, a log shipper) can take over accounts with the reset links.
- **Fix:** in production, log only "email suppressed — mail not configured" with the
  recipient and subject, never the body.
- **Effort:** S.

---

## Low

| # | Finding | Where | Fix | Effort |
|---|---------|-------|-----|--------|
| L1 | Weak password policy: admin-set passwords need only 6 characters, with no complexity or breach check. bcrypt cost is 10. | `src/lib/validations/user.ts:17,32`; `bcrypt.hash(…, 10)` in the auth and admin routes | Minimum 10–12 characters, reject common passwords, cost 12. Force a change on first login for admin-created accounts. | S |
| L2 | Raw internal error text returned to the browser in about 74 places (Prisma messages, stack hints). The login route shows the DB error whenever `NODE_ENV` is not `production`. | e.g. `src/app/api/admin/users/route.ts:183` | A shared error responder: generic message plus a reference id; log details on the server only. | S–M |
| L3 | CSRF defence is SameSite=Lax only. Sibling `*.sukierp.com` apps count as same-site, and one GET changes state (`/api/visitor/gate-passes/verify`). | `src/proxy.ts`; `src/app/api/visitor/gate-passes/verify/route.ts:50` | In the proxy, reject non-GET API calls whose `Origin` is not the app's own. Move scan-count updates to POST. | S |
| L4 | CSV and Excel formula injection: cells starting with `= + - @` are not neutralised in exports. | `src/lib/csv-export.ts`, `exportCsv.ts`, `src/app/api/bonus/records/route.ts:111` | Prefix such cells with `'`. | S |
| L5 | Several masters have no `companyId` (e.g. `Department`), so in a multi-company install one company's admin edits another's lists. | `prisma/schema.prisma` `model Department`; `src/app/api/masters/departments/[id]/route.ts:19,60` | Decide per master: global or per company. | M |
| L6 | Uploads: any `employee.view` holder can fetch any stored file by path with no company check (UUID names make guessing hard). Validation checks the extension only; there is no size cap; inline responses have no `nosniff`. | `src/app/api/uploads/[...path]/route.ts`, `src/lib/file-storage.ts` | Look the path up in the owning DB row and check its company. Check magic bytes, cap the size, add `nosniff`. | S |
| L7 | For superadmin tokens the proxy does not remove a client-sent `x-company-id`, `x-role-id` or `x-role-code`, so a superadmin can act under any role id. Low because superadmin is already all-powerful, but it defeats audit attribution. | `src/proxy.ts:299-304` | Delete those headers before setting them (part of the M3 fix). | S |
| L8 | Candidate portal: the candidate supplies `filePath`, which is stored as the document's `fileUrl`. If HR's UI renders it as a link, a `javascript:` or phishing URL is possible (rendering not verified). | `src/app/api/portal/documents/route.ts:56` | Accept real uploads only, or allow only `https:` URLs. | S |
| L9 | Login logs the attempted email on each failure, and forgot-password responds faster for unknown emails (account enumeration by timing). | `src/app/api/auth/login/route.ts:49,56`; `forgot-password/route.ts` | Keep the logs, but feed them to M2's audit. Send mail asynchronously so timings match. | S |

---

## Additional authorisation findings (ESS / manager / approvals sweep)

A second sweep read about 245 route files in `ess`, `manager`, `chat`, `approvals`,
`performance`, `platform`, `workforce`, `payroll/loans`, `payroll/pms`, `letters`,
`uploads` and `my-trainings`. I re-read the code for A1, A2 and the petrol-entries amount
(added to H2) myself. A3–A5 and L10–L12 are as reported by that sweep, with file and line
references.

### A1. PMS list: a manager can see any team — High
- **Where:** `src/app/api/payroll/pms/route.ts:102-106`. The `managerId` filter is spread
  after the `reportingManagerId: ownEmployeeId` restriction, so it overwrites it.
- **Exploit:** a reporting manager calls `GET /api/payroll/pms?scope=list&managerId=<another manager's employee id>`
  and gets that team's salary basis, incentive amounts and statuses.
- **Fix:** honour `managerId` only when `access.canViewAll` is true, or apply the own-team
  filter last.
- **Effort:** S.

### A2. Shift-change approve/reject: no check at a ROLE stage — High (conditional)
- **Where:** `src/app/api/workforce/shift-change-request/[id]/approve/route.ts:111-122`,
  `reject/route.ts:53-64`. The if/else handles REPORTING_MANAGER, HR and SPECIFIC_USER;
  any other `approverType` falls through with no check. Masters › Approval Chain does offer
  `ROLE` (`src/app/api/masters/approval-chain/route.ts:45`).
- **Exploit:** where a SHIFT_CHANGE chain has a ROLE stage, any employee in the company,
  the requester included, can approve or reject at that stage.
- **Fix:** use `canActOnStage()` from `src/lib/approvalChainEngine.ts`, or add a ROLE
  branch and default to deny.
- **Effort:** S.

### A3. Workforce approve/reject routes skip the company check — Medium
- **Where:** each of these looks the request up with `findUnique({ where: { id } })` and no
  `getCompanyId`:
  - `src/app/api/workforce/attendance/ot/[id]/approve:53`, `ot/[id]/reject:33`,
    `ot/bulk-approve:50`, `ot/bulk-reject:38`
  - `attendance/lom/[id]/approve:35`, `lom/[id]/reject:33`, `lom/bulk-*`
  - `on-duty/[id]/approve:49`, `/reject:31`
  - `wfh/[id]/approve:50`, `/reject:31`
  - `mispunch/[id]/reject:31`, `ot-request/[id]/reject:30`
  - `ot-conversion-request/[id]/approve:22`, `/reject:27`
  - read side: `comp-off/balance?employeeId=` (`:20`) and `comp-off/transactions?employeeId=` (`:24`)
- **Exploit:** an HR approver in company A approves or rejects company B's OT, LOM or WFH
  by id, and reads its comp-off balances. This matters on multi-company installs.
- **Fix:** add `employee: { companyId }` to every lookup. Same helper as H5.
- **Effort:** S–M.

### A4. Self-approval not blocked — Medium
- **Where:**
  - `src/app/api/workforce/leave/applications/[id]/approve:76-80`
  - `src/app/api/payroll/loans/[id]/approve:17-42`
  - `src/app/api/workforce/benefit-requests/[id]/decision:34`
  - `src/lib/approvalChainEngine.ts` `canActOnStage:86-103`, which every chain-driven
    approve uses
- **Exploit:** an HR user who holds the approve permission approves their own leave, OT,
  WFH, loan or benefit request.
- **Fix:** in `canActOnStage` and the legacy HR branches, deny when the subject employee's
  `userId` equals the caller's.
- **Effort:** S.

### A5. PMS audit trail readable by any manager — Medium
- **Where:** `src/app/api/payroll/pms/[id]/audit/route.ts:11-21`. It checks only that the
  record is in the same company.
- **Exploit:** any reporting manager reads old and new incentive values for any employee's
  PMS record.
- **Fix:** require `access.canViewAll || canModifyEmployee(access.ownEmployeeId, record.employeeId)`.
- **Effort:** S.

### Low items from this sweep
| # | Finding | Where | Fix | Effort |
|---|---------|-------|-----|--------|
| L10 | Any employee can read another employee's shift-change notifications (dates, old and new shifts). | `src/app/api/workforce/shift-change-notifications/route.ts:26-27` | Honour `employeeId` only for HR or that employee's manager. | S |
| L11 | Any employee can see which documents another employee is missing or has expired. | `src/app/api/platform/document/completeness/route.ts:12`; `src/lib/platform/document/http.ts:28-31` | Allow only the owner, or holders of the real document permission. | S |
| L12 | "Chat moderator" means any role holding any permission at all, so a team-lead role with one report grant can read every group chat and delete anyone's messages. | `src/lib/chat.ts` `getChatActor` (`hasAnyPermission`) | Gate on a dedicated chat-admin permission. | S |

**Checked and found OK in this sweep:**
- **ESS:** my-profile (all of it self-resolved), fnf, punch, site-visit POST and check-out.
- **Manager:** the manager dashboard.
- **Chat:** group membership checks.
- **Approvals:** document decide (permission plus chain approver).
- **Performance:** every stage checks owner, L1, L2 or HR.
- **Platform:** document get, download and upload, the workflow engine, delegations, and the notification inbox.
- **Payroll:** loans (RBAC plus company; on-behalf limited to own team), and the PMS approve, hold, reject and upload routes.
- **Letters, uploads and my-trainings.**
- **Workforce self-service:** every `my-*` route and the mine/manager/hr list scopes.

---

## Checked and found OK

- **SQL injection:** no `$queryRawUnsafe` or `$executeRawUnsafe`. `Prisma.raw` is used only
  with constants or with dates built by the server (`src/lib/attendanceOverview.ts:78`,
  `dashboard/salary-bi`). The mssql readers (`src/lib/appAttendanceDb.ts`, and the
  `ace-biometric-etimetrack` branch's `src/lib/etimetrackDb.ts:176`) put only
  server-computed ISO dates and number-built table names into the SQL. No user text
  reaches them.
- **XSS:** React escaping throughout. The two raw-HTML sinks are safe: the theme script
  (`src/app/layout.tsx:62`) whitelists values through `migrateTheme`/`migrateMode`, and
  `printTable.ts` escapes every cell.
- **Path traversal:** `src/lib/file-storage.ts` strips characters and rejects `..`. Stored
  names are random UUIDs. Uploads live outside `public/`.
- **Password storage:** bcrypt. Reset tokens are 32 random bytes, stored as SHA-256,
  expire after 1 h and work once. Portal tokens are 32 random bytes and expire after 30
  days. Change-password requires the current password.
- **PAN and Aadhaar on employees:** AES-256-GCM with a random IV; masked in normal views;
  reveal needs a separate permission and is logged.
- **Bootstrap and debug routes:** `/api/auth/seed-superadmin` is off unless
  `SUPERADMIN_SETUP_TOKEN` is set. `/api/auth/health` returns 404 in production.
  `/api/protected/test` is permission-checked.
- **Proxy coverage:** a scripted check of all 843 routes against the matcher and
  `isApiRoute` found only `/api/auth/*` (intentionally public, except change-password — M3),
  `/api/portal/*` (token-authenticated) and the catch-all 404 outside the proxy. Next 16.3.6
  is not affected by the old `x-middleware-subrequest` proxy bypass (CVE-2025-29927).
- **Docker:** `.dockerignore` keeps `.env*`, `uploads/`, `.git`, `*.xlsx`, `*.pdf` and
  `docs/` out of the build context. The runtime image does not bake in a `JWT_SECRET`, and
  `src/lib/jwt.ts` refuses to start without one. (The Dockerfile comment saying jwt.ts
  "falls back to a HARDCODED secret" is out of date.)
- **Superadmin API:** every `/api/superadmin/**` handler calls `requireSuperAdmin`.
- **Approvals matcher:** `/api/approvals/:path*` is in the matcher now; the old 401 is fixed.

## Housekeeping (not vulnerabilities, but they raise the blast radius)
- The repo root holds client data and dumps: `Suki-Increment-*.xlsx`,
  `employee_summary-HRMS_20261103.zip`, `kun_shared/`, `backups/`,
  `db-export-salary-2026-11-05`, `tmp_full_schema.sql`, `divya-*.txt`. Untracked ones are
  only one `git add .` away from being pushed. Move them out of the repo folder, or at least
  add them to `.gitignore`.
- `.env.bak-hrmsdemo-2026-10-28`, `.env.bak-pre-demo` and `.env.bak-pre-demo2` hold live
  SMTP, MS365, DB and JWT secrets in plaintext on this workstation. They are gitignored and
  dockerignored, but delete them once they are no longer needed.
