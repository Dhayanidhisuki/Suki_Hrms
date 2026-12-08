# HRMS — Complete Master Flow

**Date:** 8 December 2026
**Source:** the live sidebar (`src/components/layout/navigation.ts`) and the code that reads each master.
**Replaces:** the setup-order part of `Masters_Module_Guide_2026-10-26.pdf` (menu has changed since — Leave Policy, Attendance Rules, Recruitment Setup, Learning and Communication are new or regrouped).

Masters are the rules and lists every other module picks from. Set them once per company, in the order below. Each step uses lists made in the steps before it.

Today the menu has **38 links in 10 groups**. A link with tabs is several masters on one page; each tab saves on its own.

---

## 1. The flow in one picture

```
Company (Superadmin)
   │
Administration ── Company Profile · Roles · Users · Email events
   │
MASTERS
   1  Organization        Units → Sites → Departments → Sub Departments → Cost Centres & Projects
   2  Employee & Job      Employee Types · Categories · Employee ID → Designation → Grade → Level → JD → Assets
   3  Time & Attendance   Shifts → Rotation Plans · Holidays & Weekly Off · Leave Policy · Attendance Rules · Overtime
   4  Statutory & Tax     PF · ESI · LWF · PT · TDS · Gratuity · Full & Final
   5  Payroll             Pay Components → Bonus · Loan Types · Payroll Settings · Bank File
   6  Communication       Company Branding → Mail Templates · Document Templates
   7  Workflow & System   Approval Workflows · Dropdown Master
   │
EMPLOYEES are added (wizard / bulk upload)
   │
   8  Reporting Structure (needs employees)
   │
Optional modules, when the company uses them
   9  Recruitment Setup
  10  Performance Setup
  11  Learning masters
   │
DAILY WORK:  Attendance → Approvals → Payroll run → Payslip / Bank file → Reports → Exit (F&F)
```

---

## 2. Before Masters — Administration

| Step | Page | What you set | Why first |
|---|---|---|---|
| A | `/superadmin/companies` | The company (tenant) | Everything below belongs to a company. |
| B | `/admin/company-profile` | Letterhead identity | Printed on payslips, F&F statements and statutory forms. |
| C | `/admin/roles` → `/admin/role-permissions` | Roles and what each can open | Approval Workflows pick approvers by role. |
| D | `/admin/users`, `/admin/user-scopes` | Logins; which unit / department a user sees | User Scopes needs Units and Departments, so finish it after Step 1. |
| E | `/admin/email-configuration` | Which events send email / in-app / SMS | The on-off switch for each alert; wording is in Mail Templates (Step 6). |

`/admin/branch-configuration` is the same page as Masters → Units & Sites. `/admin/salary-logic` is only a list of links to the payroll masters in Steps 4–5.

---

## 3. Setup order, step by step

### Step 1 — Organization

| Sidebar link | Tabs | What you set | Needs first | Read by |
|---|---|---|---|---|
| Units & Sites | Branch / Unit · Sites | Offices, plants, registered establishments; sites inside a unit | Company | Employee record, user scopes, statutory reports, job postings, requisitions |
| Departments | Departments · Sub Departments | Department names, sanctioned headcount; sub-departments under each | — | Employee record, attendance filters, announcements, learning plans, goals, visitor rules, job openings (a vacancy opens a draft job opening) |
| Cost Centres & Projects | — | Where an employee's salary belongs; projects it is shared across | — | Employee record, finance reports, project allocations in payroll |
| Reporting Structure | — | Who reports to whom, bulk manager change, org chart | **Employees** — do this at Step 8 | Manager approval stage (leave, OT, permission…), My Team, org chart |

### Step 2 — Employee & Job

| Sidebar link | Tabs | What you set | Needs first | Read by |
|---|---|---|---|---|
| Employee Types & Categories | Employee Types · Employee Categories (with Sub Categories) · Employee ID | Permanent / contract etc., probation and OT eligibility; categories; the pattern for new employee codes | — | Employee record, benefit amounts by employee type, Add Employee and candidate → employee (code generation) |
| Designation · Grade · Level | Designations · Grades · Levels | Job titles and sanctioned posts; grades **under a designation**; levels | — | Employee record, JD Master, goal templates, learning role requirements, recruitment |
| JD Master | — | Job description per department + designation, with versions | Departments, Designations | Job postings, requisitions |
| Asset Masters | — | Asset types and asset managers | — | Assets on the employee record, Asset Desk, asset register |

### Step 3 — Time & Attendance

| Sidebar link | Tabs | What you set | Needs first | Read by |
|---|---|---|---|---|
| Shifts | Shift Master · Rotation Plans | Start / end, grace, punch rules, night and snacks allowance; weekly shift cycle | — (rotation needs shifts) | Daily and monthly attendance, biometric punch conversion, shift plan, shift change request, bulk shift upload |
| Holiday Master | Declared Holidays · Department Weekly Off · Yearly Leave Calendar | Holidays; weekly off per department | Departments | Attendance status, OT eligibility, comp-off, My Holidays |
| Leave Policy | 5 steps per leave type: Credit · Who can take it · Applying · Unused days · Cash | Every leave rule; **comp-off** and **leave encashment** now live here; sandwich rule | Employee Types, Categories | Leave requests and balances, attendance, leave encashment, payroll LOP, Form 15 |
| Attendance Rules | Late & Early (LOM) · Permission · Missed Punch | How late / early minutes cut salary; permission allowance; punch-correction limits | — | Attendance day marks, LOM approval, permission requests, payroll, payslip |
| Overtime | OT Plans · OT Incentive Slabs | When extra hours become OT, the rate, week-off / holiday factor; incentive by OT hours | — | Attendance OT, OT approval, payroll, OT incentive register, reports |

### Step 4 — Statutory & Tax

| Sidebar link | Tabs | What you set | Read by |
|---|---|---|---|
| Statutory Rates | PF · ESI · LWF · Deduction Rates | Employee / employer rates and wage ceilings | Payroll calculation, arrears, ad-hoc payroll, salary preview on the employee record, offer / CTC letters |
| Professional Tax | By state · PT Slabs · State PT Configs | PT slabs and which state rule applies | Payroll calculation, PT report |
| Income Tax (TDS) | Overview · TDS Slabs · Regime Config | Slabs, old / new regime, cess, surcharge, 87A rebate | Monthly TDS in payroll, TDS declaration, F&F |
| Exit & Settlement | Gratuity · Full & Final | Gratuity eligibility and formula; what goes into F&F and who approves it | Gratuity calculation, F&F settlement |

### Step 5 — Payroll

| Sidebar link | Tabs | What you set | Needs first | Read by |
|---|---|---|---|---|
| Pay Components | Salary Components · Benefit Components · Common Logic | Earnings and deductions; benefit amounts by employee type; gross % split (Basic 40%, HRA 20%…) | Employee Types | Employee salary structure, salary revision, payroll run, payslip, registers, offer salary setup |
| Bonus | — (yearly + attendance on one page) | Bonus Act rate; monthly bonus for a clean attendance month | — | Bonus calculation, payroll, F&F |
| Loan Types | — | Loan and advance types | — | Loans, My Loans, payslip deduction |
| Payroll Settings | Rounding · Validation · Salary Cycle · Month Close · Display · Formula | How amounts round; hold / warning rules; cycle dates; who handles a salary month, in order; what the payslip shows; gross ↔ CTC split | Pay Components, Statutory Rates | Payroll run, pre-validation, Month Close screen, payslip PDF |
| Bank File Templates | — | File layout each bank needs | — | Bank file / bank mail from a payroll run |

### Step 6 — Communication

| Sidebar link | What you set | Read by |
|---|---|---|
| Company Branding | Logo, company details, signatory, signature, seal — entered once | Every report, document and mail |
| Mail Templates | Wording of every mail the system sends (recruitment mails included) | Approval, payslip, recruitment, learning mails |
| Document Templates | Every letter, certificate and form (payslip, F&F statement, CTC annexure, bank letter, visitor / gate pass…), with per-designation wording | Letters and PDFs across modules |

### Step 7 — Workflow & System

| Sidebar link | Tabs | What you set | Needs first | Read by |
|---|---|---|---|---|
| Approval Workflows | Approval Chain · Recruitment Matrix · Joining Matrix | Approver 1, 2… per flow (Reporting Manager, HR, or a role); recruitment approvers by department / designation / salary range; joining approvers | Roles, Departments, Designations | Approval Center queues for all flows — leave, mis-punch, OD, WFH, permission, OT, comp-off, LOM, shift change, confirmation, transfer, promotion, loan, salary revision, F&F, training and more |
| Dropdown Master | — | Shared pick-lists | — | Visitor pass and purposes, training forms, other forms |

### Step 8 — Employees, then Reporting Structure

1. Add employees — `/employees/new` (wizard) or `/employees/bulk-upload`. The wizard picks from Steps 1–5: unit, site, department, sub-department, designation, grade, level, type, category, cost centre, shift / rotation plan, salary components, benefits.
2. Then **Reporting Structure** — set each employee's manager. The "Reporting Manager" stage in Approval Workflows works only after this.

### Step 9 — Recruitment (only if used)

One page: **Recruitment Setup** (`/recruitment/setup`). Old `/masters/*` recruitment URLs redirect to its tabs.

| Tab | Sections | Needs first |
|---|---|---|
| Sourcing & SLA | Stage SLAs · Sourcing channels | Recruitment statuses |
| Interview | Interview types → Interview rounds · Score and weightage · Interview panel · Interview process by department | Departments, Designations |
| Documents | Joining documents · Other joining documents · Joining checklist · BGV steps | Departments, Designations, Employee Types (optional filters) |

Also needed for hiring: JD Master (Step 2), Recruitment + Joining Matrix (Step 7), Mail Templates and Document Templates (Step 6), Employee ID (Step 2, for candidate → employee).

### Step 10 — Performance (only if used)

**Performance Setup** tabs, in order:

1. Performance Cycles — the appraisal period.
2. KRA Master — responsibility areas.
3. KPI Master — each KPI belongs to one KRA.
4. Rating Scale — grade bands for the final achievement % at HR finalisation.
5. Industry Setup — ready KPI libraries and cycle presets to import (optional shortcut for 1–3).

Read by: goal templates, goal assignment, calibration, performance reports.

### Step 11 — Learning (only if used)

The menu is already in setup order.

| Order | Sidebar link | Tabs | What it decides |
|---|---|---|---|
| 1 | Skills & Levels | Skill Levels · Skills · Competencies & Role Requirements | The level scale, each skill, and which role needs which level — this creates the **gap** |
| 2 | Training Catalogue | Catalogue · Classroom Programs · Auto-assign | Every training with its skill and level step (from → to); auto-assign is off by default |
| 3 | Assessment Setup | Score Bands · Online Course Settings · Question Bank · Checklists | Score % → level; test rules; practical sign-off checklists |
| 4 | Learning Roles | — | Who may assign, review and sign off |
| 5 | Performance Link | — | A weak KPI / competency becomes a skill gap (needs Step 10) |
| 6 | Classroom Setup | Trainers · Venues · Providers · Methods · Mentors · Resources | Classroom resources |
| 7 | Learning Policy | — | Policy |
| 8 | Certificate Templates | — | Certificate design, signatory, numbering |
| 9 | Other Setup | Budgets · Certification Master · Training Documents · Industry Setup | Extras |

Cycle these feed: **skill matrix → gap → training → score → level → gap closed**. Detail: `docs/LEARNING_MASTERS_2026-11-28.md`.

---

## 4. How masters flow into daily work

| Work | Masters it reads |
|---|---|
| **Add an employee** | Organization, Employee & Job, Shifts, Pay Components, Statutory Rates (salary preview), Employee ID |
| **Daily attendance** | Shifts / Rotation, Holidays, Department Weekly Off, Leave Policy, LOM, Permission, Missed Punch, OT Plans |
| **Requests and approvals** | Approval Workflows + Reporting Structure decide who approves; Leave Policy, Permission, Missed Punch, Comp-off rules decide if the request is allowed |
| **Payroll run** | Salary Components, Benefit Components, PF, ESI, LWF, Deduction Rates, PT, TDS, LOM, OT Plans + Incentive Slabs, Attendance Bonus, Validation, Rounding, Salary Cycle, Month Close desks |
| **After the run** | Display config + Document Templates + Company Branding → payslip; Bank File Templates → bank file; Mail Templates → payslip mail |
| **Exit** | Full & Final config, Gratuity, Leave Policy (cash), Bonus, TDS |
| **Hiring** | JD Master, Recruitment Setup, Recruitment / Joining Matrix, Document + Mail Templates, Employee ID |
| **Appraisal** | Cycles, KRA, KPI, Rating Scale → Performance Link → Learning gap |

---

## 5. What happens if a master is left blank

| Master | Default the system uses |
|---|---|
| LOM | Deducts by minutes: (gross / working days / 8 / 60) × minutes |
| Rounding | Nearest ₹1 |
| Salary Cycle | 1st to month end |
| TDS Regime | New regime with statutory defaults |
| Full & Final | All components included, HR → Finance approval |
| Approval Chain (a flow left blank) | Keeps how that flow works today |
| Learning Roles | HR / admin roles do everything; managers review and sign off their own team |
| Learning Auto-assign | Off |

---

## 6. Pages not on the menu

Still open by URL; data is kept.

| Page | Why | Use instead |
|---|---|---|
| Income Tax Slabs | Payroll TDS does not read it | Income Tax (TDS) → TDS Slabs |
| Attendance Policy | Saved but not applied | Shifts, Attendance Rules |
| Designation Levels | Overlaps Levels (taken off 26 Oct) | Designation · Grade · Level |
| Interview Criteria | Scoring uses Score and weightage (taken off 26 Oct) | Recruitment Setup → Score and weightage |
| Appointment Templates, Offer Templates, Email Templates | Wording moved to one place | Document Templates (offer and appointment letters), Mail Templates |
| Internship Policies | Taken off 26 Oct; the Recruitment → Internship page still reads it | — |
| Gate Locations | Only the visitor gate-scan dropdown reads it | — |

Redirects: Comp-Off Policy and Leave Encashment Config → Leave Policy; Attendance Bonus Config → Bonus; Projects → Cost Centres & Projects; Goal Templates → `/performance/goal-templates`; all recruitment masters → Recruitment Setup.
