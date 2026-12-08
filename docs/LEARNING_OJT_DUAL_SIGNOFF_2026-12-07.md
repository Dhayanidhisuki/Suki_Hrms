# Learning — OJT with supervisor + QA sign-off (spec, 2026-12-07)

Status: **D1–D3 and D8 decided by Suresh on 2026-12-07** (all as suggested). D4–D7 still open. Nothing built yet.

## 1. How it works today

| Piece | Today |
|---|---|
| OJT assignment (`OjtAssignment`, Learning → Other Programs → OJT) | Employee + mentor/trainer + **competency or training program** + dates + checklist + observation. HR marks it COMPLETED (one `signOffByUserId`). |
| What completion does (`applyOjtCompletion`, `src/lib/learning/practicalOutcomes.ts`) | Writes training history, then raises the **program's** skill/competency to the program's "to" level (or one up). |
| Skill with "needs practical sign-off" (`Skill.practicalSignOff`) | Instead of raising, creates a `SkillSignOff` PENDING row. The supervisor ticks the skill's practical checklist in Approvals → Learning → Practical Sign-off. PASS raises the level; FAIL needs a note. |
| Who signs off | Learning Roles master, action `SIGN_OFF` (a login role, reporting manager, or department head). |

Gaps found:
- OJT has **no skill field**. A skill is reached only through a training program, so HR can't say "OJT for CNC Operation, L2 → L3" directly.
- Only **one** sign-off step. No QA check.
- A sign-off raised from an OJT is recorded with source `CLASSROOM` (wrong label in history and reports).
- A FAILED check is the end of the road. Nothing tells anyone to re-train or re-check.
- The OJT record itself is signed off by one person, and the practical check by another. Together that is two steps, but not the supervisor → QA chain the plant needs.

## 2. Target flow

```
HR / supervisor assigns OJT  (employee, skill, from → to level, mentor, dates)
        │
Mentor trains on the floor; logs days / observations (optional)
        │
Mentor marks "Ready for check"
        │
SUPERVISOR CHECK — ticks supervisor items on the skill's checklist
        ├─ Not yet (note required) → back to mentor, OJT stays in progress
        └─ Pass
             │
             ├─ skill does NOT need QA → level raised, OJT completed
             └─ skill needs QA
                    │
               QA CHECK — ticks QA items (quality / safety / first-piece)
                    ├─ Send back (note) → supervisor check again
                    ├─ Fail (note) → OJT back to mentor, re-check later
                    └─ Pass → level raised, OJT completed, certificate (if set)
```

Courses and classroom training that end in a practical check use the **same two steps**. Only the source label differs (COURSE / CLASSROOM / OJT).

## 3. Masters changes

**Skill master** (Masters → Learning → Skills), next to "needs practical sign-off":
- **Needs QA sign-off**: on/off, available only when practical sign-off is on.
- **QA from level**: optional, e.g. L3. Lower levels need only the supervisor. Blank = every level.

**Practical checklist items** (Training Checklist): each item gets **Checked by: Supervisor / QA**.
Example, CNC Operation:
- Supervisor: machine start-up sequence, tool change, reads drawing, cycle without help
- QA: first-piece dimensions within tolerance, measuring instrument use, defect identification, 5S at station

**Learning Roles master**: new action **QA_SIGN_OFF**, with the same "who" options as today (a login role such as "QA Engineer", or department head). It is configured alongside Assign / Review / Sign-off.

## 4. Screens

**OJT form (Learning → OJT)**
- New fields: **Skill** (picker) and **From level → To level**. From is filled from the employee's current level. To defaults to the job's required level.
- Competency / program stay, for older and non-skill OJT.
- The list gets a **Stage** column: In training · Ready for check · Supervisor check · QA check · Completed · Sent back.
- Mentor's **Daily log** (optional): date, hours, what was practised. This feeds the training-hours dashboard.

**Approvals → Learning → Practical Sign-off**: tabs **Supervisor check** and **QA check**. Each person sees only the tab their role allows.
- Each row shows the employee (name + code), skill, current → proposed level, source (OJT / course / classroom), mentor, and days in stage.
- The QA tab also shows what the supervisor ticked, their name, date and note (read-only).
- Buttons: **Pass**, **Not yet** (supervisor) / **Send back**, **Fail** (QA). A note is required on anything other than Pass.
- Optional **photo / file** per check (first-piece report, job card), stored with the sign-off.

**Employee (ESS → My Skills)**: under way shows "Supervisor check pending" / "QA check pending" / "Sent back: <note>".

**Skill Matrix cell**: the history shows both sign-offs (who, when).

## 5. Rules

1. The same person cannot do both the supervisor and the QA check for one employee and skill.
2. The level goes up only after the last required check passes. Expiry (`levelAchievedAt`) counts from that date.
3. While a check is open, auto-assign leaves that skill alone (as today).
4. QA "Send back" reopens the supervisor check. Ticks are kept and the supervisor can change them. "Fail" sends the OJT back to the mentor and closes this check. The next "Ready for check" opens a new one.
5. Mails: supervisor check due (existing `SKILL_SIGNOFF_DUE`), **QA check due** (new), **sent back / failed** to mentor + supervisor, **level raised** to the employee.
6. Overdue reminder: a check open more than N days (company setting, default 3) is reminded daily to the checker and HR.
7. Report: Learning → Reports → **Practical checks**: per skill/department, passed first time %, sent back count, average days to sign-off, pending by checker.

## 6. Decisions needed from Suresh

| # | Question | My suggestion |
|---|---|---|
| D1 ✅ | Who is QA: a login role (e.g. "QA Engineer"), a department's head, or named people per department? | Login role through the Learning Roles master, plus an optional limit to departments |
| D2 ✅ | QA for every level, or only from a level up? | Per-skill "QA from level" (e.g. L3+) |
| D3 ✅ | When QA fails it: back to supervisor, or back to mentor for more training? | Both: **Send back** (to supervisor) and **Fail** (to mentor) |
| D4 | Separate checklist items for supervisor and QA, or one list both tick? | Separate ("Checked by" on each item) |
| D5 | Should OJT pick the skill + level directly (new fields)? | Yes; keep program/competency for old records |
| D6 | Mentor daily log: needed now or later? | Later (phase 2 of this item) |
| D7 | Photo/file evidence on a check: needed? | Optional upload, not mandatory |
| D8 ✅ | Can HR override (pass without QA) in an emergency? | No override. HR can only reassign the checker |

## 7. Build outline (after decisions)

- Schema (additive, delta SQL — no `db push`):
  - `Skill.qaSignOff`, `Skill.qaFromLevelNumber`
  - `TrainingChecklistItem.checkedBy`
  - `SkillSignOff.stage` (SUPERVISOR | QA), `supervisorByUserId/At`, `qaByUserId/At`, `qaNote`, `evidenceUrl`; status gains `SENT_BACK`
  - `OjtAssignment.skillId`, `fromLevelId`, `toLevelId`, `stage`
- `skillFlow.decideSignOff` split into a supervisor step and a QA step. Fix the OJT source label.
- Learning Roles: `QA_SIGN_OFF` in `learningScope`.
- Screens as in section 4. Two new mail templates seeded with the existing script.
- Tests: two-step happy path, same-person block, send back keeps ticks, fail returns OJT, level date set at QA pass, "QA from level" skip.
