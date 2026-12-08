/**
 * Default wording for the Performance and e-learning mail events (raised by
 * src/lib/performance/notify.ts and src/lib/learning/courseNotify.ts). Used by
 * scripts/seed-performance-learning-mail.mjs and checked by
 * tests/unit/performance-learning-mail.test.ts (every mail renders, no stray placeholders).
 * Pure data — no database.
 */

const SIGN = '\n\nRegards,\n{{Company.Name}}\nSupport: {{System.SupportEmail}}';
const HELLO = 'Dear {{Recipient.FirstName|default:Colleague}},\n\n';

const GOAL_FIELDS = ['Goal.Cycle', 'Goal.CycleCode', 'Goal.CycleEnd', 'Goal.Template', 'Goal.KraCount', 'Goal.KpiCount', 'Goal.DueDate',
  'Goal.EmployeeRemark', 'Goal.ReturnRemark', 'Goal.ReturnedTo', 'Goal.ReturnedBy', 'Goal.Score', 'Goal.KpiScore', 'Goal.CompetencyScore',
  'Goal.Grade', 'Goal.Rating', 'Employee.FullName', 'Employee.Code', 'Requester.FullName'];
const REV_FIELDS = ['Revision.Kpi', 'Revision.Kra', 'Revision.Cycle', 'Revision.Unit', 'Revision.OldTarget', 'Revision.NewTarget',
  'Revision.EffectiveFrom', 'Revision.Reason', 'Revision.RejectionReason', 'Employee.FullName', 'Employee.Code', 'Requester.FullName'];
const COURSE_FIELDS = ['Course.Title', 'Course.Path', 'Course.PathCourses', 'Course.Modules', 'Course.Minutes', 'Course.Mandatory',
  'Course.DueDate', 'Course.Certificate', 'Course.Lesson', 'Course.Result', 'Course.Score', 'Course.Attempt', 'Course.ScreenExits',
  'Course.RetestReason', 'Course.RetestLessons', 'Course.Skill', 'Course.FromLevel', 'Course.ToLevel', 'Employee.FullName', 'Employee.Code'];

const perf = (code, name, recipients, category, subject, body) =>
  ({ code, name, moduleCode: 'PERF', recipients, category, optional: code.startsWith('PMS_KPI_') ? REV_FIELDS : GOAL_FIELDS, subject, body: HELLO + body + SIGN });
const course = (code, name, recipients, category, subject, body) =>
  ({ code, name, moduleCode: 'TRDV', recipients, category, optional: COURSE_FIELDS, subject, body: HELLO + body + SIGN });

export const EVENTS = [
  // ── Performance: goal setting ────────────────────────────────────────────
  perf('PMS_GOALS_ASSIGNED', 'Goals assigned', 'SUBJECT_EMPLOYEE', 'TRANSACTIONAL',
    'Your goals for {{Goal.Cycle|default:the new cycle}} are ready',
    'Your goals for the {{Goal.Cycle|default:new}} performance cycle have been assigned by {{Requester.FullName|default:your manager}}.\n\n' +
    'Goal sheet : {{Goal.Template|default:—}}\nKRAs       : {{Goal.KraCount|default:—}}\nKPIs       : {{Goal.KpiCount|default:—}}\n\n' +
    'Please go through them and Accept, or Return them with a remark if something needs to change.\n\nOpen My Goals: {{Link.RequestDetail}}'),
  perf('PMS_GOALS_ACCEPTED', 'Goals accepted by the employee', 'SUBJECT_MANAGER_L1', 'INFORMATIONAL',
    '{{Employee.FullName|default:Your team member}} accepted the goals — {{Goal.Cycle|default:—}}',
    '{{Employee.FullName|default:Your team member}} ({{Employee.Code|default:—}}) has accepted the goals for {{Goal.Cycle|default:the cycle}}.\n\n' +
    'Monthly KPI actuals can now be entered under Performance → Monthly KPI Entry.\n\nGoal Assignment: {{Link.RequestDetail}}'),
  perf('PMS_GOALS_RETURNED', 'Goals returned by the employee', 'SUBJECT_MANAGER_L1', 'TRANSACTIONAL',
    'Goals returned by {{Employee.FullName|default:your team member}} — {{Goal.Cycle|default:—}}',
    '{{Employee.FullName|default:Your team member}} ({{Employee.Code|default:—}}) has sent back the goals for {{Goal.Cycle|default:the cycle}}.\n\n' +
    'Their remark:\n"{{Goal.EmployeeRemark|default:—}}"\n\nPlease revise the goals and assign them again from Goal Assignment: {{Link.RequestDetail}}'),
  // ── Performance: assessment ──────────────────────────────────────────────
  perf('PMS_SELF_ASSESSMENT_DUE', 'Self-assessment open', 'SUBJECT_EMPLOYEE', 'TRANSACTIONAL',
    'Your self-assessment for {{Goal.Cycle|default:the cycle}} is open',
    'The appraisal for {{Goal.Cycle|default:the cycle}} has started. Please rate yourself against each KPI and competency and submit your self-assessment.\n\n' +
    'Submit by : {{Goal.DueDate|date:dd-MMM-yyyy|default:—}}\n\nAfter this date your manager may complete the assessment without it.\n\nOpen My Assessment: {{Link.RequestDetail}}'),
  perf('PMS_MANAGER_ASSESSMENT_DUE', 'Manager assessment due', 'SUBJECT_MANAGER_L1', 'TRANSACTIONAL',
    'Your assessment is needed — {{Employee.FullName|default:team member}} ({{Goal.Cycle|default:—}})',
    'The appraisal of {{Employee.FullName|default:your team member}} ({{Employee.Code|default:—}}) for {{Goal.Cycle|default:the cycle}} is now waiting for your assessment.\n\n' +
    'Please rate each KPI and competency and submit.\n\nOpen Team Assessment: {{Link.RequestDetail}}'),
  perf('PMS_REVIEWER_ASSESSMENT_DUE', 'Reviewer assessment due', '', 'TRANSACTIONAL',
    'Review needed — {{Employee.FullName|default:appraisal}} ({{Goal.Cycle|default:—}})',
    'The manager has assessed {{Employee.FullName|default:an employee}} ({{Employee.Code|default:—}}) for {{Goal.Cycle|default:the cycle}}. As the reviewer, please check the ratings and submit your review.\n\n' +
    'Open Team Assessment: {{Link.RequestDetail}}'),
  perf('PMS_HR_FINALIZATION_DUE', 'Appraisal ready for HR finalisation', 'ROLE:hr-admin', 'TRANSACTIONAL',
    'Ready to finalise — {{Employee.FullName|default:appraisal}} ({{Goal.Cycle|default:—}})',
    'The appraisal of {{Employee.FullName|default:an employee}} ({{Employee.Code|default:—}}) for {{Goal.Cycle|default:the cycle}} has completed all review stages and is ready for HR finalisation.\n\n' +
    'Open HR Finalisation: {{Link.RequestDetail}}'),
  perf('PMS_ASSESSMENT_SENT_BACK', 'Assessment sent back', '', 'TRANSACTIONAL',
    'Appraisal sent back to you — {{Employee.FullName|default:—}} ({{Goal.Cycle|default:—}})',
    'The appraisal of {{Employee.FullName|default:the employee}} for {{Goal.Cycle|default:the cycle}} has been sent back by the {{Goal.ReturnedBy|default:next stage}} to the {{Goal.ReturnedTo|default:previous}} stage.\n\n' +
    'Remark:\n"{{Goal.ReturnRemark|default:—}}"\n\nPlease update and submit it again: {{Link.RequestDetail}}'),
  perf('PMS_APPRAISAL_COMPLETED', 'Appraisal completed — final rating', 'SUBJECT_EMPLOYEE,SUBJECT_MANAGER_L1', 'TRANSACTIONAL',
    'Appraisal completed — {{Employee.FullName|default:—}} ({{Goal.Cycle|default:—}})',
    'The appraisal of {{Employee.FullName|default:the employee}} for {{Goal.Cycle|default:the cycle}} has been completed.\n\n' +
    'Final score      : {{Goal.Score|default:—}} %\nRating           : {{Goal.Grade|default:—}} {{Goal.Rating|default:}}\nKPI score        : {{Goal.KpiScore|default:—}} %\nCompetency score : {{Goal.CompetencyScore|default:—}} %\n\n' +
    'Details: {{Link.RequestDetail}}'),
  // ── Performance: KPI target revisions ────────────────────────────────────
  perf('PMS_KPI_REVISION_REQUESTED', 'KPI target revision requested', 'ROLE:hr-admin', 'TRANSACTIONAL',
    'KPI target change requested — {{Employee.FullName|default:—}}',
    '{{Requester.FullName|default:A manager}} has asked to change a KPI target for {{Employee.FullName|default:an employee}} ({{Employee.Code|default:—}}).\n\n' +
    'KPI     : {{Revision.Kpi|default:—}} ({{Revision.Kra|default:—}})\nCycle   : {{Revision.Cycle|default:—}}\nTarget  : {{Revision.OldTarget|default:—}} → {{Revision.NewTarget|default:—}} {{Revision.Unit|default:}}\nFrom    : {{Revision.EffectiveFrom|date:dd-MMM-yyyy|default:—}}\nReason  : {{Revision.Reason|default:—}}\n\n' +
    'Approve or reject it under KPI Revisions: {{Link.RequestDetail}}'),
  perf('PMS_KPI_REVISION_APPROVED', 'KPI target revision approved', 'SUBJECT_EMPLOYEE', 'TRANSACTIONAL',
    'KPI target changed — {{Revision.Kpi|default:KPI}}',
    'The KPI target change for {{Employee.FullName|default:the employee}} has been approved.\n\n' +
    'KPI     : {{Revision.Kpi|default:—}}\nTarget  : {{Revision.OldTarget|default:—}} → {{Revision.NewTarget|default:—}} {{Revision.Unit|default:}}\nFrom    : {{Revision.EffectiveFrom|date:dd-MMM-yyyy|default:—}}\n\n' +
    'The new target applies to this cycle\'s assessment.'),
  perf('PMS_KPI_REVISION_REJECTED', 'KPI target revision rejected', '', 'TRANSACTIONAL',
    'KPI target change not approved — {{Revision.Kpi|default:KPI}}',
    'Your request to change the KPI target for {{Employee.FullName|default:the employee}} was not approved.\n\n' +
    'KPI     : {{Revision.Kpi|default:—}}\nAsked   : {{Revision.OldTarget|default:—}} → {{Revision.NewTarget|default:—}} {{Revision.Unit|default:}}\nReason  : {{Revision.RejectionReason|default:—}}\n\n' +
    'The original target stays. Goal Assignment: {{Link.RequestDetail}}'),
  // 360 feedback (2026-12-08): the rater is named per mail (EMPLOYEE:<code>).
  perf('PMS_FEEDBACK_REQUESTED', '360 feedback requested', '', 'TRANSACTIONAL',
    'Your feedback is requested — {{Employee.FullName|default:a colleague}}',
    'You have been asked to give feedback on {{Employee.FullName|default:a colleague}} for the {{Goal.Cycle|default:appraisal}} appraisal.\n\n' +
    'It takes about two minutes: rate a few points from 1 to 5. The employee will not see your name.\n' +
    'Please answer by : {{Goal.DueDate|date:dd-MMM-yyyy|default:as soon as you can}}\n\n' +
    'Give feedback: {{Link.RequestDetail}}'),
  // ── Learning: e-learning ────────────────────────────────────────────────
  course('COURSE_ASSIGNED', 'E-learning course assigned', 'SUBJECT_EMPLOYEE', 'TRANSACTIONAL',
    'New course for you: {{Course.Title|default:e-learning course}}',
    'A new e-learning course has been assigned to you.\n\nCourse    : {{Course.Title|default:—}}\nModules   : {{Course.Modules|default:—}}\nTime      : about {{Course.Minutes|default:—}} minutes\nMandatory : {{Course.Mandatory|default:No}}\nComplete by : {{Course.DueDate|date:dd-MMM-yyyy|default:no due date}}\n\n' +
    'Start it under Services → My Courses: {{Link.RequestDetail}}'),
  course('LEARNING_PATH_ASSIGNED', 'Learning path assigned', 'SUBJECT_EMPLOYEE', 'TRANSACTIONAL',
    'New learning path for you: {{Course.Path|default:learning path}}',
    'A learning path has been assigned to you.\n\nPath      : {{Course.Path|default:—}}\nCourses   : {{Course.PathCourses|default:—}}\nComplete by : {{Course.DueDate|date:dd-MMM-yyyy|default:no due date}}\n\n' +
    'Work through the courses in order under Services → My Courses: {{Link.RequestDetail}}'),
  course('COURSE_COMPLETED', 'E-learning course completed', 'SUBJECT_EMPLOYEE,SUBJECT_MANAGER_L1', 'INFORMATIONAL',
    'Course completed: {{Course.Title|default:e-learning course}} — {{Employee.FullName|default:—}}',
    '{{Employee.FullName|default:The learner}} has completed the e-learning course "{{Course.Title|default:—}}".\n\nCertificate : {{Course.Certificate|default:none for this course}}\n\n' +
    'It has been added to the training history. My Courses: {{Link.RequestDetail}}'),
  course('COURSE_RECERT_DUE', 'Course re-certification due', 'SUBJECT_EMPLOYEE,SUBJECT_MANAGER_L1', 'REMINDER',
    'Re-certification due: {{Course.Title|default:e-learning course}} — {{Employee.FullName|default:—}}',
    'The certificate from the course "{{Course.Title|default:—}}" for {{Employee.FullName|default:the learner}} is expiring, so the course has been opened again.\n\n' +
    'Complete it again by : {{Course.DueDate|date:dd-MMM-yyyy|default:—}}\n\nA new certificate is issued on completion. My Courses: {{Link.RequestDetail}}'),
  // Online course tests (Online Learning BRD FR-19–23, FR-35).
  course('COURSE_TEST_REVIEW_DUE', 'Course test result waiting for review', 'SUBJECT_MANAGER_L1,ROLE:hr-admin,ROLE:company-admin', 'TRANSACTIONAL',
    'Test result to review: {{Employee.FullName|default:—}} — {{Course.Title|default:e-learning course}}',
    '{{Employee.FullName|default:An employee}} ({{Employee.Code|default:—}}) has a test result waiting for your review.\n\n' +
    'Course      : {{Course.Title|default:—}}\nLesson      : {{Course.Lesson|default:—}}\nResult      : {{Course.Result|default:—}} ({{Course.Score|default:—}})\n' +
    'Attempt     : {{Course.Attempt|default:—}}\nScreen exits: {{Course.ScreenExits|default:0}}\n\n' +
    'Accept the result or order a retest under Approvals → Learning → Test Review: {{Link.RequestDetail}}'),
  course('COURSE_RETEST_ORDERED', 'Course retest ordered', 'SUBJECT_EMPLOYEE', 'TRANSACTIONAL',
    'Retest ordered: {{Course.Lesson|default:lesson}} — {{Course.Title|default:e-learning course}}',
    'A retest has been ordered for you.\n\nCourse : {{Course.Title|default:—}}\nTest   : {{Course.Lesson|default:—}}\nReason : {{Course.RetestReason|default:—}}\n' +
    'Watch again : {{Course.RetestLessons|default:the lesson video}}\n\n' +
    'Watch the video again, then retake the test. Your attempts start afresh. My Courses: {{Link.RequestDetail}}'),
  course('SKILL_SIGNOFF_DUE', 'Practical skill check waiting', 'SUBJECT_MANAGER_L1,ROLE:hr-admin', 'TRANSACTIONAL',
    'Practical check: {{Employee.FullName|default:—}} — {{Course.Skill|default:skill}}',
    '{{Employee.FullName|default:An employee}} ({{Employee.Code|default:—}}) has finished training and is ready for a practical check on the shop floor.\n\n' +
    'Skill    : {{Course.Skill|default:—}}\nLevel    : {{Course.FromLevel|default:—}} → {{Course.ToLevel|default:—}}\nTraining : {{Course.Title|default:—}}\nScore    : {{Course.Score|default:—}}\n\n' +
    'Watch them do the job, tick the checklist, and pass or say what to practise under Approvals → Learning → Practical Sign-off: {{Link.RequestDetail}}'),
];
