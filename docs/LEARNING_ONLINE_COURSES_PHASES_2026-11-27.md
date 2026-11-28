# Online Learning BRD — build phases (2026-11-27)

Source: "Suki HRMS: Online Learning BRD" (27 Nov 2026 draft). FR numbers below are the BRD's.
Each phase ships on its own and leaves the existing course flow working.

| Phase | What it builds | FRs | Status |
|---|---|---|---|
| 1 | Video watch % (only parts actually played), resume where stopped, lessons unlock in order, video lesson done only at the required %, YouTube Shorts/live links, YouTube referrer fix | FR-2 (links), FR-6–10 | **Built**, migration applied |
| 2 | Question sheet upload into Question Bank (row-by-row errors, nothing saved until clean), multi-correct / "all of the above", negative marks, scoring rules, Online Course Settings master (defaults), per-lesson test settings, 3 attempts | FR-3, FR-4, FR-16–18, FR-22, FR-41 | **Built**, migration applied |
| 3 | Protected test screen: rules first, full screen, tab/app/full-screen exit detect + warn + record, auto-submit at the exit limit, copy/paste/right-click blocked, Pluto off | FR-11–15 | **Built**, migration applied |
| 4 | HR / manager Test Review (accept, bulk accept, retest with reason, video % reset), final test, course completion rules, birthday-style celebration (incl. next visit), skill only after accepted final test, no certificate, review/retest mails, permissions | FR-19–29, FR-35 | **Built**, migration applied, mails seeded |
| 5 | Learning home, guided screens (rounded containers, press-down buttons, 0.2–0.3 s transitions, reduced motion), Pluto guide messages, learning report (employee × course → lessons), repeat every N months with a different video, uploaded video files | FR-30–34, FR-42 | **Built**, migration applied. Uploaded video files (FR-2) still wait on the size/format decision |
| 6 | Usability & flow wiring (Suresh's walkthrough, 28 Nov): every form carries what the user came from and uses pickers, never raw IDs; skill role requirements by designation; course ↔ skill level step in the main form; level-aware manual assign; time pickers; grouped session form; ⓘ guidelines on every non-obvious field; employee access closed on HR pages — see `docs/LEARNING_REVIEW_NOTES_2026-11-28.md` | — | **Built** 28 Nov — awaiting Suresh's review |
| 7 | Performance link: course ↔ competency/KPI/skill, weak appraisal suggests course, courses in appraisal screens, learning KPI, manager team view | FR-36–40 | **Built** 28 Nov — migration `20261128160000_learning_performance_link` written, not applied; awaiting review |

## Phase 1 — what changed

- **Schema (additive):** `CourseModule.requiredWatchPct` (null = 90); `CourseModuleProgress`
  gains `watchedSegmentsJson`, `watchPct`, `lastPositionSeconds`, `videoDurationSeconds`,
  `lastWatchAt`. Migration `20261127120000_learning_video_watch`.
- **Watch API:** `POST /api/my-courses/[enrollmentId]/modules/[moduleId]/watch` takes the played
  ranges and position; the server merges ranges (replays don't count twice), clamps to the
  duration, and caps growth by the wall-clock time since the last report (×2.5, for 2× playback).
  Reaching the required % completes the video lesson.
- **Order:** a lesson can be finished only when every earlier lesson is done (server-checked);
  the player shows later lessons locked. A video can no longer be "marked as done".
- **Player:** HTML5 video uses the browser's own played ranges; YouTube uses the IFrame API and
  counts a second only when playback moved forward by about one second. Resume seeks to the last
  position.

Not in phase 1: questions attached to the video lesson itself (done in phase 2).

## Phase 2 — what changed

- **Schema (additive):** `QuestionBank.negativeMarks`; `CourseModule.testGroupId`,
  `testSettingsJson`; new `OnlineCourseSetting` (company defaults) and `CourseTestAttempt`
  (frozen paper, answers, marks, %, result). Migration `20261127140000_learning_course_tests`.
- **Question sheet:** Masters → Learning → Question Bank → *Upload sheet* (template download).
  Every row is checked; any mistake → nothing saved, row-by-row list. Add to or replace a group.
  Correct = letter(s) (`B`, `A,B`); several letters → MULTI_SELECT, stored as a JSON array of
  option texts in `correctAnswer` (a single answer stays plain text, as assessments expect).
- **Online Course Settings** master (`/masters/learning/online-course-settings`): watch %,
  all/random N, shuffle, pass mark, attempts, time limit, exits before auto-submit (used in
  phase 3), show answers. A lesson overrides any of them in the course builder.
- **Lesson test:** a Video or Test lesson can draw from a Question Bank group. Video: the test
  opens at the watch %; the lesson is done at watch % **and** pass. Attempts are counted in
  total (3 = first + 2 retries); after the last fail the next lesson stays locked (retest is
  phase 4). Scoring per FR-16–18 (`src/lib/learning/courseTest.ts`, unit tested with the BRD's
  13/20 = 65 % example). A timer submits at zero; the server ignores answers sent >60 s late.
- Legacy inline quizzes (typed in the builder) keep working unchanged.

## Phase 3 — what changed

- **Schema (additive):** `CourseTestAttempt` gains `screenExits`, `screenExitsJson` (each exit:
  time + reason), `draftAnswersJson`, `flaggedForReview`, `flagReason`. Migration
  `20261127160000_learning_protected_test`.
- **Rules first:** the learner sees the rules and ticks "I understand" before Start.
- **Full screen:** the whole page goes full screen and the test covers it. Leaving it — tab or app
  switch, window blur, leaving full screen — is debounced (2 s, so one leave counts once),
  recorded on the server and warned ("This is warning 1 of 3"). At the limit the server submits
  the test with the saved answers and flags it for HR (`Left the test screen 3 times`).
- **Saved answers:** answers save 1.5 s after each change, so a resume or an auto-submit keeps
  them. A time-out uses them too (flagged "Submitted after the time limit").
- **Blocked inside the test:** copy, cut, paste, right-click, drag, text selection.
- **Pluto off:** `src/lib/learning/testMode.ts` flag; `AssistantWidget` renders nothing while on.
- **Limits (BRD §4):** a web page can detect leaving, not stop it; no screenshot / second-phone
  protection. Devices without full screen (iPhone) get the cover and detection, and the attempt
  logs `NO_FULLSCREEN` (not counted) so HR can see it.

## Phase 4 — what changed

- **Schema (additive):** `CourseTestAttempt` gains `round`, `reviewStatus`, `reviewedByUserId`,
  `reviewedAt`, `reviewNote`; `CourseModuleProgress.retestRound`; `CourseEnrollment.celebratedAt`;
  new `CourseRetest` (reason, lessons sent back to). Migration `20261127180000_learning_test_review`.
- **Final test:** new module type `FINAL_TEST` (Question Bank group required, must be last). It opens
  when every lesson is passed (lesson order). A course with a final test completes only when its
  pass is **accepted** (FR-26) — the linked skill is raised then (FR-29).
- **Test Review** (`/approvals/learning/test-review`, Approvals → Learning): every result, pass or
  fail, waits there. HR sees everyone, a reporting manager their direct reports; either decides
  alone. Filters: status, course, result, flagged; search by employee. Shows score, pass/fail,
  attempt (and retest round), video %, screen exits with times, flag reason. Many passes can be
  accepted at once (FR-20).
- **Retest** (reason required): the lesson's video % goes to 0, attempts start afresh (a new round),
  an open attempt is closed; earlier attempts stay. For a final test the reviewer ticks the lessons
  to watch again. A lesson retest also reopens a final test that was already passed. Not allowed
  once the course is completed (accept instead).
- **Mails:** `COURSE_TEST_REVIEW_DUE` (reporting manager + `hr-admin`) on every result;
  `COURSE_RETEST_ORDERED` (employee). Wording in `scripts/lib/performance-learning-mail-wording.mjs`;
  seeded 27 Nov with `node scripts/seed-performance-learning-mail.mjs --apply --only=COURSE_TEST_REVIEW_DUE,COURSE_RETEST_ORDERED`.
- **Learner:** retest banner with the reason; history shows accepted / retest; final-test pass says
  the course completes once accepted; a confetti celebration on completion, played at the next visit
  if they were away (courses completed from 27 Nov on).
- **Certificates:** left as the course's own optional setting (BRD: not required).

## Phase 5 — what changed

- **Schema (additive):** `Course.repeatEveryMonths`, `CourseModule.repeatUrl`, `CourseEnrollment.cycle`,
  `CourseModuleProgress.videoUrl`; new `CourseCycleHistory` and `CourseLearningDay`.
  Migration `20261127200000_learning_home_repeat`.
- **Learning home** (`/ess/learning`, Services → Learning): welcome with Pluto's next step (overdue or
  soonest due first), learning paths with % and time left, courses to continue, available courses
  (join), weekly online learning hours (8 weeks; video actually played + time in tests, India-time
  days), upcoming classroom sessions and course due dates, goals from the latest Performance goal
  sheet. Course cards open My Courses at that course (`?open=<enrolment>`).
- **Pluto guide** (`PlutoGuide`): first visit, before the video, before the test, passed, failed
  (attempts left / HR will review), retest ordered, final test open — one message, at most one
  button, never over a playing video or an open test.
- **Design:** `src/components/learning/learning.css` — press-down buttons, 0.25 s lesson / question
  transitions, unlock pop, skeleton loading; all off for reduced motion.
- **Course Progress report** (`/learning/course-progress`, Online Courses → Progress tab): one row per
  employee × course, expanding into lessons (video %, best score, attempts, retests, pass/fail,
  exits, last visit); Excel download (one line per lesson). API also serves a manager's team.
- **Repeating courses:** "Repeat every N months" on the course; the hourly learning scheduler reopens
  a completed run that many months later (new round, attempts afresh, due in 30 days, "course
  assigned" mail). A video lesson can name a different video for repeat rounds. Each finished run is
  kept in `CourseCycleHistory` with the video each lesson used. Certificate courses keep the
  existing re-certification flow instead.

## Learner UI refresh (27 Nov, after phase 5)

Suresh found the learner screens too plain. Shared pieces in `src/components/learning/LearnUI.tsx`
(+ `learning.css`): course covers (the first video lesson's YouTube thumbnail, else a gradient chosen
from the title with a category icon), a progress ring (native `<progress>` + conic gradient),
stat tiles, course cards (cover, chips, lessons/minutes, next lesson, progress, big press-down
button, hover lift, staggered entry), and a lesson path (numbered nodes joined by a line — done
green, current pulsing, later ones locked).
- **My Courses:** tabs In progress / Not started / Completed / Explore with card grids; the course
  player has a cover banner with chips, lessons done, time left, due date and a progress ring; the
  lesson path on the left; the lesson in a rounded panel with an "Up next" box.
- **Learning home:** gradient welcome banner with streak and overall-progress ring, Pluto's next
  step, four stat tiles (streak, hours this week, completed, overdue), path cards with rings,
  "Continue learning" and "Explore courses" card grids.
- **Test:** options carry A/B/C/D letter badges.
- New data: `streakDays` and `overallPct` on the learning home; each course / catalogue item carries
  its first video URL for the cover.

## Lesson file upload + builder pipeline (27 Nov)

- **Upload** (decided 27 Nov): video MP4 / WebM up to 500 MB; documents PDF / PPT(X) / DOC(X) up to
  50 MB. The request proxy buffers only 10 MB of a body, so `LessonFileUpload` sends 8 MB pieces
  (`/api/courses/[id]/media` start → `…/media/[uploadId]?offset=` pieces → POST complete; magic-byte
  check; `src/lib/learning/courseMedia.ts`). Files land in `uploads/courses/<companyId>/<courseId>/`,
  served by `/api/uploads/courses/…` to HR/admin or employees enrolled in that course, streamed with
  Range (video seeking). Unfinished uploads are cleared after 24 h. The `uploads/` folder must be on
  persistent storage in deployment.
- **Pipeline** (`CoursePipeline`) at the top of the course builder: New course → Add lessons →
  Upload questions (warns about tests without questions) → Publish (blocked until they have them)
  → Assign. "Upload questions" opens the sheet upload in place, creates a group named after the
  course and lesson, and attaches it to that lesson.

## Menus trimmed to the BRD (27 Nov)

Suresh: too many Learning menus; keep what the BRD uses, delete the rest. Done in
`src/components/layout/navigation.ts` only — pages and APIs are untouched and still open by URL.
- **Learning:** Training Dashboard · Online Courses (Courses, Learning Paths, Course Progress) ·
  Skill Matrix · Training Needs.
- **Masters → Learning:** Online Course Setup (Question Bank, Online Course Settings) · Skills &
  Competency (Skills, Skill Levels, Competencies).
- Off the menu: Sessions, Nominations, Yearly / Monthly Plan, Assessments, Effectiveness, Certificates,
  Induction, OJT, Compliance, External, IDP, Recommendations, Training Reports, Audit Trail, Skill
  Coverage; Training Setup (programs, trainers, mentors, venues, providers, methods, resources),
  Certification Types, Checklists, Policies, Budgets, Documents, Industry Setup.
- Unchanged: Approvals → Learning (Nomination Approval, Test Review); Services → My Trainings,
  Learning, My Courses.
- Also off the menu: Approvals → Learning → Nomination Approval; Services → My Trainings.
- 28 Nov: classroom back on the menu (client trains classroom + online): Learning → Classroom Training (Sessions, Nominations, Yearly/Monthly Plan, Assessments, Effectiveness, Certificates), Training Reports (Reports, Skill Coverage, Audit Trail); Approvals → Nomination Approval; Services → My Trainings.

## Phase 6 — usability & flow wiring (28 Nov)

From Suresh's walkthrough (`docs/LEARNING_REVIEW_NOTES_2026-11-28.md`, points 1–12).

- **No raw IDs:** Nominations (session select, several employees at once), Training Needs, IDP, Resources,
  Sessions (department, employees, resources) use name pickers; lists show names.
- **Pre-filled from where you came:** Sessions row → **Nominate** (`/learning/nominations?scheduleId=`);
  Training Needs `?employeeId=&skillId=&currentLevelId=&requiredLevelId=&programId=`; IDP
  `?employeeId=&skillId=&targetLevelId=`; Add Schedule `?programId=`.
- **Skill requirements by Department / Designation / Grade** on Competencies & Role Requirements; Job Role
  no longer offered (old values kept, shown read-only).
- **Course form:** difficulty "Level" removed; Skill + "takes the employee from → to" in the main form
  (to > from); lists show "CNC · L1 → L2".
- **Level-aware Assign:** each employee shows their level of the course's skill; people already at the
  "to" level are marked and warned about (refresher still allowed).
- **Session form:** time pickers (HH:mm), end after start, duration filled from the times, grouped order,
  venue / meeting link by method, mentor details only when a mentor is chosen. Edit no longer wipes
  duration, venue, trainer etc. (they were not loaded before).
- **Guidelines:** `FieldDef.info` → ⓘ tooltip (`src/components/ui/InfoTip.tsx`) on non-obvious fields,
  "How this works" lines on Learning pages.
- **Reading / link / document lessons with a quiz** show the questions under the text (point 5).
- **Access (point 6):** `/learning/*` pages need an HR permission (`HR_ONLY_PAGE_RULES` in `src/proxy.ts`);
  employees use /ess, managers /approvals/learning. Employee-facing notification links now open
  `/ess/my-trainings`, `/ess/my-skills` or `/approvals/learning/nominations`.

## Phase 7 — Performance link (28 Nov)

Logic: `src/lib/learning/performanceLink.ts` (pure parts tested, `tests/unit/learning-performance-link.test.ts`).

- **Masters → Learning → Performance Link** (`/masters/learning/performance-link`, table
  `LearningPerformanceLink`): appraisal KPI (by code) or competency (by code) → skill + level needed.
- **Weak appraisal → skill gap:** when HR finalises an appraisal, a competency rated ≤ 2/5 or a KPI < 60% of
  target that is linked, for someone below the level, becomes a training need **with** skill, current →
  required level, best classroom program and the suggested online course (named in the reason). With
  Auto-assign on, that course is assigned at once (due in the auto-assign days). Unlinked weak items keep the
  old text-only need. (`createAppraisalNeeds` in `src/lib/learning/automation.ts`.)
- **Learning in the appraisal screens:** Team Assessment and HR Finalisation show "Learning this cycle" —
  courses (progress, final score, overdue), classroom training, skills have / job needs, open needs
  (`AppraisalLearningPanel`, `GET /api/learning-summary?employeeId=`; HR, the employee, their manager and
  the manager's manager only). Information only — it does not change the score.
- **Learning KPI:** "on-time courses" = courses due in the period finished by the due date (shown in the
  panel and team view). Not yet usable as a KPI inside the goal sheet's score — needs a decision on how a
  KPI reads its actual from Learning.
- **Manager team view:** My Dashboard → **Team Learning** (`/ess/team-learning`, `?team=1`): each direct
  report's skills below job level, courses in progress / overdue / done, classroom count, open needs,
  on-time %; click for the full panel.
