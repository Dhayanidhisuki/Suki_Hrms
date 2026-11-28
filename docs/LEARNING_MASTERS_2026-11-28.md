# Learning masters — manufacturing rework (2026-11-28)

Suresh, after discussing with the client: the Learning module runs on the manufacturing cycle —
**skill matrix → gap → training (online or classroom) → score → level → gap closed** — and
everything is set in masters. This file covers the masters (step 1). The flow screens (Skill Matrix
grid, gap → training, practical sign-off task, score → level) come next.

## Masters → Learning (setup order)

| Menu | Tabs | Holds |
|---|---|---|
| Skills & Levels | Skill Levels · Skills · Competencies & Role Requirements | The level scale; each skill with **needs practical sign-off**, its **practical checklist**, **valid for N months** and **on expiry** (drop one level / flag); which role needs which level |
| Training Catalogue | Catalogue · Classroom Programs | Every training, online and classroom, with **skill** and **level step from → to** (`Course.skillFromLevelId` → `skillLevelOnCompletionId`; `TrainingProgram.fromLevelId` → `toLevelId`) |
| Assessment Setup | Score Bands · Online Course Settings · Question Bank · Practical Checklists | Score % → level (company default + per-skill override, `LearningScoreBand`); test rules; questions; checklists of type **Practical sign-off** |
| Learning Roles | — | Who may ASSIGN / REVIEW / SIGN_OFF: reporting manager (own team), department head (own department), login roles (all) — `LearningRoleRule`. No rows = defaults (HR/admin roles all; managers review + sign off own team) |
| Classroom Setup | Trainers · Venues · Providers · Methods · Mentors · Resources | Unchanged classroom masters, back on the menu |
| Learning Policy | — | Unchanged |

Rules (pure, tested): `src/lib/learning/skillRules.ts` — `bandsFor`, `levelForScore`, `cleanBands`
(higher score must give a higher level), `cleanRoleRules`.

Migration `20261128100000_learning_masters` (additive).

## Client answers this is built on (28 Nov)

1. Training type (online / classroom) is chosen per training → Catalogue "Type".
2. Course ↔ level mapping set in masters → Catalogue level step.
3. Score bands set in masters → Score Bands.
4. Practical sign-off explained with the welding example → Skills setting + Practical Checklists.
5. Who assigns — set in masters → Learning Roles.
6. Expiry — set in masters → Skills "valid for / on expiry".

## Flow wired (28 Nov, migration `20261128120000_learning_skill_flow`)

Logic: `src/lib/learning/skillFlow.ts`.
- **Skill Matrix → Grid** (`/learning/skill-grid`, old list kept as "Gap list"): employees × skills,
  cell = current / required, coloured by gap, dot = training under way. Click → rate the level,
  see what's under way, and assign a **matching training** from the catalogue (skill matches,
  "to" level above the current; "from" ≤ current is the best fit) to that employee or to
  everyone short on the skill. Online → enrolment (+ mail); classroom → an APPROVED training need
  for that program, which flows into classroom planning. KPIs: % met, open gaps, under way,
  skills only one person meets.
- **Learning Roles enforced**: ASSIGN (grid), REVIEW (Test Review), SIGN_OFF (sign-off screen).
  Department head = a manager with direct reports in their own department (the Department master
  has no head field).
- **Score → level**: on course completion the accepted final-test score (else the average test
  score) goes through Score Bands; no bands → the course's "to" level.
- **Practical sign-off** (Approvals → Learning → Practical Sign-off): a skill marked "needs
  practical sign-off" gets a PENDING check instead of the level; the supervisor ticks the skill's
  checklist (required items must be ticked) → Pass raises the level; Not yet needs a note.
- **Expiry**: hourly scheduler — a level older than the skill's validity drops one level or is
  flagged. Only levels reached/rated from now on carry a date (`levelAchievedAt`).

## Classroom on the same rules + sign-off mail (28 Nov)

- Classroom assessment pass (`promoteOnAssessmentPass`) and manager effectiveness rating
  (`promoteOnEffectiveness`) now go through `applyTrainingResult` for **skills**: score bands (else
  the program's "to" level), and practical sign-off when the skill needs it. Competencies keep
  the direct promotion (score bands are per skill).
- New mail `SKILL_SIGNOFF_DUE` (reporting manager + `hr-admin`) when a new practical check is
  created. Seed with `node scripts/seed-performance-learning-mail.mjs --apply --only=SKILL_SIGNOFF_DUE`.

## Auto-assign and My Skills (28 Nov, migration `20261128140000_learning_auto_assign`)

- **Who rates:** HR / Company Admin (anyone) or the reporting manager (own team) in Learning →
  Skill Matrix → click the cell → Rate the level. Passing training also raises it.
- **Auto-assign** (Masters → Learning → Training Catalogue → Auto-assign; off by default): on, a
  rating that leaves an employee below their job's level gets the best catalogue training — the
  published online course that starts at / below their level and goes above it; with "online,
  else classroom", an approved classroom need when no course fits. Due in N days. Runs after each
  skill rating and hourly (after expiry, so lapsed levels get their refresher). Gaps with training,
  a need or a sign-off already under way are left. Engine + gap rule: `src/lib/learning/skillGaps.ts`.
- **My Skills** (Services → My Skills, `/ess/my-skills`): each skill the job needs — level dots
  (current filled, required ringed), valid until / expired, and what is under way (course progress
  with Continue, classroom need, practical check); plus other skills the employee has.

## Still open

- Nothing from the masters list. Browser walk-through on demo data still to do.
