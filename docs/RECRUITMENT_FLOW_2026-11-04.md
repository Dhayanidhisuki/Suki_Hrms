# Recruitment flow (2026-11-04)

The finalised flow of the Recruitment module: the stages, the next action at each stage, the documents due per stage, and what HR and Admin can each do.

The next action is worked out from what actually happened (interviews held, documents verified, offer and joining records), not only from the status label. The rules are in [src/lib/recruitment/flow.ts](../src/lib/recruitment/flow.ts), and the Overview, Candidate 360° and Dashboard all read them, so they cannot disagree.

## 1. Stages and the one next action

| # | Stage | Situation | Next action | Who does it |
|---|-------|-----------|-------------|-------------|
| 1 | Applied | Just registered | **Log Screening Call** | HR |
| 2 | Screening | Last call: call back later | **Log Screening Call** | HR |
| 2 | Screening | Last call: proceed to interview | **Schedule Interview** | HR |
| 3 | Interview | Next mandatory level has no interview | **Schedule Interview** | HR |
| 3 | Interview | Last result was Re-interview | **Schedule Re-interview** | HR |
| 3 | Interview | Only an optional level is left | **Schedule Interview**, or skip it from the Schedule dialog | HR |
| 4 | Evaluation | An interview is scheduled | **Evaluate** | The assigned interviewer. Others see "Waiting for <name> to evaluate" |
| 4 | Evaluation | Result overrides the calculated score | **Approve Override** | Approver. Others see "Waiting for override approval" |
| 5 | Documents | Before-offer documents incomplete | **Verify Documents** (lists what is missing) | HR |
| 6 | Selection | Before-offer documents verified | **Propose Selection** | HR |
| 6 | Selection | Proposal raised | **Approve Selection** | Approver, never the person who raised it. Others see "Waiting for selection approval" |
| 7 | Offer | Selection approved | **Generate Offer** | HR |
| 7 | Offer | Offer generated | **Send Offer** | HR |
| 7 | Offer | Offer sent | **Record Candidate Response** | HR, or the candidate through the portal |
| 7 | Offer | Declined or expired | **Revise Offer** | HR |
| 8 | Joining | Offer accepted, before-joining documents incomplete | **Collect Joining Documents** (lists what is missing) | HR |
| 8 | Joining | Before-joining documents verified | **Issue Joining Letter** | HR |
| 8 | Joining | Letter ready | **Send Joining Letter** | HR |
| 8 | Joining | Letter sent | **Record Letter Acceptance** | HR |
| 8 | Joining | Letter accepted | **Start Joining** | HR |
| 8 | Joining | Mandatory checklist items pending | **Complete Checklist** | HR |
| 8 | Joining | Checklist complete | **Approve Joining** | Joining Approval Matrix approver; anyone in HR when no rule applies |
| 9 | Employee | Joining approved | **Convert to Employee** | HR |
| 9 | Employee | Converted | Done | None |

**Closed** is not a stage in the line. It covers Rejected, Withdrawn, Cancelled and On Hold. HR can reject or hold, and resume someone On Hold. Only Admin can reopen a rejected, withdrawn or cancelled candidate. They return to the stage they were at.

**Screening call outcomes:**

| Outcome | What it does |
|---------|--------------|
| Proceed to Interview | Clears them for interview and sends the invitation email |
| Call Back Later | Stays in Screening for another call. Also used for no answer or not reachable |
| Not Interested | Closes as Withdrawn. A reason is required |
| Rejected | Closes as Rejected and queues the rejection email. A reason is required |

A call logged later in the flow is kept on record but does not move the candidate back.

**Follow-ups** are optional reminders on a candidate. They never block a stage.

## 2. Documents per stage

Set in **Masters > Recruitment > Joining Documents > Stage-wise Documents**.

| Setting | Enforced at |
|---------|-------------|
| **Before Offer Letter** | Propose Selection is refused until these are verified |
| **Before Joining Letter** | Issue Joining Letter and Start Joining are refused until these are verified |
| **Not required** | Can still be uploaded; holds nothing up |

- Only a Verified file counts. Uploaded, rejected or re-upload-required files do not.
- Each document can apply to Everyone, Freshers only, or Experienced only. A fresher is not asked for a relieving letter. Candidates with no answer on file (older records) are asked only for documents that apply to everyone.
- Choosing a stage makes the document mandatory, and Not required clears it, so this page and the Document Types master always agree.
- A mandatory document with no stage set counts as Before Offer Letter. That is how today's mandatory documents (Aadhaar, PAN, 10th, 12th, UG degree) behave until an admin moves them.
- The Joining Letter is the existing Appointment Order, and it is now a required step before joining.

## 3. HR and Admin permissions

| Action | Admin (Company Admin, Super Admin) | HR (HR Admin) | View only (HR Viewer) | Interviewer (any employee) |
|--------|-------|----|-----------|-------------|
| See pipeline, reports, Candidate 360° | Yes | Yes | Yes, read only | Own interviews only |
| Add, edit or bulk upload applicants | Yes | Yes | No | No |
| Follow-ups, screening calls, scheduling | Yes | Yes | No | No |
| Reject, hold, resume from hold | Yes | Yes | No | No |
| Verify documents, propose selection, offer, joining letter, start joining, convert | Yes | Yes | No | No |
| Submit an evaluation | Only if assigned (Super Admin always) | Only if assigned | Only if assigned | Only if assigned |
| Approve selection or override | When the approval step is open to them, never their own request | Same as Admin | Only a step that names them personally | No |
| Approve joining | Per Joining Approval Matrix | Per Joining Approval Matrix | No | No |
| **Delete an applicant** | **Yes** | No | No | No |
| **Reopen a closed candidate or set a stage by hand** | **Yes** | No | No | No |
| Recruitment masters | As per the Masters permission | As per the Masters permission | View | No |

How it works:

- Company Admin and HR Admin hold identical permission rows, so Admin is told apart by role code. The rules are in [src/lib/recruitment/access-rules.ts](../src/lib/recruitment/access-rules.ts).
- Any other role that can edit employees or masters counts as HR. A role that holds the module with view rights only counts as View only.
- Every action is checked on the server, not only hidden on screen. Writes under `/api/recruitment` need edit rights ([src/proxy.ts](../src/proxy.ts)); the scorecard and approval decisions stay reachable because they check the person themselves.

**Delete** is a soft delete. It asks for confirmation, is logged, and is refused once the candidate is an employee. Anything still open for them is closed: interviews, offers, joining letters, approvals and follow-ups.

## 4. Scheduling an interview

The interview level brings its type and eligible panel. **Mode** is the user's choice. The type only pre-selects it.

| Mode | What it asks for |
|------|------------------|
| Online | Meeting Link (required) |
| In-person | Location: a Unit from the master (required), and Where in the Company: free text such as Cabin 1 (optional) |
| Phone | Nothing; shows the candidate's number |

The date cannot be in the past, the start time cannot have already passed today, and End must be after Start. The start time defaults to the next half hour.

## 5. Pages

| Page | Tabs |
|------|------|
| **Applicants** | Overview (with Add Applicant and Bulk Upload) / Screening Calls / Follow-ups / Old Applicant Register / Candidate 360° |
| **Interviews** | Schedule / My Interviews / Evaluation |
| **Selection & Joining** | Documents / Final Selection / Offer Letter / Joining Letter / Joining (Checklist & Approval, Joining Forms) |

Old links and bookmarks still work through redirects.

Renamed: Manpower Requisition is now Hiring Requests, and Offer & Joining is now Selection & Joining.

Status names, changed only where still at the old default: Call Interview is Call Cleared; Final Approval is Awaiting Selection Approval; Appointment Draft, Issued and Accepted are Joining Letter Draft, Issued and Accepted.

**Employee Type** uses the existing shared master, `/masters/employee-types`, with Part Time added. Final Selection, Offer Letter, Hiring Requests, Document Types, Offer Templates and the Recruitment Approval Matrix read from it. Converting to an employee then finds an exact match rather than guessing.

**Location on Final Selection** lists Units (Chennai, Hosur), not Sites, and is saved in `OfferLetter.unitId` (migration `20261105100000_offer_letter_unit`). The offer and joining letters print the unit name, and converting to an employee sets `JobInfo.unitId`. Offers that already named a Site in `locationId` keep showing it. Hiring Requests and Offer Templates still list Sites.

**Recruitment stages** are fixed by the flow, so there is no page to manage them: `/masters/recruitment-status` now redirects to SLA Config. The `RecruitmentStatus` table keeps its 26 rows, because each step of the flow writes one by code and recreates any that is missing; they are internal detail. "Set stage (Admin)" on Candidate 360° offers five: Screening, Interview Scheduled, Document Verification, Withdrawn, Cancelled. SLA Config still lists every status, because an SLA applies to one exact status.

**Admin needs no approval** (`CAN.skipApprovals`; Company Admin and Super Admin). What an Admin does takes effect at once: Final Selection goes straight to Generate Offer, a hiring request is approved as it is submitted, an interview override applies immediately, and a joining converts once the mandatory checklist is complete. HR's requests still wait for approval, and an Admin can decide any of them, including their own and steps naming someone else; one Admin approval settles every level.

**Letter templates** with the SUKI letterhead are built by `scripts/build-recruitment-letter-templates.mjs` into `sample-templates/recruitment-letters/` and uploaded as the active Offer Letter, Appointment Letter and Internship templates. The files live in `uploads/`, which is not shared between computers: another computer on this database must upload them too. An offer's validity date is now set when its letter is rendered, so the letter prints it.

**Emails** all go through `sendRecruitmentEmail`, which wraps the text in the SUKI layout (`email-layout.ts`, logo from `public/suki-logo-email.png`) and sets Reply-To to info@sukisoft.com. A body stays plain text: a block of "Label: value" lines becomes a details table, and a row whose value is empty is dropped, so a missing Position never leaves a broken sentence. The built-in wording is in `mailer.ts`; a template in the Email Template master overrides it for its event. The five old sample templates were switched off on 5 Nov 2026 (not deleted).

**SLA rules** count only when `stageCode` is a real `RecruitmentStatus` code. Five seeded rules did not match, so they were corrected on 5 Nov 2026: Interview Scheduling, Document Verification and Final Selection now point at their real statuses, Offer Approval became Offer Sent, and Evaluation was switched off, because there is no such status. A rule only feeds the Past Deadline count; nothing is emailed. Days are counted from the candidate's latest activity entry, so any logged action restarts the clock.

**A proposal already waiting** shows on Final Selection in place of the form: its details, with Approve and Reject for whoever may decide it (the same check as the approval queue), and a link to Approvals > Final Selection Approval for anyone else.

**Choosing a candidate** is never a dropdown. Documents, Final Selection, Joining and Joining Forms open with the full candidate list, as Candidate 360° does; clicking a row opens that person, with an All Candidates button back, and `?candidateId=` in the URL opens them directly (`CandidateGate`). Schedule Interview, Generate Offer, Issue Joining Letter, Add Follow-up and New Internship show a searchable clickable list inside the dialog, and the other fields appear once a candidate is picked (`CandidateChooser`).

## 6. Bulk upload

Applicants > Overview > Bulk Upload, the same steps as Employees bulk upload: download the template, upload, see which rows pass, download the rows with problems to fix, import the good ones. Nothing is saved until Import. Each row passes the same rules as adding one applicant by hand. A duplicate of an existing candidate or of an earlier row is reported rather than created. The template's sample row is ignored. The Application Received email is off unless ticked.

## 7. Database changes

Migration `20261104100000_recruitment_flow_redesign`. All additive and nullable.

| Table | Change |
|-------|--------|
| `Candidate` | `experienceType`, `experienceYears`, `previousCompany` |
| `InterviewSchedule` | `unitId`, `meetingSpot` |
| `DocumentType` | `requiredStage`, `applicableTo` |
| New `CandidateFollowUp` | Follow-ups |

Data: Part Time added to Employee Types, and the status names above.

Old candidate records keep their data as it was. The flow shows them correctly from their records, for example APP-2026-0002 now reads "Joining approved — not yet an employee".

## 8. Testing

Run on 2026-11-04 against the running app, with temporary logins for each role. All test data was then removed by exact id.

- End-to-end flow, add applicant through to convert to employee, plus reject, reopen, delete, follow-ups and bulk upload, as HR, Admin, View only and Interviewer: 131 of 131 checks passed, run twice.
- Unit tests for the flow, modes, dates, documents per stage and Excel reading: 44 of 44 passed.
- Screens checked in the browser as HR and Admin, in light and dark mode: Overview, Add Applicant, Bulk Upload, Schedule Interview, Follow-ups, Screening Calls, Candidate 360°, Documents, the Selection & Joining tabs, Stage-wise Documents and the Dashboard.
- Only confirmed to load, not worked through by hand: Internship, Reports, Job Openings and Hiring Requests. They were already on the design system, so only names and the employee-type list changed. The Evaluation scorecard was tested through its API, not by hand on screen.

Emails in the test could not be delivered: the mail provider refuses the reserved `example.com` addresses, so those steps used "record as sent". Real delivery was not tested.

## 9. Known issues outside this work

- **Offer letter PDF:** the active offer letter template points to a file missing on this server (`uploads/document-templates/1/a2624763-2842-4013-8469-0f3cb3d0ea6e.pdf`). Offers still generate, but no PDF is made and they can only be recorded as sent by hand until it is re-uploaded under Admin > Document Templates.
- **Interview Process master:** two processes carry free-text employment types (`FULL`, `sdfghjk`). They look like test entries.
- **APP-2026-SEED-02:** has an interview on an inactive level and an approved selection, so it shows Generate Offer. It is seed data.
