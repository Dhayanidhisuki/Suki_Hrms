# Learning & Development — Manufacturing & IT enhancement (2026-11-16)

## Why
The Learning module had every screen (TNA, yearly / monthly plan, calendar, nominations,
attendance, assessments, certificates, skill matrix…) but the stages were not connected
and there was no starter content per industry. Research (AS9100 / ISO 9001 clause 7.2
guidance, IATF skill-matrix practice, ILUO / TWI, SAP SuccessFactors, TalentLMS, Docebo,
Keka, Darwinbox, Zoho) ranked the gaps:

| Gap | Manufacturing | IT |
|---|---|---|
| Certificate expiry → re-training | 1 | 3 |
| Skill-matrix gap → training need | 2 | 4 |
| Approved need → plan line → session | 3 | 5 |
| Cross-training coverage (qualified per skill vs target) | 4 | – |
| Appraisal result → training need | 9 | 1 |
| Courses / learning paths / e-learning | 10 | 1 (not built — needs new tables) |

KUN's own forms were used as the manufacturing seed: Annual Training Calendar 2025-26
(topics, competency- vs awareness-based), Skill Matrix — STORE (14 skills, required /
available / gap), Training Needs Identification form.

## What was built (no database changes)
1. **Industry Setup** — Learning → Competency → Industry Setup (`/learning/industry-setup`).
   Manufacturing: ILUO-style 4-level scale (I Instructed → L Learning → U Qualified
   [supervisor + QA sign-off] → O Trainer), 37 skills in 5 department tracks (Production,
   Quality, Maintenance, Stores, Engineering), 14 programs from the KUN calendar with
   validity (FOD 12 m, fire safety 12 m, stamps 12 m, MSA 24 m…), 24 h/year.
   IT: 5-level scale (Novice → Expert), 20 skills in 4 tracks, compliance (POSH, InfoSec,
   DPDP, code of conduct — 12 m), AWS 36 m / Azure 12 m, 40 h/year.
   Each track is mapped to a company department → SkillRequirement at the qualified level,
   so the Skill Matrix shows gaps. Existing level scale is kept. Idempotent by code.
   Source: `src/lib/learning/industryLibrary.ts`.
2. **Gap → need** — Skill Matrix → "Create training needs (N)": the gap rows on screen
   (filters applied) become SUBMITTED needs (SKILL_GAP / COMPETENCY_GAP), with the program
   linked to the skill, priority HIGH for gaps ≥ 2. Skips employees with an open need.
   A plain-Employee reporting manager can do it for their own team only.
3. **Needs → plan** — Training Plan → "Add approved needs (N)": approved needs with a
   program, grouped one line per program (target employees, participant count, cost per
   head × people, `tnaReference = TNA:ids`) into a Draft / Returned plan; needs → PLANNED.
4. **Plan line → session** — "Schedule" on a line of an Approved plan: creates the
   TrainingSchedule (linked to the line) and Approved nominations for its target
   employees; line → SCHEDULED. Refuses a second session for the same line.
5. **Expiry → re-training** — Certificates → "Raise re-training needs (≤ 60 days)" and the
   learning scheduler daily: expired / expiring certificates → REFRESHER, mandatory needs
   (`tnaReference = CERT-<id>`), skipping people with an open need for that program.
6. **Skill Coverage** — Learning → Competency → Skill Coverage: per skill, qualified (≥ L3),
   trainers (≥ L4), still learning, vs target 3; flags nobody-qualified / single point of
   failure / below target / no trainer; department filter.
7. **Appraisal → need** — when a Performance goal set completes (HR finalise, or manager
   submit on a Self → Manager chain): each competency rated ≤ 2 and each KPI below 60 %
   achievement becomes a PERFORMANCE need (`tnaReference = PMS-<set>-…`).

Also fixed: Training Plan opened with year "2026" which never matches plan years like
"2026-27", so the line list was always empty — it now defaults to the current financial
year and reads a typed "2026" as "2026-27".

APIs: `/api/learning-automation/{library,gap-needs,plan-needs,schedule-line,recert-needs,coverage}`
(learningAuth + HR / L&D admin check; gap-needs also allows a manager for own reports;
added to the proxy's Learning gate). Logic: `src/lib/learning/automation.ts`.

## Fixed alongside (from the Performance hand-over)
- A plain-Employee manager can now request a KPI target revision: Performance → Tracking →
  KPI Entry → open a person → "Revise target" (before their self-assessment is submitted).
- `/api/ess/location` GET answers "tracking off" (200) for a login with no employee record
  instead of 403, so the HR / admin console no longer fills with errors.
- Performance Incentive page: the "Go to Performance Incentive Approval" link uses `<Link>`.

## Verified
End-to-end on hrmsdemo through the API (import → matrix gaps → 20 needs → approve 6 →
plan lines → plan approve → session with 2 approved nominees → test certificate → re-
training need → coverage → appraisal needs from a finished appraisal), each repeat run
idempotent, permission refusals checked. Screens checked in the browser. All test rows
deleted by id; policy hours restored to 16. Type-check, lint, 110 security tests,
40 unit tests pass.

## Courses, learning paths & e-learning (added later the same day)
Migration `20261116180000_learning_courses` (additive: Course, CourseModule, LearningPath,
LearningPathCourse, CourseEnrollment, CourseModuleProgress) — **applied to hrmsdemo only**.
- Learning → Training → **Courses** (`/learning/courses`): course with ordered modules —
  Video (YouTube embedded / file URL), Document, Link, Text, Quiz (multiple choice, pass
  mark, graded on the server; answers never sent to learners). Draft → publish → assign to
  employees and / or a department with a due date; learner progress list.
- Learning → Training → **Learning Paths** (`/learning/learning-paths`): ordered published
  courses, assigned in one go (enrols every course).
- Services → **My Courses** (`/ess/my-courses`): assigned courses grouped by path, progress,
  course player (mark module done / take quiz), catalogue to self-enrol.
- On completion: TrainingHistory (method E-LEARNING, hours from estimated minutes), optional
  certificate (validity months), and — only with every quiz passed — the linked skill is
  raised to the chosen level (open skill-gap needs resolved).
- Logic `src/lib/learning/courses.ts`, `courseInput.ts`, `assignTargets.ts`; APIs
  `/api/courses`, `/api/learning-paths`, `/api/my-courses` (proxy Learning gate; learners
  may only write their own progress).

## Manager access (same day)
- Skill Matrix and Skill Coverage are in the menu for a reporting manager with the plain
  Employee role (Learning module self-service view), and stay visible for HR.
- `/api/skill-matrix` GET: non-HR callers only get their direct reports (or their own
  record) — it used to return the whole company to any signed-in login. POST: HR / admin,
  or the employee's direct reporting manager (never the employee).
- Coverage API: managers get coverage across their own direct reports.

## Mail notifications (added 2026-11-17)
- Session created from a yearly-plan line, and a nomination's final approval → each
  attendee gets `TRAINING_SCHEDULED` (program, date, time, venue) — the approval mail
  already promised it.
- E-learning (`src/lib/learning/courseNotify.ts`): `COURSE_ASSIGNED` (HR assigns; not on
  self-enrol), `LEARNING_PATH_ASSIGNED` (one mail per path), `COURSE_COMPLETED` (learner +
  manager, certificate no.), `COURSE_RECERT_DUE` (course reopened for an expiring certificate).
- Wording: `scripts/seed-performance-learning-mail.mjs --apply` (together with Performance).
  Until applied on a database the new course events stay switched off there.

## Next (not built)
SCORM upload / file storage for course content, OJT dual
sign-off (supervisor + QA) updating the skill level, skill level drop when a certificate
expires, sponsorship / bond tracking feeding F&F, training-hours dashboard.
