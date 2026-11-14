# Recruitment — automatic job openings & salary negotiation (plan, 2026-11-13)

Design agreed in chat on 2026-11-13. Nothing is built yet. This is **not** UI-only
work: it needs schema, API and logic changes, which the CLAUDE.md scope
(UI redesign) does not cover — treat starting this as the explicit go-ahead.

> **Shared database warning.** The dev database is also the live one
> (192.168.1.160 `suki_hrms`). Any migration below lands on live data the
> moment it runs. Keep every change additive (new nullable columns / new
> tables / defaults), run the migration once, deliberately, and never run
> `tests/integration` against it.

---

## 1. Agreed rules

### Headcount and vacancy
- Department and Sub-Department masters already hold `sanctionedHeadcount`.
- **Vacancy (per sub-department) = sanctioned − active employees − open places in job openings**
  (open places = opening count − people already hired against it). Job
  openings without a sub-department (all existing ones) are excluded.
- Department sanctioned headcount = sum of its sub-departments; raising a
  sub-department by N raises the department by N.
- Blank sanctioned headcount = "not planned" → no auto opening.
- Headcount reduced below current strength → show "Excess N", no opening.

### Auto job opening
- Created as **Auto – Draft** (never live straight away) when:
  headcount is raised · an exit form is saved · an employee is deactivated
  directly (no exit form) · an employee is transferred out · the daily check
  finds a gap.
- If a draft already exists for that sub-department, its count goes up instead
  of creating a second one.
- Before publishing, HR **must** select a JD (dropdown = Active JDs for the
  opening's designation, from the JD master). **Opening title = JD title.**
  If the designation has exactly one Active JD it is preselected.
- HR enters **monthly gross**; the breakdown (Gross % Split master) and
  employer PF/ESI → monthly CTC → **annual CTC** fill in automatically, same as
  Employee → Salary Details / CTC.

### Headcount extension (manual opening above the vacancy)
- Popup: "Sanctioned 10 · Filled 10 · In hiring 0 — no vacancy. Extend by __?"
- New flow **Headcount Extension** on Masters → Approval Chain:
  - **Connected** → approval runs level by level (approvers set on the
    Approval Chain); on final approval the headcount and opening update.
    Reject = no change.
  - **Blocked** → no approval needed; applies at once.
  - A flow **cannot be switched to Connected until at least one approver is set.**
  - For this flow only, Blocked means "skip approval" (other flows keep
    today's meaning: Blocked = no new requests).
- Every change logged: who, when, old → new, reason.

### Applicants, rounds, offer
- No limit on applicants.
- Each applicant gets a **personal draft salary**, copied from the opening.
  Negotiation changes only that applicant's draft — **never the opening**.
- Interview Level master gets **"Salary negotiation allowed: Yes/No"**. On a
  Yes round, the interviewer can edit that applicant's draft.
- Offer uses the applicant's draft. If the applicant negotiates after the
  offer: edit draft → new offer version → send again, looping until they
  accept or reject. Offer flow Connected → the new version is approved
  first; Blocked → it goes out without approval.
- Negotiated salary may go above the opening's salary — show a warning
  ("₹3,000 above the opening salary").
- **Limit is at hiring, not applicants:** offers accepted + joined against an
  opening may not exceed its count. Over the count → blocked, "raise the opening
  count (or headcount)".
- When filled = count → opening auto-closes as **Filled**.

### Salary edit rules (opening breakdown, rounds, re-offers — all the same)
- **Edit total gross** → every component re-split by master %. Earlier hand
  edits are replaced. HR may then edit single components.
- **Edit one component → Save → dialog** asks:
  - **Adjust other components** — gross stays the same; the difference is
    spread over the other components in proportion to their master %.
    Greyed out (with reason) if any component would go below 0.
  - **Increase gross / Reduce gross** — only that component changes; gross,
    CTC and annual CTC move by the difference.
  - Optional remarks. Cancel = old value back, nothing saved.
- Every change: CTC recalculated + one **negotiation log** entry.

### Negotiation log
- Per applicant: stage (round name / "Offer v2" …), who, when, option used
  (Re-split / Adjust others / Change gross), **before and after with full
  component breakdown**, gross and annual CTC before/after, remarks.
- After Convert to Employee it shows read-only in the employee profile as
  **"Pre-joining negotiation history"**.

### Convert to employee
- The accepted draft becomes the **first salary revision** in Employee →
  Salary Details, effective the joining date.
- Draft is then locked; later changes only via the existing salary revision
  flow.

### Leaving and coming back
- Today the exit form saves the separation **and** sets the employee inactive
  in one step (`src/app/api/employees/[id]/exit/route.ts:78`), so "resignation
  approved" = exit form saved. No separate notice-period adjustment is needed
  with today's behaviour.
- Resignation withdrawn / employee reactivated (`.../reactivate/route.ts`):

  | Replacement opening state | What happens |
  |---|---|
  | Still a draft | Cancelled automatically |
  | Published, no applicants | Cancelled automatically, logged |
  | Applicants, no offer yet | On hold, HR decides (cancel → applicants "position cancelled", or keep via headcount extension) |
  | Offer released / joined | HR decides: withdraw offer or extend headcount |
  | Draft held several places | Count −1 instead of cancelling |

---

## 2. Flowcharts

### Chart 1 — Job opening creation
```mermaid
flowchart TD
  T1[Headcount raised] --> V
  T2[Exit form saved / employee deactivated / transferred out] --> V
  T3[Daily check] --> V
  V[Calculate vacancy<br/>sanctioned − active − open] --> Q{Vacancy > 0?}
  Q -- No --> N[No opening<br/>manual → Chart 4]
  Q -- Yes --> D{Auto draft exists<br/>for sub-dept?}
  D -- Yes --> D1[Raise its count]
  D -- No --> D2[Create Auto – Draft opening]
  D1 --> JD[HR selects JD<br/>title = JD title]
  D2 --> JD
  JD --> G[HR enters monthly gross<br/>breakdown + annual CTC auto]
  G --> P[Publish → Chart 2]
```

### Chart 2 — Applicant to employee
```mermaid
flowchart TD
  A[Add applicant<br/>draft salary copied from opening] --> R[Interview round]
  R --> NQ{Negotiation allowed<br/>on this level?}
  NQ -- Yes --> E[Edit draft → Chart 3] --> S
  NQ -- No --> S[Selected after last round<br/>final selection approval]
  S --> O[Offer released<br/>uses applicant's draft]
  O --> AR{Applicant response}
  AR -- Negotiates --> RN[Edit draft → Chart 3<br/>offer approval if flow Connected] --> O
  AR -- Rejects --> X[Applicant closed]
  AR -- Accepts --> C{Offered + joined<br/>within opening count?}
  C -- No --> B[Blocked: raise opening count<br/>above vacancy → Chart 4]
  C -- Yes --> CV[Convert to employee<br/>draft → first salary revision]
  CV --> L[Negotiation log → employee profile, read-only]
  L --> F{Filled = count?}
  F -- Yes --> FC[Opening auto-closes: Filled]
  F -- No --> A
```

### Chart 3 — Salary edit
```mermaid
flowchart TD
  S[Salary edited<br/>opening / round / re-offer] --> W{What was edited?}
  W -- Total gross --> RS[Re-split all components<br/>by Gross % Split master]
  W -- One component --> SV[Edit → Save opens dialog]
  SV --> DQ{Adjust others or change gross?}
  DQ -- Adjust others --> AO[Gross same; difference spread<br/>by master % · greyed out if any < 0]
  DQ -- Change gross --> CG[Only this component;<br/>gross up or down]
  RS --> CTC[Recalculate employer PF, ESI,<br/>monthly + annual CTC]
  AO --> CTC
  CG --> CTC
  CTC --> LOG[Negotiation log entry<br/>before/after, option, remarks]
```

### Chart 4 — Headcount extension
```mermaid
flowchart TD
  H[HR raises headcount +N<br/>with reason] --> FS{Headcount Extension flow<br/>on Approval Chain}
  FS -- Connected --> AP[Approvers L1 → L2 …]
  AP -- Rejected --> NC[No change]
  AP -- Approved --> U
  FS -- Blocked --> U[Sub-dept +N, department +N]
  U --> LG[Headcount change logged]
  LG --> OP[Job opening count +N]
```
Rule: the flow cannot be set to Connected until at least one approver is added.

### Chart 5 — Resignation withdrawn / employee reactivated
```mermaid
flowchart TD
  W[Withdrawn / reactivated] --> ST{Replacement opening state}
  ST -- Draft --> C1[Cancel automatically]
  ST -- Published, no applicants --> C2[Cancel automatically, logged]
  ST -- Applicants, no offer --> H1[On hold → HR: cancel or extend headcount]
  ST -- Offer out / joined --> H2[HR: withdraw offer or extend headcount]
```
If the draft holds several places, its count drops by 1 instead.

---

## 3. Build plan

Work in batches; each batch ends compiling (`tsc`) and checked in the browser.
Order matters: schema → shared logic → masters → opening → triggers →
applicant/offer → convert.

### Batch 1 — Schema (one additive migration)
| Table | Change |
|---|---|
| `JobPosting` | `subDepartmentId Int?`, `source` (Manual / Auto / Requisition / Replacement), `monthlyGross Decimal?`, `replacementForEmployeeId Int?`; statuses gain Draft, OnHold, Filled, Cancelled |
| new `JobPostingSalaryComponent` | opening breakdown (jobPostingId, salaryComponentId, amount) |
| new `CandidateSalaryDraft` + `CandidateSalaryDraftComponent` | one draft per applicant, monthly gross + components + annual CTC, `lockedAt` |
| new `SalaryNegotiationLog` | candidateId, employeeId?, stage, interviewLevelId?, offerLetterId?, option (RESPLIT / ADJUST_OTHERS / CHANGE_GROSS), grossBefore/After, annualCtcBefore/After, before/after component JSON, remarks, userId, createdAt |
| `InterviewLevel` | `salaryNegotiationAllowed Boolean @default(false)` |
| `OfferLetter` | `version Int @default(1)`, `supersedesId Int?` |
| new `HeadcountChangeLog` | departmentId, subDepartmentId, oldValue, newValue, reason, source, requestId?, userId, createdAt |
| `ManpowerRequisition` | `subDepartmentId Int?`, `requestType` (New / Replacement / HeadcountExtension) |

Also (code, not schema): add `RECRUIT_HEADCOUNT` to `src/lib/approvalFlows.ts`.

### Batch 2 — Shared logic (pure functions + unit tests)
- `src/lib/recruitment/vacancy.ts` — vacancy per sub-department (sanctioned,
  active, open places, vacant).
- `src/lib/recruitment/salary-split.ts` — `resplit(gross)`,
  `adjustOthers(components, edited, newAmount)` (spread by master %, fail if
  any < 0), `changeGross(components, edited, newAmount)`, `ctcFromGross(...)`.
  Reuse the `GrossSplitRule` read already in
  `src/app/api/payroll/revisions/route.ts:114` and whatever fills
  `EmployeeCtc.employerPf/Esi` for employee CTC — do not invent new formulas.
- `src/lib/recruitment/auto-openings.ts` — create / raise / lower / cancel
  Auto drafts for a sub-department.
- Unit tests for `salary-split.ts` (rounding, negative guard, both options).

### Batch 3 — Masters
- `src/app/masters/sub-departments/page.tsx` — Sanctioned / Filled / In hiring
  / Vacant columns; save triggers auto-openings + headcount log.
- `src/app/masters/departments/page.tsx` — department = sum of sub-departments.
- `src/app/masters/interview-levels/page.tsx` — "Salary negotiation allowed".
- `src/app/masters/approval-chain/page.tsx` — Headcount Extension flow;
  block Connect with zero approvers; note that Blocked = skip approval here.
- `src/app/masters/jd-master/page.tsx` — confirm title + Active status
  are what the opening dropdown reads.

### Batch 4 — Job opening
- `src/app/recruitment/job-postings/page.tsx` + `api/recruitment/job-postings/*`:
  Sub-department field, "Auto drafts" tab, JD dropdown → title, monthly gross
  + breakdown table with Edit → Save → dialog, publish validation (JD +
  gross required), over-vacancy popup → Headcount Extension.
- Shared component: `SalaryBreakdownEditor` (table + dialog), reused in
  Batches 6–7.

### Batch 5 — Triggers
- Exit form save — `src/app/api/employees/[id]/exit/route.ts`.
- Direct deactivate — `src/app/api/employees/[id]/route.ts`.
- Reactivate — `src/app/api/employees/[id]/reactivate/route.ts` (Chart 5).
- Transfer out — locate the transfer endpoint first.
- Daily check — follow the pattern of `api/recruitment/reminders/run`.

### Batch 6 — Applicant salary and negotiation
- Create the draft when an applicant is added to an opening
  (`api/recruitment/applicants`, `candidates`).
- Interview evaluate (`api/recruitment/interview-schedules/[id]/evaluate`) —
  allow draft edit when the level allows negotiation.
- Offer letters (`api/recruitment/offer-letters/*`) — read the draft; re-offer
  creates a new version; opening-count check on send.
- Negotiation log view on the applicant page
  (`src/app/recruitment/applicants/[id]/page.tsx`).

### Batch 7 — Convert to employee
- `api/recruitment/applicants/[id]/push-to-employee` and
  `api/recruitment/push-to-employee` — count check, create
  `EmployeeSalaryRevision` + components effective joining date, lock draft,
  attach log to employee.
- Employee profile (`src/app/employees/[id]/page.tsx`) — read-only
  "Pre-joining negotiation history".
- Opening auto-close as Filled.

### Batch 8 — Check end to end
One sub-department, one opening, two applicants: negotiate in a round, re-offer
twice, accept, convert, verify Salary Details + history; then exit the employee
→ replacement draft; reactivate → draft cancelled. Delete the test rows by exact
id afterwards (shared live DB).

---

## 4. Decisions (answered 2026-11-13)

1. **Renegotiated offer with the Offer flow Blocked** → it goes out **without
   approval**. Connected → it is approved again before the new offer is sent.
   (So for `RECRUIT_OFFER` re-offers, Blocked = skip approval, same as
   Headcount Extension.)
2. **Headcount Extension approvers** come from the **Approval Chain**
   (`src/lib/approvalFlows.ts` / Masters → Approval Chain), the same place as
   its Connected/Blocked switch — not the Recruitment Approval Matrix.
3. **Existing job openings** (no sub-department) are **excluded** from the
   vacancy count. They stay as Manual openings and keep working as today.
