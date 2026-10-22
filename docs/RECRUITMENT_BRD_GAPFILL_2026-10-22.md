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
- Escalation days are shown as an overdue date; nothing is escalated automatically.
- Candidate-portal document uploads still record metadata only (no stored file), so they cannot be verified.
- `/api/recruitment/*` is gated by the `masters`/`employee` module only; there are no Recruiter / Interviewer / Verifier roles yet.
- Offer PDF attachment needs the OFFER_LETTER document template file to exist on the server (or the template deactivated to use the built-in layout).
