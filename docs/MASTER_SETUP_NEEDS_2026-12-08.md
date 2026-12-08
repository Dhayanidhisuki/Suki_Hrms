# HRMS — What We Need for Master Setup (and for Training)

**Date:** 8 December 2026
**Use with:** [HRMS_MASTER_FLOW_2026-12-08.md](HRMS_MASTER_FLOW_2026-12-08.md) — that file gives the order; this file gives **what to collect** for each master and **how to train** people on it.
**Source:** the fields on each master page today.

How to read the tables:

- **Collect from the company** — the details the page asks for. Bring these filled in before the session.
- **Who gives it** — our suggestion; change it to suit the client.
- **Need** — **Must** = attendance or payroll cannot run right without it. **If used** = only when the company uses that feature or module.

---

## 1. Before any master — what we need in hand

| # | Need | Why |
|---|---|---|
| 1 | Company created by Superadmin, with one HR Admin login | Every master belongs to a company. |
| 2 | The login has the Masters permission (Administration → Role Permissions) | Without it the Masters menu is hidden. |
| 3 | Company Profile filled (letterhead identity) | Printed on payslips, F&F and statutory forms. |
| 4 | List of roles and who holds each (HR, Finance, Managers, MD) | Approval Workflows pick approvers by role. |
| 5 | Last month's salary register and one sample payslip | To check Pay Components and statutory rates give the same figures. |
| 6 | Current policy papers: leave, attendance, OT, bonus, loan, exit | Most rule pages are filled straight from these. |
| 7 | Employee list with department, designation, shift, manager, salary | Tells us which master values are really in use. |

---

## 2. Organization

| Master | Collect from the company | Who gives it | Need |
|---|---|---|---|
| Branch / Unit | Unit name and code, company, GST number, address | HR / Accounts | Must |
| Sites | Site name, address, city, state, PIN; latitude, longitude and radius in metres (for app punch) | HR / Admin | If used (mobile punch, more than one site) |
| Departments | Name, code, sanctioned headcount | HR | Must |
| Sub Departments | Name, parent department, sanctioned headcount | HR | If used |
| Cost Centres | Code, name, owning department, budget owner, GL code and description | Accounts | If used |
| Projects | Code, name, client name | Accounts / Operations | If used |
| Reporting Structure | For every employee: reporting manager (L1) and second manager (L2) | HR | Must — after employees are loaded |

## 3. Employee & Job

| Master | Collect from the company | Who gives it | Need |
|---|---|---|---|
| Employee Types | Types (permanent, contract, trainee…), probation rule, OT eligibility, statutory cover | HR | Must |
| Employee Categories | Categories and sub-categories; for each, is Sunday / holiday work paid as OT or given as comp-off | HR | Must |
| Employee ID | Prefix, number of digits, next number | HR | Must |
| Designations | Name, code, qualification, experience (years), budget, sanctioned headcount | HR | Must |
| Grades | Grade name and code, which designations it belongs to | HR | If used |
| Levels | Level name and code, its grade | HR | If used |
| JD Master | Per department + designation: title, description, min / max experience, salary package, JD file | HR / Department heads | If used (recruitment) |
| Asset Masters | Asset types; device type, make, model, RAM / ROM / OS, value, quantity, branch; who are the asset managers | IT / Admin | If used |

## 4. Time & Attendance

| Master | Collect from the company | Who gives it | Need |
|---|---|---|---|
| Shift Master | Shift name, start and end time, grace minutes, punch-in tolerance, buffer, break minutes; night / snacks / meals allowance and amount | HR / Time office | Must |
| Shift Rotation Plans | Plan name, anchor date, the weekly cycle (which shift in week 1, 2, 3…) | Time office | If used |
| Declared Holidays | Date, name, type (government / festival / company) for the year | HR | Must |
| Department Weekly Off | Weekly off day(s) for each department | HR | Must |
| Leave Policy | For each leave type: paid or unpaid; how credited (fixed, earned by working, manual), when (1 Jan / quarter / month), rounding; who can take it (gender, probation, employee types, categories); applying rules; what happens to unused days; cash rate (gross / basic / basic + DA, 26 or 30 days); comp-off rules; sandwich rule | HR | Must |
| Late & Early (LOM) | Cut by minutes or by number of times; grace minutes; how many times before a cut; how many days cut; monthly maximum; basis (gross / basic); days divisor | HR / Management | Must |
| Permission | Free permission hours a month | HR | Must |
| Missed Punch | Max back-dated days, max requests a month, what counts, salary days deducted for an uncorrected missing punch, free days | HR | Must |
| OT Plans | OT starts after how many minutes; rounding slab and direction; pay blocks; max hours per day / week / month; rate multiplier; basis (gross / basic / basic + DA / fixed); factor for working day, weekly off, holiday; weekly-off settlement (payment / comp-off / employee choice) | HR / Management | If used |
| OT Incentive Slabs | Slab name, min and max OT hours, flat bonus or multiplier, effective dates | Management | If used |

## 5. Statutory & Tax

| Master | Collect from the company | Who gives it | Need |
|---|---|---|---|
| PF Rates | Employee %, employer %, pension %, monthly wage ceiling, effective date, employer share cap, which salary components count for PF | Accounts / Payroll | Must |
| ESI Rates | Employee %, employer %, monthly wage ceiling, effective date | Accounts / Payroll | Must |
| LWF Rates | State, employee and employer amount (flat or %), frequency, deduction month, effective date | Accounts / Payroll | Must (where the state has LWF) |
| Deduction Rates | Any other standard deduction: name, amount, effective date | Accounts / Payroll | If used |
| Professional Tax | State; slabs — salary from, salary to, monthly PT, effective date | Accounts / Payroll | Must (where the state has PT) |
| TDS Slabs | Income from, income to, rate %, effective date | Accounts / Payroll | Must |
| TDS Regime Config | Default regime, financial-year start month, cess %, surcharge threshold and %, 87A limit and amount, standard deduction | Accounts / Payroll | Must |
| Gratuity Policies | Policy name, multiplier (for example 15 / 26), minimum service years, ceiling, effective date | Accounts / HR | Must |
| Full & Final | What to include (unpaid salary, leave cash, gratuity, bonus, notice pay, loan and asset recovery); notice period days; salary divisor; notice rate basis; statutory items to include; approval chain | HR / Accounts | Must |

## 6. Payroll

| Master | Collect from the company | Who gives it | Need |
|---|---|---|---|
| Salary Components | Every earning, deduction and employer contribution: name, code, type; in gross? in PF? in ESI? in gratuity? cut for LOP? in F&F?; % of gross or default amount; GL code | Accounts / Payroll | Must |
| Benefit Components | Benefit name, flat monthly amount or rate × units, petrol rate per km (bike / car), which employee types get it | HR / Accounts | If used |
| Common Logic | Gross split — the % of gross for each earning (for example Basic 40%, HRA 20%) | Accounts / Payroll | Must |
| Bonus | Calculation type, rate %, min / max %, wage ceilings, minimum working days, effective date; monthly attendance bonus rule | Accounts / Management | If used |
| Loan Types | Loan and advance types, minimum and maximum amount, max % of monthly net salary | Accounts | If used |
| Rounding | Rounding mode (none / ₹1 / ₹5 / ₹10 / ₹100), net only or all components | Accounts | Must |
| Validation | Limits that hold or warn: negative net, minimum net %, maximum deductions %, OT hours, LOP days, payable days | Accounts / Payroll | Must |
| Salary Cycle | From date and to date of the salary month | Payroll | Must |
| Month Close | The desks that handle a salary month, in order, and who sits at each | HR / Accounts | If used |
| Display | What the payslip shows: deduction %, decimals, year-to-date, leave balance, tax breakdown | HR | Must |
| Salary Formula | Basic + DA % and minimum, HRA %, conveyance, ESI or medical insurance amounts, canteen, bonus %, gratuity days, variable pay | Accounts / Management | If used (CTC ↔ gross) |
| Bank File Templates | Bank name, file format (CSV / XLSX / TXT / fixed width), column order, header / footer — take one real file the bank accepted | Accounts | Must |

## 7. Communication

| Master | Collect from the company | Who gives it | Need |
|---|---|---|---|
| Company Branding | Logo, letterhead design, company name, address, phone, email, website, CIN, signatory name and title, signature image, company seal, footer note, reference number prefix | HR / Management | Must |
| Mail Templates | Which mails to keep on, any wording changes, who receives each | HR | Must (defaults work; review them) |
| Document Templates | The company's own letters as PDF or wording: offer, appointment, payslip, F&F, and so on; different wording per designation if any | HR | Must for letters the company issues |

## 8. Workflow & System

| Master | Collect from the company | Who gives it | Need |
|---|---|---|---|
| Approval Chain | For each flow (leave, OT, permission, loan, salary revision, F&F…): Approver 1, Approver 2 — reporting manager, HR, or a role / named person | HR / Management | Must |
| Recruitment Matrix | Process, department, designation, salary range, approval level, approver, SLA days | HR / Management | If used |
| Joining Matrix | Department, designation level, approval level, approver, SLA days | HR / Management | If used |
| Dropdown Master | Extra pick-list values the company wants (category, label, value) | HR | If used |

## 9. Recruitment Setup (if the module is used)

| Section | Collect from the company |
|---|---|
| Stage SLAs | Target days for each hiring stage; who it escalates to |
| Sourcing channels | Channel names and type (portal, referral, agency…) |
| Interview types and rounds | Round names, panel type, pass score out of 100, maximum attempts, mandatory or optional |
| Score and weightage, panel, process by department | What is scored and its weight; who sits on the panel; which rounds each department uses |
| Joining documents | Document name, category, for which department / designation / employment type, file types, max size, required, needs verification, has expiry |
| Other joining documents, checklist, BGV steps | The company's joining checklist and background-check steps |

## 10. Performance Setup (if the module is used)

| Master | Collect from the company |
|---|---|
| Performance Cycles | Cycle name, type (annual / half-yearly / quarterly), start and end, goal-setting window, approval chain, self-assessment days, achievement cap |
| KRA | Name, description, category, department / designation it applies to, default weightage |
| KPI | Name, its KRA, measurement type, unit, target, minimum threshold, weightage, frequency, data source |
| Rating Scale | Grade, label, min and max achievement %, distribution guideline |

## 11. Learning masters (if the module is used)

| Master | Collect from the company |
|---|---|
| Skill Levels | Level number, name, colour |
| Skills | Skill name, category; needs practical sign-off?; checklist; valid for how many months; what happens on expiry |
| Role Requirements | Which department / designation / grade needs which skill at which level |
| Training Catalogue, Classroom Programs | Each training: online or classroom, the skill it builds, level from → to, duration, cost, assessment, certification |
| Score Bands, Course Settings, Question Bank, Checklists | Score % → level; video watch %; questions and pass mark; practical checklists |
| Learning Roles | Who may assign, review and sign off |
| Trainers, Venues, Providers | Names, contact, rate; venue capacity and equipment |
| Learning Policy, Budgets, Certificate Templates | Minimum attendance %, budget cap, yearly hours; budget per department; certificate design and signatory |

---

## 12. Training plan

Suggested sessions for the client's HR / payroll team. One group of masters per session, in setup order. Trainees enter their own company's data, not sample data.

| Session | Covers | Trainee should bring | Practice task | Done when |
|---|---|---|---|---|
| 1 | Login, menu, Company Profile, Roles | Role list | Open each Masters group; find a master with header search | Trainee can find any master without help |
| 2 | Organization + Employee & Job | Sections 2–3 filled | Add 1 unit, 2 departments, 2 designations, set Employee ID | A test employee can be added with these values |
| 3 | Time & Attendance | Section 4 filled, policy papers | Create the general shift, declare 3 holidays, set weekly off, build 1 leave type through all 5 steps | Test employee's attendance shows the right shift, holiday and leave balance |
| 4 | Statutory & Tax | Section 5 filled, last statutory challans | Enter PF, ESI, PT slabs, TDS regime | Salary preview on the test employee shows the right PF / ESI / PT |
| 5 | Payroll | Section 6 filled, last salary register, sample payslip | Add components, gross split, rounding, salary cycle, bank template | A test payroll run matches last month's register for 2–3 real employees |
| 6 | Communication + Workflow | Logo, signature, seal, letter formats, approver list | Fill Company Branding, publish 1 letter, set approvers for Leave and OT | A test leave request reaches the right approver; a test payslip prints with logo and signatory |
| 7 | Reporting Structure + go-live check | Manager for every employee | Set managers; run the check list in section 13 | All checks pass |
| 8 | Recruitment / Performance / Learning | Sections 9–11 for the modules bought | One full cycle in each module used | Trainee can run the cycle alone |

Tips for the trainer:

- Teach the **change-from-a-date** habit on rate pages (PF, ESI, PT, bonus): add a new dated row, do not edit the old one, so past payroll keeps its rate.
- Show what the system does when a page is left blank (see section 5 of the flow doc) — trainees must know a blank page still has an effect.
- Tabs are separate masters: saving one tab does not save the others.
- After each session, check one real case end to end (one employee, one day, one payslip) — not just that the page saved.

---

## 13. Ready check

**Before adding employees**

- [ ] Units, Departments, Designations, Employee Types, Categories saved
- [ ] Employee ID prefix and next number set
- [ ] At least one Shift; Holidays and Department Weekly Off set
- [ ] Salary Components and gross split saved

**Before the first payroll run**

- [ ] PF, ESI, LWF, PT, TDS slabs and regime entered with the right effective date
- [ ] Leave Policy, LOM, Permission, Missed Punch saved
- [ ] OT Plan saved, if the company pays OT; OT eligibility set on Employee Types
- [ ] Rounding, Validation, Salary Cycle, Display saved
- [ ] Bank File Template tested with the bank's real format
- [ ] Company Branding complete — logo, signatory, signature, seal
- [ ] Approval Chain set for every flow in use; every employee has a reporting manager
- [ ] One test run compared with last month's salary register

**Before the first exit**

- [ ] Gratuity Policy and Full & Final config saved
