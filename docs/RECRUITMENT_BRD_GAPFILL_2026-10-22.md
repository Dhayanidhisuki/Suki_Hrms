# Recruitment — BRD gap-fill (2026-10-22)

The existing Recruitment module already covered most of the "KUN HRMS Recruitment – BRD".
This pass filled the gaps found in an audit of the code against that BRD. Nothing was
rebuilt; existing candidates, offers and masters keep working.

## What changed

| Area | Change |
|---|---|
| Masters (10 pages) | `interview-levels/types/criteria/scores/panel`, `document-types`, `email-templates`, `offer-templates`, `recruitment-approval`, `recruitment-status` were generic stubs whose forms could not save. They now use `components/recruitment/RecruitmentMasterPage.tsx` with the real field names, lookups and cross-field checks. |
| Interview scheduling | Level gating (a level opens only after earlier mandatory levels pass), panel-restricted interviewers, interview-type rules (online → link, physical → location), max attempts, re-interview rules, one open interview per level. `lib/recruitment/interview-rules.ts`. |
| Evaluation | Weighted score with per-criterion minimums and mandatory criteria; Pass / Fail / Hold / Re-interview; only the assigned interviewer (the signed-in employee) can submit; evaluations are append-only. A level with no scorecard has no calculated result to contradict. |
| Override approval | A recommendation that contradicts the calculated result waits for approval (matrix process `Override`); the candidate does not move until decided. |
| Manpower Requisition | New requisition (MRF/YYYY/NNNN) → matrix approval (process `Recruitment`) → job opening (JOB/YYYY/NNNN). Job openings can only be created from an approved requisition. |
| Selection approval | Proposal needs Documents Verified, all mandatory interview levels passed and no pending override; approved through the matrix (process `Selection`) level by level. No auto-approval; with no matching rule one general step is used. |
| Documents | Files are stored under `uploads/recruitment/<candidateId>/`; type / size / one-vs-many / expiry checked against the Document Type; re-upload raises the version; verifier recorded; rejection needs a reason. Candidate moves to Documents Verified only when every mandatory document is verified. |
| Email | One sender (`lib/recruitment/mailer.ts`): Email Template master, else built-in default; `{{Placeholder}}` support; real SMTP / MS365 send; every send logged Sent or Failed with the reason; resend from Candidate 360. Offers are emailed with the PDF attached and become Sent only if the email went out. |
| Reminders | Hourly job (`lib/recruitment/reminders.ts`): interview tomorrow, evaluation pending, offer reminder, offer expiry, joining reminder. Each is claimed in `RecruitmentReminderLog` first so it is never sent twice. `POST /api/recruitment/reminders/run` runs it on demand. |
| Designations | Applicant and requisition forms offer the department's designations (derived from where they are in use) with a "show all" fallback. |
| Score master data | `scripts/fix-recruitment-score-configs.ts` filled the missing scorecards (L4, LEVEL_1, LEVEL_2, L3/LEVEL_3 gaps) and replaced 0% weightages. Idempotent. |

## Migrations (both additive and idempotent)

1. `20261022100000_recruitment_requisition_approval` — `ManpowerRequisition`, `RecruitmentApproval`, `JobPosting.requisitionId/jobCode`, override columns on `InterviewEvaluationSummary`.
2. `20261022120000_recruitment_docs_email_reminders` — `DocumentType.expiryRequired`, `CandidateDocument` file/expiry/verifier-remark columns (status `Re-upload` → `Re-upload Required`), `CommunicationLog` error/attachment/trigger columns, `OfferLetter.validUntil`, `RecruitmentReminderLog`.

Applied with `node scripts/apply-migration.mjs <name> --apply`, then `npx prisma generate`.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `SMTP_*` or `MS365_*` | unset | Mail provider. Unset ⇒ every recruitment email is logged **Failed — "Mail server not configured"**. |
| `RECRUITMENT_OFFER_VALID_DAYS` | 7 | Offer validity from the day it is sent. |
| `RECRUITMENT_OFFER_REMINDER_DAYS` | 3 | Days after sending before the offer reminder. |
| `RECRUITMENT_JOINING_REMINDER_DAYS` | 3 | Days before joining for the reminder. |
| `RECRUITMENT_SCHEDULER` | on | `off` disables the hourly job. |

Optional: `npx tsx scripts/seed-recruitment-email-templates.ts [--apply]` copies the built-in
templates into the Email Template master so HR can edit the wording.

## Known limits

- The Approval Matrix has no per-person identifier for `Role` / `Position` approvers; those (and the no-rule fallback) can be decided by any approver other than the requester. Use `Employee` rules for named approvers.
  Since 2026-10-22 (follow-up) such steps are shown and emailed as the **general approver pool** — active HR Admin / Company Admin users of the company plus super admins, never the requester (`lib/recruitment/approval-notify.ts`). The requisition list shows "Level n of m · with <approver>", the Submit dialog previews who the request will go to (`GET /api/recruitment/requisitions/:id/approval-preview`) and warns when no rule matches, approvers are emailed when a level opens, and the requester is emailed when the chain ends. These mails are not written to CommunicationLog (it is candidate-keyed) and are skipped, with a console warning, when no mail server is configured.
- Escalation days are shown as an overdue date; nothing is escalated automatically.
- Candidate-portal document uploads still record metadata only (no stored file), so they cannot be verified.
- `/api/recruitment/*` is gated by the `masters`/`employee` module only; there are no Recruiter / Interviewer / Verifier roles yet.
  Interviewers are the exception (follow-up, 2026-10-22): any signed-in employee can open **Services → My Interviews** (`/ess/my-interviews`, shown only once an interview is assigned to them). `proxy.ts` lets a login without HR permission reach just `GET /api/recruitment/interview-schedules` and `GET|POST …/:id/evaluate`, tags the request `x-interviewer-only`, and those handlers then show only interviews assigned to the signed-in employee (only the assigned interviewer can submit, as before). Creating schedules and every other recruitment API stay HR-only. The interviewer also gets an in-app notification (assigned / rescheduled / reminder / evaluation pending) that links to the page. The interviewer of a schedule cannot yet be changed from the UI (the update API ignores `interviewerId`).
- Offer PDF attachment needs the OFFER_LETTER document template file to exist on the server (or the template deactivated to use the built-in layout).

## Offer → Appointment → Joining hardening (2026-10-23)

- **Status flow** (`lib/recruitment/status-flow.ts`): offer and appointment PATCH accept only valid moves (no Draft → Accepted, no Accepted → Draft); unknown statuses are rejected. Candidate 360's manual stage picker can no longer set selection / offer / appointment / joining / employee stages, or touch a converted candidate.
- **Appointment order**: needs an accepted offer of that candidate, one live order per candidate; the number is claimed with a retry on collision. **Send** needs the PDF, emails it (new `Appointment Order` event, default template built in) and marks Sent only if the mail went out (`skipEmail` records a hand-over). Decline only rolls the candidate back while they are still at an appointment stage. Only Draft / Generated orders (and Draft offers) can be deleted; deleting resets the candidate stage.
- **Joining**: initiating needs an accepted offer (linked automatically) and, if appointment orders exist, an accepted one. Approval records the approver, needs a reason to reject, is limited to the Joining Approval Matrix approvers (any approver when no rule applies; super admin always), and sets `Joining Approved` — `Joined` is set only by push-to-employee. Not a multi-level chain: any listed approver can decide.
- **Push to Employee** takes the company from the session (no Company ID field), requires an approved joining that belongs to the candidate, and falls back to the candidate's accepted offer for joinings created before the offer was linked.
- **Letters**: new placeholders `{{Employment Type}}`, `{{Probation Period}}`, `{{Reporting Manager}}`, `{{Work Location}}`, `{{Offer Valid Until}}`; the built-in layout prints the offer's own probation instead of a fixed six months.
- **Reminders** use a window (offer in its last day, joining within N days) so a missed hourly run no longer skips them.
- Offer Letter Templates master is a scope record (department / designation / type) with no body — the letter format comes only from Admin → Document Templates.

## Mail server setup (2026-10-23)

- **Admin → Email Configuration → Mail Server**: choose SMTP or Microsoft 365, save, and **Send test email**. Recruitment's offer / appointment / interview / joining emails (and every other module's mail) go out through it. Secrets are stored encrypted with `ENCRYPTION_KEY` and never shown again (blank = keep).
- Resolution order: the saved settings, else `SMTP_*` / `MS365_*` from the environment (unchanged), else "not configured". A saved password that can no longer be decrypted (changed `ENCRYPTION_KEY`) disables the saved provider instead of sending unauthenticated.
- Recruitment pages show a banner while mail is not set up or the last test failed (`GET /api/recruitment/mail-status`); the log reason reads "Mail server not configured — set it up in Admin → Email Configuration → Mail Server".
- New table `MailSettings` — migration `20261023100000_mail_settings`, **not applied yet**: `node scripts/apply-migration.mjs 20261023100000_mail_settings --apply`, then `npx prisma generate`. Until it is applied the app falls back to the environment (a warning is logged).
- This replaces the earlier rule that SMTP credentials are environment-only.
