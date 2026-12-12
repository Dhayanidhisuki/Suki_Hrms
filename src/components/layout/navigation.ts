import type { IconName } from "./NavIcons";

/**
 * KUN / Suki HRMS navigation tree.
 *
 * Structure mirrors the BRD sidebar exactly: Module > Group > Item.
 * `ready: true` marks routes that already have a real page; everything else
 * resolves to the placeholder screen until its module is built.
 */

/** One page inside a combined sidebar link (see NavLeaf.tabs). */
export type NavTab = {
  label: string;
  /** Compact tab text; falls back to `label`. */
  short?: string;
  href: string;
  /** Match only this exact path, not pages below it (e.g. /employees, not /employees/123). */
  exact?: boolean;
};

export type NavLeaf = {
  /**
   * One sidebar link over several existing pages: the link opens the first
   * tab, and the Masters layout shows these as a tab strip on each page.
   * Sidebar highlighting and search treat every tab href as this link.
   */
  tabs?: NavTab[];
  /**
   * The pages draw these tabs themselves (e.g. Shifts' segmented switch with
   * counts), so the layout's tab strip is left out for this link.
   */
  tabsInPage?: boolean;
  /** Full BRD name. Used for page titles, breadcrumbs and search results. */
  label: string;
  /** Compact name shown in the sidebar rail. Falls back to `label`. */
  short?: string;
  /** One-line summary of what the page shows (used by module home pages such as /reports). */
  description?: string;
  /**
   * Listed under "More" on a module folder page (Reports > Payroll), below the
   * folder's main reports. The link itself works like any other.
   */
  secondary?: boolean;
  href: string;
  ready?: boolean;
  /** Restrict to a specific role code (e.g. 'company-admin'). */
  requiredRole?: string;
  /** Hide from this role code (e.g. an entry screen the role only approves, never enters). */
  hiddenForRole?: string;
  /**
   * This queue has a Reporting-Manager stage, so a plain employee who manages
   * someone should see it. Everything without this flag is HR-only and stays
   * hidden from manager logins, which would otherwise just get an empty list.
   */
  managerQueue?: boolean;
  /** Hidden entirely unless the logged-in login manages at least one employee. */
  managerOnly?: boolean;
  /** ESS link for asset managers only (Masters > Asset Masters → Asset managers). */
  assetDeskOnly?: boolean;
  /** With managerOnly: an HR-side login still sees it even with no reports (HR acts for every manager). */
  hrAlso?: boolean;
  /**
   * Only for roles with Administration access (Company Admin). An HR Admin
   * sees the Dashboard module as HR Overview alone; the server redirects the
   * same way if the URL is opened directly.
   */
  adminOnly?: boolean;
  /**
   * Hidden unless the logged-in login has been assigned at least one interview
   * (Recruitment). Lets a plain employee reach My Interviews without any HR
   * permission.
   */
  interviewerOnly?: boolean;
  /**
   * This is the employee's own screen (not an HR/manager one) on a module
   * that otherwise mixes both — e.g. Performance's My Goals alongside Goal
   * Assignment. A plain ESS-only login gets a filtered copy of the module
   * containing just the items flagged here; the full module keeps showing
   * everything for an HR/manager login.
   */
  selfService?: boolean;
};

export type NavGroup = {
  label: string;
  items: NavLeaf[];
};

export type NavModule = {
  /** Full BRD module name. */
  label: string;
  /**
   * Stable catalog key for superadmin per-company module access
   * (src/lib/moduleCatalog.ts). Set only on company-facing modules —
   * Superadmin and ESS modules are not toggleable and carry no key.
   */
  key?: string;
  /** Compact name shown in the sidebar rail. Falls back to `label`. */
  short?: string;
  icon: IconName;
  href: string;
  groups: NavGroup[];
  /**
   * Sidebar shows the module as one link to `href` (its overview page)
   * instead of expanding its groups. The groups still drive menu search,
   * role visibility (Admin > Roles) and the overview's tiles.
   */
  singleLink?: boolean;
};

/** Modules drawn as a single sidebar link (see NavModule.singleLink). */
export const isSingleLinkModule = (mod: Pick<NavModule, 'singleLink'>) => mod.singleLink === true;

export const navigation: NavModule[] = [
  {
    label: "Superadmin",
    icon: "settings",
    href: "/superadmin",
    groups: [
      {
        label: "Tenants",
        items: [{ label: "Companies", href: "/superadmin/companies", ready: true }],
      },
    ],
  },

  {
    label: "Dashboard",
    key: "dashboard",
    icon: "home",
    href: "/",
    // Each page holds what used to be several child pages as sections
    // (?section=…); the old /dashboard/* child URLs redirect into them.
    groups: [
      {
        label: "Overview",
        items: [
          { label: "Admin Overview", href: "/", ready: true, adminOnly: true },
          { label: "HR Overview", href: "/dashboard/hr", ready: true },
          { label: "Payroll Overview", href: "/dashboard/payroll", ready: true, adminOnly: true },
          // Every company asset with an employee: KPIs, by type / department, who holds how many.
          { label: "Asset Overview", href: "/dashboard/assets", ready: true, adminOnly: true },
        ],
      },
    ],
  },

  // My Dashboard (the employee's own, with My Team for managers) sits right
  // under Dashboard — first in the menu for employees and managers.
  {
    label: "Dashboard",
    icon: "home",
    href: "/ess/dashboard",
    short: "My Dashboard",
    groups: [
      {
        label: "Overview",
        items: [
          { label: "Employee Dashboard", href: "/ess/dashboard", ready: true },
          { label: "My Team", href: "/ess/team", ready: true, managerOnly: true },
          { label: "Team Learning", href: "/ess/team-learning", ready: true, managerOnly: true },
          { label: "Asset Desk", href: "/ess/asset-desk", ready: true, assetDeskOnly: true },
          { label: "Announcements", href: "/ess/announcements", ready: true },
          // Chat opens from the Topbar icon as a side panel, not from the rail.
        ],
      },
    ],
  },

  {
    label: "Masters",
    key: "masters",
    icon: "masters",
    href: "/masters",
    // Regrouped 2026-10-26 (approved proposal, artifact "Masters Menu
    // Restructure"): 71 links in 11 groups → 30 links in 8 groups. A leaf
    // with `tabs` is one sidebar link over several existing pages — it opens
    // the first tab's page, and src/app/masters/layout.tsx shows the tab
    // strip on each of them. No page, route or API moved: every href below
    // is the page's original URL.
    //
    // Off the menu (pages, APIs and data kept; nothing reads their tables):
    // Income Tax Slabs (TDS uses TDS Slabs), Attendance Policy (saved but
    // never applied), Designation Levels (duplicates Levels), Interview
    // Criteria (scoring uses Score & Weightage), Appointment Templates,
    // Internship Policy. Re-add a line here to bring one back.
    //
    // Gate Locations stays off the menu (removed 2026-10-07) — the Visitor
    // gate-scan dropdown (src/components/visitor/GateScanBox.tsx) still reads
    // its API. Business Unit / Location (Employee Master BRD §5) stay out
    // because Unit already serves that role (2026-09-15).
    groups: [
      {
        label: "Organization",
        items: [
          { label: "Departments", href: "/masters/departments", ready: true, tabs: [
            { label: "Departments", href: "/masters/departments" },
            { label: "Sub Departments", href: "/masters/sub-departments" },
          ] },
          { label: "Units & Sites", href: "/masters/units", ready: true, tabs: [
            { label: "Branch / Unit", href: "/masters/units" },
            { label: "Site Master", short: "Sites", href: "/masters/sites" },
          ] },
          { label: "Cost Centres & Projects", href: "/masters/cost-centres", ready: true },
          // Reporting Structure is a real module (org chart, manager approval
          // stages, bulk reassign) — see /masters/reporting-structure.
          { label: "Reporting Structure", short: "Reporting", href: "/masters/reporting-structure", ready: true },
        ],
      },
      {
        label: "Employee & Job",
        items: [
          { label: "Employee Types & Categories", href: "/masters/employee-types", ready: true, tabs: [
            { label: "Employee Types", href: "/masters/employee-types" },
            { label: "Employee Categories", href: "/masters/categories" },
            { label: "Employee ID", href: "/masters/employee-id-config" },
          ] },
          // Designation -> Grade -> Level is a real dependency chain (a Grade
          // sits under a Designation, migration 000022).
          { label: "Designation · Grade · Level", href: "/masters/designations", ready: true, tabs: [
            { label: "Designations", href: "/masters/designations" },
            { label: "Grades", href: "/masters/grades" },
            { label: "Levels", href: "/masters/levels" },
          ] },
          { label: "JD Master", href: "/masters/jd-master", ready: true },
          { label: "Asset Masters", href: "/masters/asset-masters", ready: true },
        ],
      },
      {
        label: "Time & Attendance",
        items: [
          { label: "Shifts", href: "/masters/shift-masters", ready: true, tabsInPage: true, tabs: [
            { label: "Shift Master", href: "/masters/shift-masters" },
            { label: "Shift Rotation Plans", short: "Rotation Plans", href: "/masters/shift-rotation-plans" },
          ] },
          { label: "Overtime", href: "/masters/ot-plans", ready: true, tabs: [
            { label: "OT Plans", href: "/masters/ot-plans" },
            { label: "OT Incentive Slabs", href: "/masters/ot-incentive-slabs" },
          ] },
          // Leave Policy (2026-11-27): every leave rule, plus comp-off and the leave cash rate.
          { label: "Leave Policy", href: "/masters/leave-masters", ready: true },
          { label: "Holiday Master", href: "/masters/holidays", ready: true },
          // Attendance Rules (2026-11-27): the rules that cut or protect salary.
          // Comp-Off Policy moved into Leave Policy; LOM moved here from Payroll Settings.
          { label: "Attendance Rules", href: "/masters/lom-config", ready: true, tabs: [
            { label: "Late & Early (LOM)", short: "Late & Early (LOM)", href: "/masters/lom-config" },
            { label: "Permission", href: "/masters/permission-policy" },
            { label: "Missed Punch", href: "/masters/mispunch-policy" },
            { label: "On-Duty", href: "/masters/on-duty-policy" },
          ] },
        ],
      },
      {
        label: "Payroll",
        items: [
          { label: "Pay Components", href: "/masters/salary-components", ready: true, tabs: [
            { label: "Salary Components", href: "/masters/salary-components" },
            { label: "Benefit Components", href: "/masters/benefit-rates" },
            { label: "Common Logic", href: "/masters/common-logic" },
          ] },
          // Annual + attendance bonus on one page since 2026-12-04; /masters/attendance-bonus-config redirects there.
          { label: "Bonus", href: "/masters/bonus-rates", ready: true },
          { label: "Loan Types", href: "/masters/loan-types", ready: true },
          { label: "Bank File Templates", href: "/masters/bank-file-templates", ready: true },
          { label: "Payroll Settings", href: "/masters/rounding-config", ready: true, tabs: [
            { label: "Rounding Config", short: "Rounding", href: "/masters/rounding-config" },
            { label: "Payroll Validation Config", short: "Validation", href: "/masters/payroll-validation-config" },
            { label: "Payroll Workflow Config", short: "Salary Cycle", href: "/masters/payroll-workflow-config" },
            { label: "Month Close Desks", short: "Month Close", href: "/masters/month-close" },
            { label: "Payroll Display Config", short: "Display", href: "/masters/payroll-display-config" },
          ] },
        ],
      },
      {
        label: "Statutory & Tax",
        items: [
          { label: "Statutory Rates", href: "/masters/pf-rates", ready: true, tabs: [
            { label: "PF Rates", short: "PF", href: "/masters/pf-rates" },
            { label: "ESI Rates", short: "ESI", href: "/masters/esi-rates" },
            { label: "LWF Rates", short: "LWF", href: "/masters/lwf-rates" },
            { label: "Deduction Rates", href: "/masters/deduction-rates" },
          ] },
          // Masters redesign (2026-11-28): "By state" first; the two old tabs stay.
          { label: "Professional Tax", href: "/masters/pt-by-state", ready: true, tabs: [
            { label: "By state", href: "/masters/pt-by-state" },
            { label: "Professional Tax Slabs", short: "PT Slabs", href: "/masters/professional-tax-slabs" },
            { label: "State PT Configs", href: "/masters/state-pt-configs" },
          ] },
          { label: "Income Tax (TDS)", href: "/masters/tds-overview", ready: true, tabs: [
            { label: "Overview", href: "/masters/tds-overview" },
            { label: "TDS Slabs", href: "/masters/tds-slabs" },
            { label: "TDS Regime Config", href: "/masters/tds-regime-config" },
          ] },
          { label: "Exit & Settlement", href: "/masters/gratuity-policies", ready: true, tabs: [
            { label: "Gratuity Policies", short: "Gratuity", href: "/masters/gratuity-policies" },
            { label: "Full & Final Config", short: "Full & Final", href: "/masters/full-and-final-config" },
          ] },
        ],
      },
      {
        // Recruitment masters — BRD v6.4 §11/§12/§13.
        label: "Recruitment",
        items: [
          // One page for every recruitment master (2026-11-26): SLA & sourcing,
          // interview rounds / types / score & weightage / panel / process, and
          // joining documents / stage-wise / other docs / checklist / BGV. Their
          // old /masters/* URLs redirect to the matching tab.
          { label: "Recruitment Setup", short: "Setup", href: "/recruitment/setup", ready: true },
          // Recruitment email wording moved to Communication → Mail Templates
          // (one place for every mail). The old Email Templates page stays
          // reachable by URL and its saved wording is still used until the
          // company saves its own on the new page.
        ],
      },
      {
        label: "Performance",
        items: [
          { label: "Performance Setup", href: "/masters/performance-cycles", ready: true, tabs: [
            { label: "Performance Cycles", href: "/masters/performance-cycles" },
            { label: "KRA Master", short: "KRA", href: "/masters/kra" },
            { label: "KPI Master", short: "KPI", href: "/masters/kpi" },
            { label: "Rating Scale", short: "Rating", href: "/masters/rating-scales" },
            { label: "Industry Setup", short: "Industry", href: "/masters/performance-library" },
          ] },
        ],
      },
      {
        // Learning setup (moved out of the Learning menu 2026-11-17). Each
        // /masters/learning/* page re-exports its src/app/learning/* page, so
        // the old /learning URLs keep working for links and notifications.
        label: "Learning",
        items: [
          // 2026-11-28 learning masters rework (docs/LEARNING_MASTERS_2026-11-28.md), in setup
          // order, for online and classroom training alike: levels and skills → what each role
          // needs → the trainings and their level steps → how a score / practical sets a level
          // → who may assign, review and sign off → classroom resources → policy.
          { label: "Skills & Levels", href: "/masters/learning/skill-levels", ready: true, tabs: [
            { label: "Skill Levels", href: "/masters/learning/skill-levels" },
            { label: "Skills", href: "/masters/learning/skills" },
            // Competencies plus Role Requirements (which role needs which level) — what creates a gap.
            { label: "Competencies & Role Requirements", short: "Role Requirements", href: "/masters/learning/competencies" },
          ] },
          { label: "Training Catalogue", short: "Catalogue", href: "/masters/learning/training-catalogue", ready: true, tabs: [
            { label: "Catalogue", href: "/masters/learning/training-catalogue" },
            { label: "Classroom Programs", short: "Programs", href: "/masters/learning/programs" },
            // A skill gap gets its matching training automatically (off by default).
            { label: "Auto-assign", href: "/masters/learning/auto-assign" },
          ] },
          { label: "Assessment Setup", short: "Assessment", href: "/masters/learning/score-bands", ready: true, tabs: [
            { label: "Score Bands", href: "/masters/learning/score-bands" },
            { label: "Online Course Settings", short: "Course Settings", href: "/masters/learning/online-course-settings" },
            { label: "Question Bank", href: "/masters/learning/question-bank" },
            { label: "Checklists", href: "/masters/learning/checklists" },
          ] },
          { label: "Learning Roles", short: "Roles", href: "/masters/learning/learning-roles", ready: true },
          // Phase 7: appraisal KPI / competency → skill level, so a weak result becomes a skill gap.
          { label: "Performance Link", short: "Perf. Link", href: "/masters/learning/performance-link", ready: true },
          { label: "Classroom Setup", short: "Classroom", href: "/masters/learning/trainers", ready: true, tabs: [
            { label: "Trainers", href: "/masters/learning/trainers" },
            { label: "Venues", href: "/masters/learning/venues" },
            { label: "Providers", href: "/masters/learning/providers" },
            { label: "Methods", href: "/masters/learning/methods" },
            { label: "Mentors", href: "/masters/learning/mentors" },
            { label: "Resources", href: "/masters/learning/resources" },
          ] },
          { label: "Learning Policy", short: "Policy", href: "/masters/learning/policies", ready: true },
          // Certificate designs, signatory, numbering and which course prints with which template.
          { label: "Certificate Templates", short: "Certificates", href: "/masters/learning/certificate-templates", ready: true },
          { label: "Other Setup", href: "/masters/learning/budgets", ready: true, tabs: [
            { label: "Training Budgets", short: "Budgets", href: "/masters/learning/budgets" },
            { label: "Certification Master", href: "/masters/learning/certifications" },
            { label: "Training Documents", href: "/masters/learning/documents" },
            { label: "Industry Setup", href: "/masters/learning/industry-setup" },
          ] },
        ],
      },
      {
        // Every mail the system sends, in each company's own branding.
        label: "Communication",
        items: [
          { label: "Mail Templates", href: "/masters/mail-templates", ready: true },
          // Logo, company details, signatory, signature and seal: one record used by reports, documents and mail.
          { label: "Company Branding", href: "/masters/company-branding", ready: true },
          { label: "Document Templates", href: "/masters/document-templates", ready: true },
        ],
      },
      {
        label: "Workflow & System",
        items: [
          { label: "Approval Workflows", href: "/masters/approval-chain", ready: true, tabs: [
            { label: "Approval Chain Configuration", short: "Approval Chain", href: "/masters/approval-chain" },
            { label: "Recruitment Approval Matrix", short: "Recruitment Matrix", href: "/masters/recruitment-approval" },
            { label: "Joining Approval Matrix", short: "Joining Matrix", href: "/masters/joining-approval" },
          ] },
          { label: "Dropdown Master", href: "/masters/dropdown-master", ready: true },
        ],
      },
    ],
  },

  {
    label: "Recruitment",
    key: "recruitment",
    icon: "recruitment",
    href: "/recruitment",
    groups: [
      {
        label: "Overview",
        items: [{ label: "Dashboard", href: "/recruitment/dashboard", ready: true }],
      },
      {
        // BRD v6.4 §16.4 — 4 tab-based pages replace the old 11-item flat list.
        // Old routes (/recruitment/offer-letter, /recruitment/joining-form, …)
        // redirect to the matching tab inside Selection & Joining.
        label: "Pipeline",
        items: [
          { label: "Applicants", href: "/recruitment/applicants", ready: true },
          { label: "Interviews", href: "/recruitment/interviews", ready: true },
          { label: "Selection & Joining", short: "Joining", href: "/recruitment/offer-joining", ready: true },
          { label: "Reports", href: "/recruitment/reports", ready: true },
        ],
      },
      {
        label: "Hiring",
        items: [
          { label: "Job Openings", href: "/recruitment/job-postings", ready: true },
          { label: "Internship", href: "/recruitment/internship", ready: true },
        ],
      },
    ],
  },

  {
    label: "Employees",
    key: "employees",
    icon: "employee",
    href: "/employees",
    // Regrouped 2026-10-27 (approved proposal, artifact "Employees Menu
    // Restructure"): 22 links → 9. Each lifecycle action sits with its own
    // letter as tabs; src/app/employees/layout.tsx shows the tab strip. No
    // page, route or API moved: every href below is the page's original URL.
    // Nothing is off the menu — every page is in use.
    groups: [
      {
        label: "Profile",
        items: [
          // `exact`: /employees/123, /employees/new and /employees/bulk-upload
          // sit under /employees but are not this link's tabs.
          { label: "Employee Master", href: "/employees", ready: true, tabs: [
            { label: "Employee Master", href: "/employees", exact: true },
            { label: "Employee Activity", href: "/employees/activity" },
          ] },
        ],
      },
      {
        label: "Lifecycle",
        items: [
          { label: "Confirmation", href: "/employees/lifecycle/confirmation", ready: true, tabs: [
            { label: "Confirmation", href: "/employees/lifecycle/confirmation" },
            { label: "Confirmation Letter", href: "/employees/letters/confirmation-letter" },
          ] },
          { label: "Transfer", href: "/employees/lifecycle/transfer", ready: true, tabs: [
            { label: "Transfer", href: "/employees/lifecycle/transfer" },
            { label: "Internal Transfer Letter", href: "/employees/letters/internal-transfer-letter" },
          ] },
          // Promotion and Designation Change change the same job fields
          // through the same approval; only the recorded reason differs.
          { label: "Promotion & Designation", href: "/employees/lifecycle/promotion", ready: true, tabs: [
            { label: "Promotion", href: "/employees/lifecycle/promotion" },
            { label: "Designation Change", href: "/employees/lifecycle/designation-change" },
            { label: "Promotion Letter", href: "/employees/letters/promotion-letter" },
            { label: "Designation Change Letter", href: "/employees/letters/designation-change-letter" },
          ] },
          // Increment is a read-only view of Payroll > Salary Revision.
          { label: "Increment", href: "/employees/lifecycle/increment", ready: true, tabs: [
            { label: "Increment", href: "/employees/lifecycle/increment" },
            { label: "Increment Letter", href: "/employees/letters/increment-letter" },
            { label: "Announce Revisions", href: "/employees/lifecycle/increment/announce" },
          ] },
        ],
      },
      {
        label: "Letters & Certificates",
        items: [
          { label: "Certificates", href: "/employees/letters/service-letter", ready: true, tabs: [
            { label: "Service Letter", href: "/employees/letters/service-letter" },
            { label: "Bonafide Certificate", href: "/employees/letters/bonafide-certificate" },
          ] },
          { label: "Disciplinary", href: "/employees/discipline", ready: true, tabs: [
            { label: "Discipline Register", href: "/employees/discipline" },
            { label: "Warning Letter", href: "/employees/letters/warning-letter" },
            { label: "Show Cause Notice", href: "/employees/letters/show-cause-notice" },
          ] },
          { label: "Internship", href: "/employees/letters/internship-acceptance", ready: true, tabs: [
            { label: "Internship Acceptance", href: "/employees/letters/internship-acceptance" },
            { label: "Internship Completion", href: "/employees/letters/internship-completion" },
          ] },
        ],
      },
      {
        label: "Separation",
        items: [
          { label: "Exit & Separation", href: "/employees/separation/exit-form", ready: true, tabs: [
            { label: "Exit Form", href: "/employees/separation/exit-form" },
            { label: "Exit Interview Details", short: "Exit Interview", href: "/employees/separation/exit-interview" },
            { label: "No Due Form", href: "/employees/separation/no-due-form" },
            { label: "Relieving Letter", href: "/employees/separation/relieving-letter" },
          ] },
        ],
      },
    ],
  },

  {
    label: "Workforce",
    key: "workforce",
    icon: "workforce",
    href: "/workforce",
    // Regrouped 2026-10-27 (approved proposal, artifact "Workforce Menu
    // Restructure"): 19 links in 6 groups → 10 links in 5 groups. A leaf
    // with `tabs` opens its first tab; src/app/workforce/layout.tsx shows the
    // tab strip. No page, route or API moved: every href is the page's
    // original URL.
    //
    // Off this menu (pages kept, every old link still works):
    // OT Approval — the same page as Approval Center → OT Approval.
    // Comp-Off Approval — re-exports the Comp-off Request screen; also in
    // Approval Center. Shift Notifications — lists the signed-in user's own
    // shift-change notices, so it suits self-service, not the HR menu (team
    // to decide whether it moves to Services).
    groups: [
      {
        label: "Attendance",
        items: [
          { label: "Attendance Overview", href: "/workforce/attendance/overview", ready: true },
          { label: "Biometric Integration", short: "Biometric", href: "/workforce/attendance/biometric", ready: true },
          // Day by day, the month, then the final grid HR checks before payroll.
          { label: "Daily & Monthly", href: "/workforce/attendance/daily", ready: true, tabs: [
            { label: "Daily Attendance", href: "/workforce/attendance/daily" },
            { label: "Monthly Attendance", href: "/workforce/attendance/monthly" },
            { label: "Time Office Final", href: "/workforce/attendance/time-office-final" },
            // Live On-Duty of the day: who is out, OD out / OD in, approval status (src/lib/liveOnDuty.ts).
            { label: "Today's OD", href: "/workforce/attendance/today-od" },
          ] },
          // The salary month moving between desks; the same screen as Payroll > Month Close.
          { label: "Month Close", href: "/workforce/attendance/month-close", ready: true },
          // On-duty GPS route, km travelled and Day 360 for field staff (needs workforce.tracking.view).
          { label: "Field Tracking", href: "/workforce/attendance/field-tracking", ready: true },
          // Face photos each in-app punch selfie is compared with; HR reviews what employees send (needs workforce.face.manage).
          { label: "Face Enrollment", href: "/workforce/attendance/face-enrollment", ready: true },
          // When the daily employee mail, HR/admin summary and weekly report go out (workforce.attendance.view / .edit).
          { label: "Attendance Mail", href: "/workforce/attendance/mail-schedule", ready: true },
        ],
      },
      {
        label: "Shifts",
        items: [
          { label: "Shift Planning", href: "/workforce/shift-plan", ready: true, tabs: [
            { label: "Shift Plan", href: "/workforce/shift-plan" },
            { label: "Bulk Shift Upload", href: "/workforce/bulk-shift-upload" },
          ] },
          { label: "Shift Change Request", short: "Shift Change", href: "/workforce/shift-change-request", ready: true },
        ],
      },
      {
        label: "Leave",
        items: [
          { label: "Leave", href: "/workforce/leave/entry", ready: true, tabs: [
            { label: "Leave Entry", href: "/workforce/leave/entry" },
            { label: "Leave Approval", href: "/workforce/leave/approval" },
            { label: "Leave History", href: "/workforce/leave/history" },
          ] },
        ],
      },
      {
        label: "Requests",
        items: [
          // HR sees every claim here and approves the pending ones.
          { label: "Comp-Off", href: "/workforce/comp-off-request", ready: true },
          { label: "Permission Policy & Usage", short: "Permission", href: "/workforce/permission", ready: true },
        ],
      },
      {
        label: "Benefits",
        items: [
          // Benefit components themselves are configured in Masters → Pay Components.
          { label: "Benefits Overview", href: "/workforce/benefits", ready: true },
          // HR enters here; the Company Admin approves from Approvals → Payroll, so it is hidden from that role.
          { label: "Incentives", href: "/workforce/benefits/performance-incentive", hiddenForRole: "company-admin", ready: true, tabs: [
            { label: "Performance Incentive", href: "/workforce/benefits/performance-incentive" },
            { label: "Double Machine & Other Incentives", short: "Other Incentives", href: "/workforce/benefits/other-incentives" },
          ] },
        ],
      },
    ],
  },

  {
    label: "Payroll",
    key: "payroll",
    icon: "payroll",
    href: "/payroll",
    groups: [
      {
        label: "Overview",
        items: [{ label: "Payroll Summary", href: "/payroll/outputs/summary", ready: true }],
      },
      {
        label: "Processing",
        items: [
          { label: "Month Close", href: "/payroll/month-close", ready: true },
          { label: "Salary Processing", href: "/payroll/processing/salary", ready: true },
          { label: "Project Allocations", short: "Project Alloc", href: "/payroll/project-allocations", ready: true },
          { label: "Additions & Deductions", href: "/payroll/processing/additions-deductions", ready: true },
          { label: "Loans & Advances", href: "/payroll/loans", ready: true },
          { label: "Salary Revision", href: "/payroll/processing/revision", ready: true },
          { label: "Arrears", href: "/payroll/processing/arrears", ready: true },
          { label: "Manual Arrears", href: "/payroll/processing/manual-arrears", ready: true },
          { label: "Bonus", href: "/payroll/processing/bonus", ready: true },
          { label: "Gratuity", href: "/payroll/processing/gratuity", ready: true },
          { label: "Leave Encashment", href: "/payroll/processing/leave-encashment", ready: true },
          { label: "Professional Tax", href: "/payroll/processing/professional-tax", ready: true },
          { label: "Full & Final Settlement", short: "Full & Final", href: "/payroll/processing/full-and-final", ready: true },
        ],
      },
      {
        label: "Statutory",
        items: [
          { label: "PF", href: "/payroll/statutory/pf", ready: true },
          { label: "ESI", href: "/payroll/statutory/esi", ready: true },
          { label: "Professional Tax", href: "/payroll/statutory/professional-tax", ready: true },
          { label: "TDS", href: "/payroll/statutory/tds", ready: true },
          { label: "Labour Welfare Fund", short: "LWF", href: "/payroll/statutory/lwf", ready: true },
        ],
      },
      {
        label: "Outputs",
        items: [
          { label: "Payslip (Individual)", short: "Payslip", href: "/payroll/outputs/payslip", ready: true },
          { label: "Payslip (Bulk)", short: "Bulk Payslip", href: "/payroll/outputs/payslip-bulk", ready: true },
          { label: "Bank Transfer File", short: "Bank Transfer", href: "/payroll/outputs/bank-transfer", ready: true },
          { label: "Send to Bank", short: "Send to Bank", href: "/payroll/outputs/bank-mail", ready: true },
          { label: "Salary Reconciliation", short: "Reconciliation", href: "/payroll/outputs/reconciliation", ready: true },
        ],
      },
    ],
  },

  {
    // KPI/KRA Performance Management — BRD §17 goal setting plus §18-§27
    // assessment (docs/PERFORMANCE_ASSESSMENT_SCOPE_2026-09-22.md). Masters
    // live under Masters > Performance > Performance Setup.
    label: "Performance",
    icon: "award",
    href: "/performance",
    groups: [
      {
        label: "Overview",
        items: [{ label: "Cycle Overview", href: "/performance", ready: true }],
      },
      {
        label: "Goal Setting",
        items: [
          { label: "Goal Templates", href: "/performance/goal-templates", ready: true },
          { label: "Goal Assignment", href: "/performance/goal-assignment", ready: true },
          { label: "My Goals", href: "/performance/my-goals", ready: true, selfService: true },
          // HR approves target changes managers request from Goal Assignment (BRD §36).
          { label: "KPI Revisions", short: "Revisions", href: "/performance/kpi-revisions", ready: true },
        ],
      },
      {
        label: "Tracking",
        items: [
          // Monthly actuals entered by the reporting manager / HOD (and HR). A plain
          // Employee-role manager needs selfService to see it; managerOnly hides it from everyone else.
          { label: "Monthly KPI Entry", short: "KPI Entry", href: "/performance/kpi-tracking", ready: true, selfService: true, managerOnly: true, hrAlso: true },
        ],
      },
      {
        label: "Assessment",
        items: [
          { label: "My Assessment", href: "/performance/my-assessment", ready: true, selfService: true },
          { label: "My Performance", href: "/performance/my-performance", ready: true, selfService: true },
          // 360 feedback (2026-12-08): any employee a lead asks to rate a colleague.
          { label: "Give Feedback", href: "/performance/give-feedback", ready: true, selfService: true },
          // selfService + managerOnly: a reporting manager is usually a plain Employee-role login, so
          // without selfService the ESS menu dropped this and managers had no way to rate their team.
          { label: "Team Assessment", short: "Team", href: "/performance/team-assessment", ready: true, managerQueue: true, managerOnly: true, selfService: true },
          // Reporting managers enter the Individual % for their team here (HR enters the Company % under Workforce → Benefits).
          { label: "Team Incentive", short: "Team Incentive", href: "/performance/team-incentive", ready: true, selfService: true, managerOnly: true },
          { label: "HR Finalisation", short: "Finalisation", href: "/performance/hr-finalization", ready: true },
        ],
      },
    ],
  },

  {
    label: "Learning & Development",
    key: "learning",
    icon: "learning",
    short: "Learning",
    href: "/learning",
    groups: [
      // 2026-11-30 (Suresh): five links, every Learning page a tab: Dashboard first (2026-12-01), then in the order the work happens. Brings back the pages taken off on 2026-11-27.
      // Setup lives under Masters → Learning; Test Review under Approvals → Learning.
      {
        label: "Learning",
        items: [
          { label: "Dashboard", href: "/learning/dashboard", ready: true, tabs: [
            { label: "Training Dashboard", short: "Dashboard", href: "/learning/dashboard" },
            { label: "Certificates", href: "/learning/certificates" },
            { label: "Training Reports", short: "Reports", href: "/learning/reports" },
            { label: "Learning Card", href: "/learning/reports/learning-card" },
            { label: "Skill Coverage", href: "/learning/skill-coverage" },
            { label: "Audit Trail", href: "/learning/audit" },
          ] },
          // selfService + managerOnly + hrAlso: a reporting manager rates their own team here.
          // The grid (employees × skills, click a gap to assign training) first; the old gap list stays as a tab.
          { label: "Skill Matrix", href: "/learning/skill-grid", ready: true, selfService: true, managerOnly: true, hrAlso: true, tabs: [
            { label: "Grid", href: "/learning/skill-grid" },
            { label: "Gap list", href: "/learning/skill-matrix" },
          ] },
          // Course builder (lessons, videos, tests, final test), learning paths, progress report (BRD FR-34).
          // A course raises its linked skill when the final test is accepted (BRD FR-29).
          { label: "Online Training", href: "/learning/courses", ready: true, tabs: [
            { label: "Courses", href: "/learning/courses" },
            { label: "Learning Paths", href: "/learning/learning-paths" },
            { label: "Course Progress", short: "Progress", href: "/learning/course-progress" },
          ] },
          // The classroom cycle: need → plan → session → nominations → test → effectiveness.
          // Appraisals raise needs here, and a skill gap's classroom training arrives as an approved need.
          { label: "Classroom Training", href: "/learning/training-needs", ready: true, tabs: [
            { label: "Training Needs", short: "Needs", href: "/learning/training-needs" },
            { label: "Yearly Plan", href: "/learning/training-plan" },
            { label: "Monthly Plan", href: "/learning/monthly-plan" },
            { label: "Sessions", href: "/learning/training-calendar" },
            { label: "Nominations", href: "/learning/nominations" },
            { label: "Assessments", short: "Tests", href: "/learning/assessments" },
            { label: "Effectiveness", href: "/learning/effectiveness" },
          ] },
          { label: "Other Training", href: "/learning/induction", ready: true, tabs: [
            { label: "Induction", href: "/learning/induction" },
            { label: "On-the-Job Training", short: "On-the-Job (OJT)", href: "/learning/ojt" },
            { label: "External Training", href: "/learning/external" },
            { label: "Development Plan", short: "Development Plan (IDP)", href: "/learning/idp" },
            { label: "Compliance", href: "/learning/compliance" },
            { label: "Recommendations", href: "/learning/recommendations" },
          ] },
        ],
      },
    ],
  },

  {
    label: "Visitor",
    key: "visitor",
    icon: "visitor",
    href: "/visitor",
    groups: [
      {
        label: "Overview",
        items: [
          { label: "Visitor Overview", href: "/visitor/overview", ready: true },
          { label: "Security Dashboard", href: "/dashboard/security", ready: true },
        ],
      },
      {
        label: "Gate",
        items: [
          { label: "Security Desk", href: "/visitor/security-desk", ready: true },
          { label: "Gate Inward", href: "/visitor/gate-inward", ready: true },
          { label: "Gate Outward", href: "/visitor/gate-outward", ready: true },
        ],
      },
      {
        label: "Material",
        items: [
          { label: "GNR Register", href: "/visitor/gnr", ready: true },
        ],
      },
      {
        label: "Visitor",
        items: [
          { label: "Vendor", href: "/visitor/vendor", requiredRole: "company-admin", ready: true },
          { label: "Visitor Pass", href: "/visitor/pass", ready: true },
          { label: "Directory", href: "/visitor/directory", ready: true },
        ],
      },
      {
        label: "Configuration",
        items: [
          { label: "Watchlist", href: "/visitor/watchlist", requiredRole: "company-admin", ready: true },
          { label: "Approval Rules", href: "/visitor/approval-rules", requiredRole: "company-admin", ready: true },
          { label: "GNR Routing", href: "/visitor/gnr-routing", requiredRole: "company-admin", ready: true },
        ],
      },
    ],
  },

  {
    label: "Document Management",
    key: "documents",
    icon: "document",
    short: "Documents",
    href: "/documents",
    groups: [
      {
        label: "Repository",
        items: [
          { label: "Recruitment Documents", short: "Recruitment", href: "/documents/recruitment", ready: true },
          { label: "Employee Documents", short: "Employee", href: "/documents/employee", ready: true },
          { label: "Letters & Certificates", short: "Letters", href: "/documents/letters", ready: true },
          { label: "Lifecycle Documents", short: "Lifecycle", href: "/documents/lifecycle", ready: true },
          { label: "Payroll Documents", short: "Payroll", href: "/documents/payroll", ready: true },
          { label: "Compliance Documents", short: "Compliance", href: "/documents/compliance", ready: true },
          { label: "Document Types", short: "Types", href: "/documents/types", ready: true },
        ],
      },
    ],
  },

  {
    label: "Approval Center",
    key: "approval-center",
    icon: "approval",
    short: "Approvals",
    href: "/approvals",
    groups: [
      {
        label: "Overview",
        items: [
          { label: "Unified Approvals", short: "All Approvals", href: "/approvals", ready: true },
        ],
      },
      {
        label: "Recruitment",
        items: [
          { label: "Interview Override Approval", short: "Override", href: "/approvals/recruitment/interview-override", ready: true },
          { label: "Final Selection Approval", short: "Selection", href: "/approvals/recruitment/final-selection", ready: true },
          { label: "Offer Approval", short: "Offer", href: "/approvals/recruitment/offer", ready: true },
          { label: "Employee Joining Approval", short: "Employee Joining", href: "/approvals/recruitment/joining", ready: true },
          { label: "Headcount Extension Approval", short: "Headcount", href: "/approvals/recruitment/headcount", ready: true },
        ],
      },
      {
        label: "Employees",
        items: [
          { label: "Confirmation", href: "/approvals/employees/confirmation", ready: true },
          { label: "Transfer", href: "/approvals/employees/transfer", ready: true },
          { label: "Promotion", href: "/approvals/employees/promotion", ready: true },
          { label: "Designation Change", href: "/approvals/employees/designation-change", ready: true },
          { label: "Increment", href: "/approvals/employees/increment", ready: true },
        ],
      },
      {
        label: "Workforce",
        items: [
          { label: "Leave Approval", short: "Leave", href: "/approvals/workforce/leave", ready: true, managerQueue: true },
          // Punches that landed on approved leave days — HR decides present / keep leave.
          { label: "Leave Conflicts", short: "Conflicts", href: "/approvals/workforce/leave-conflicts", ready: true },
          { label: "Mispunch Approval", short: "Mispunch", href: "/approvals/workforce/mispunch", ready: true, managerQueue: true },
          { label: "OT Approval", short: "Overtime", href: "/approvals/workforce/overtime", ready: true, managerQueue: true },
          // LOM is an HR determination, not an employee request — no manager stage.
          { label: "LOM Approval", short: "LOM", href: "/approvals/workforce/lom", ready: true },
          // Comp-Off claims for weekly-off/holiday work are approved or rejected
          // here (CompOffRequest). Comp-Off earned by settling OT as Comp-Off in
          // OT Approval, and spent as a "Compensatory Off" leave, is reviewed on
          // Leave Approval.
          { label: "Comp-Off Approval", short: "Comp-Off", href: "/workforce/comp-off-approval", ready: true },
          // Employees asking to be paid for a comp-off day (Comp-Off Policy > Employee can: cash / either).
          { label: "Comp-Off Cash Approval", short: "Comp-Off Cash", href: "/approvals/workforce/comp-off-cash", ready: true, managerQueue: true },
          { label: "Permission Approval", short: "Permission", href: "/approvals/workforce/permission", ready: true, managerQueue: true },
          // Employees ask for a benefit component from ESS → My Benefits; HR enrols them by approving here.
          { label: "Benefit Request Approval", short: "Benefit Requests", href: "/approvals/workforce/benefit-requests", ready: true },
        ],
      },
      {
        label: "Audit",
        items: [
          { label: "Approval History", short: "History", href: "/approvals/history", ready: true },
        ],
      },
      {
        label: "Payroll",
        items: [
          { label: "Salary Processing Approval", short: "Salary Processing", href: "/approvals/payroll/salary-processing", ready: true },
          { label: "Salary Revision Approval", short: "Salary Revision", href: "/approvals/payroll/salary-revision", ready: true },
          { label: "Loan Approval", short: "Loans", href: "/approvals/payroll/loans", ready: true },
          // Multi-day petrol claims from ESS > My Benefits; the same queue also sits on Workforce > Benefits.
          { label: "Petrol Claim Approval", short: "Petrol Claims", href: "/approvals/payroll/petrol-claims", ready: true },
          // HR sends these for approval; only the Company Admin approves, so only they see the queues.
          { label: "Performance Incentive Approval", short: "Perf. Incentive Approval", href: "/approvals/payroll/performance-incentive", requiredRole: "company-admin", ready: true },
          { label: "Other Incentive Approval", short: "Other Incentive Approval", href: "/approvals/payroll/other-incentives", requiredRole: "company-admin", ready: true },
          { label: "Full & Final Settlement Approval", short: "Full & Final", href: "/approvals/payroll/full-and-final", ready: true },
        ],
      },
      {
        label: "Visitor",
        items: [{ label: "Visitor Pass Approval", short: "Visitor Pass", href: "/approvals/visitor/pass", ready: true }],
      },
      {
        label: "Learning",
        items: [
          // Classroom nominations (back 2026-11-28: the client trains classroom + online).
          { label: "Nomination Approval", short: "Nominations", href: "/approvals/learning/nominations", ready: true },
          // Online course test results: HR or the reporting manager accepts or orders a retest.
          { label: "Test Review", href: "/approvals/learning/test-review", ready: true },
          // Hands-on check before a skill that needs it moves up a level (Masters → Skills).
          { label: "Practical Sign-off", short: "Sign-off", href: "/approvals/learning/practical-signoff", ready: true },
          { label: "External Training Approval", short: "External Training", href: "/approvals/learning/external-training", ready: true },
        ],
      },
      {
        label: "Documents",
        // Documents employees upload from ESS; verifying here and in the Documents module is the same action.
        items: [{ label: "Document Verification", short: "Verification", href: "/approvals/documents/verification", ready: true }],
      },
    ],
  },

  {
    label: "Services",
    icon: "services",
    href: "/ess/services",
    // One sidebar link to the Services overview, whose tiles open each page.
    singleLink: true,
    groups: [
      {
        label: "Request & Approval",
        items: [
          // Services home: balances, one tile per service below, open requests.
          { label: "All Services", short: "Overview", href: "/ess/services", ready: true },
          { label: "Attendance", href: "/ess/attendance", ready: true },
          { label: "Attendance Punch", short: "Clock In/Out", href: "/ess/attendance-punch", ready: true },
          { label: "Leave Management", short: "Leave", href: "/ess/leave", ready: true },
          { label: "Permission Requests", short: "Permission", href: "/ess/permission", ready: true },
          { label: "Mis-Punch Requests", short: "Mis-Punch", href: "/ess/mis-punch", ready: true },
          { label: "Shift Change Request", short: "Shift Change", href: "/ess/shift-change", ready: true },
          { label: "Comp-Off Request", short: "Comp-Off", href: "/ess/comp-off", ready: true },
          { label: "OT Requests", short: "OT Request", href: "/ess/ot-request", ready: true },
          { label: "Leave Encashment", short: "Encashment", href: "/ess/leave-encashment", ready: true },
          { label: "Holiday Calendar", short: "Holidays", href: "/ess/holiday-calendar", ready: true },
          // Online learning start page: next step, paths, weekly hours, due dates, goals.
          { label: "Learning", href: "/ess/learning", ready: true },
          // The employee's skills: level vs what the job needs, and training under way.
          { label: "My Skills", href: "/ess/my-skills", ready: true },
          // Classroom sessions the employee is nominated for (back 2026-11-28: classroom + online).
          { label: "My Trainings", href: "/ess/my-trainings", ready: true },
          // E-learning: assigned and self-chosen courses, learning paths, quizzes.
          { label: "My Courses", href: "/ess/my-courses", ready: true },
          { label: "My Interviews", href: "/ess/my-interviews", ready: true, interviewerOnly: true },
          { label: "Remote & Field Work", short: "Remote/Field", href: "/ess/remote-field", ready: true, selfService: true },
        ],
      },
      {
        // Lived under Profile → My Information; moved here so employees find
        // them beside the other requests, and so Admin > Roles can switch
        // them per role like every other Services item.
        label: "Loans & Benefits",
        items: [
          { label: "My Loans", short: "Loans", href: "/ess/loans", ready: true },
          { label: "My Benefits", short: "Benefits", href: "/ess/benefits", ready: true },
        ],
      },
      {
        label: "History",
        items: [
          { label: "My Approval History", short: "Approval History", href: "/ess/approval-history", ready: true },
        ],
      },
    ],
  },

  {
    label: "Profile",
    icon: "profile",
    href: "/ess/profile",
    groups: [
      {
        label: "My Information",
        items: [
          { label: "Profile Update", href: "/ess/profile", ready: true },
          { label: "Document Download", short: "Documents", href: "/ess/documents", ready: true },
          { label: "Payslip Download", short: "Payslip", href: "/ess/payslip", ready: true },
          { label: "My OT", short: "My OT", href: "/reports/attendance/overtime", ready: true },
          { label: "Full & Final Statement", short: "F&F", href: "/ess/fnf", ready: true },
        ],
      },
    ],
  },

  {
    label: "Visitors",
    icon: "visitor",
    href: "/ess/visitor-request",
    groups: [
      {
        label: "Visitor Pass",
        items: [
          { label: "Visitor Pass Request", short: "Pass Request", href: "/ess/visitor-request", ready: true },
        ],
      },
    ],
  },

  {
    label: "Compliance",
    key: "compliance",
    icon: "compliance",
    href: "/compliance",
    groups: [
      {
        label: "Factory Compliance",
        items: [
          { label: "Form 25 - Muster Roll", short: "Form 25 Muster Roll", href: "/compliance/form-25", ready: true },
          { label: "Form 15 - Leave with Wages", short: "Form 15 Leave Wages", href: "/compliance/form-15", ready: true },
          { label: "Form 25B - Payslip & Time Card", short: "Form 25B Payslip", href: "/compliance/form-25b", ready: true },
          { label: "Form 25C - Identity Card", short: "Form 25C ID Card", href: "/compliance/form-25c", ready: true },
          { label: "Form 21 - Half-Yearly Return", short: "Form 21 Half-Yearly", href: "/compliance/form-21", ready: true },
          { label: "Form 22 - Annual Return", short: "Form 22 Annual", href: "/compliance/form-22", ready: true },
          { label: "ASI Return", href: "/compliance/asi-return", ready: true },
        ],
      },
    ],
  },

  {
    label: "Reports",
    key: "reports",
    icon: "reports",
    href: "/reports",
    // The Reports home (/reports) lists exactly these entries, with their
    // `description`, so the menu and the home page can't drift apart. Every
    // href here is a real report page — redirect-only aliases
    // (finance/headcount, payroll/ot-comparison, payroll/bank-statement)
    // stay as URLs but are not listed.
    groups: [
      {
        label: "Overview",
        items: [{ label: "All Reports", href: "/reports", ready: true }],
      },
      {
        label: "Employee",
        items: [
          { label: "Employee Summary", short: "Summary", href: "/reports/employee/summary", ready: true, description: "Directory register — code, designation, department, join date and status." },
          { label: "KYC Report", short: "KYC", href: "/reports/employee/kyc", ready: true, description: "Which statutory documents are on file per employee, and their verification state." },
          { label: "Birthday List", short: "Birthdays", href: "/reports/employee/birthday", ready: true, description: "Employees ordered by their next upcoming birthday." },
          { label: "Headcount", href: "/reports/headcount", ready: true, description: "Headcount by department, type, designation and gender, with the FY movement grid." },
        ],
      },
      {
        label: "Attendance",
        items: [
          { label: "Attendance Summary", short: "Summary", href: "/reports/attendance-summary", ready: true, description: "Company attendance totals for a period, with a per-employee breakdown." },
          { label: "Attendance Statement", short: "Statement", href: "/reports/attendance/statement", ready: true, description: "Daily in/out, shift, late, early-out and OT per employee for a month." },
          { label: "Muster Report", short: "Muster", href: "/reports/attendance/muster", ready: true, description: "Names against dates for the month — P, A, L, WO, HO per day, with totals. Excel and PDF." },
          { label: "Leave Report", short: "Leave", href: "/reports/attendance/leave-summary", ready: true, description: "Leave applications and balances per employee for the month." },
          { label: "Comp-Off Report", short: "Comp-Off", href: "/reports/attendance/comp-off", ready: true, description: "Comp-off balances, transactions and requests matched to OT days settled as comp-off." },
        ],
      },
      {
        label: "Payroll",
        // Seven main reports, one per part of the payslip. A report with
        // `tabs` is one card over several existing report pages; the Reports
        // layout shows them as buttons (ReportTabStrip), so no report page was
        // removed. `secondary` ones sit under "More" on the folder page.
        items: [
          { label: "Overall Salary Processing Report", short: "Overall", href: "/reports/payroll/overall", ready: true, description: "Everything in one sheet: salary, OT, benefits, deductions, LOM, LOP and net pay, with Pending / On Hold / Processed.", tabs: [
            { label: "Overall Salary Processing Report", short: "Overall", href: "/reports/payroll/overall" },
            { label: "Payroll Summary", short: "Summary", href: "/reports/payroll-summary" },
            { label: "Salary Statement", short: "Salary Register", href: "/reports/payroll/salary-statement" },
            { label: "Exception Report", short: "Exceptions", href: "/reports/exceptions" },
            { label: "Salary Reconciliation", short: "Reconciliation", href: "/reports/payroll/reconciliation" },
          ] },
          { label: "Salary Report", short: "Salary", href: "/reports/payroll/salary", ready: true, description: "Only the salary heads: Basic, HRA and the other earning components, per employee.", tabs: [
            { label: "Salary Report", short: "Salary", href: "/reports/payroll/salary" },
            { label: "Arrear Report", short: "Arrears", href: "/reports/payroll/arrears" },
            { label: "Salary Revision Report", short: "Salary Revision", href: "/reports/payroll/salary-revision" },
          ] },
          { label: "OT Report", short: "OT", href: "/reports/attendance/overtime", ready: true, description: "Only overtime: hours worked, the OT amount payroll computed, justification and the incentive register.", tabs: [
            { label: "OT Report", short: "OT", href: "/reports/attendance/overtime" },
            { label: "OT Justification Comparison", short: "Justification", href: "/reports/attendance/ot-justification" },
            { label: "OT & Other Incentive Register", short: "OT & Incentive Register", href: "/reports/payroll/ot-other-incentive" },
          ] },
          { label: "Benefits Report", short: "Benefits", href: "/reports/payroll/benefits", ready: true, description: "Petrol, incentives and the other benefit heads paid with the salary of the month.", tabs: [
            { label: "Benefits Report", short: "Benefits", href: "/reports/payroll/benefits" },
            { label: "Performance Incentive Report", short: "Performance Incentive", href: "/reports/payroll/performance-incentive" },
          ] },
          { label: "Deduction Report", short: "Deduction", href: "/reports/payroll/deductions", ready: true, description: "PF and ESI deducted per employee, with the employer share.", tabs: [
            { label: "Deduction Report", short: "PF & ESI", href: "/reports/payroll/deductions" },
            { label: "PT Slab Report", short: "PT Slabs", href: "/reports/payroll/pt-slab" },
          ] },
          { label: "LOM Report", short: "LOM", href: "/reports/payroll/lom", ready: true, description: "Loss of Minutes: the late / early-out deduction per employee for the month." },
          { label: "LOP Report", short: "LOP", href: "/reports/payroll/lop", ready: true, description: "Loss of Pay: LOP days and payable days per employee for the month." },
          { label: "Payslip Report", short: "Payslip", href: "/reports/payroll/payslip", ready: true, secondary: true, description: "Every active employee for the month, with each FORM-25B payslip as a PDF." },
          { label: "Bank Statement", href: "/reports/payroll/bank-letters", ready: true, secondary: true, description: "Salary credit grouped by bank: count, total net and the employees behind each letter." },
          { label: "F&F Settlement Register", short: "F&F Register", href: "/reports/payroll/full-and-final", ready: true, secondary: true, description: "Full and final settlements by last working day, with the component breakdown." },
        ],
      },
      {
        label: "Performance",
        items: [
          { label: "Goal Assignment Coverage", short: "Goal Coverage", href: "/reports/performance/goal-coverage", ready: true, description: "Who has goals for a cycle, who has accepted, and who has none yet." },
          { label: "Appraisal Results", short: "Appraisal Results", href: "/reports/performance/appraisal-results", ready: true, description: "Scores by part, final score and rating for a cycle, with each employee's learning: courses, certificates, skill gaps." },
        ],
      },
      {
        label: "Statutory",
        items: [
          { label: "PF Report", short: "PF", href: "/reports/statutory/pf", ready: true, description: "PF register for a payroll run — employee and employer shares." },
          { label: "ESI Report", short: "ESI", href: "/reports/statutory/esi", ready: true, description: "ESI register for a payroll run, employee and employer shares, and the monthly ESI return layout.", tabs: [
            { label: "ESI Report", short: "ESI Register", href: "/reports/statutory/esi" },
            { label: "ESI Return Report", short: "ESI Return", href: "/reports/statutory/esi-return" },
          ] },
          { label: "Professional Tax Report", short: "Professional Tax", href: "/reports/statutory/professional-tax", ready: true, description: "Half-yearly PT summary, employee-wise detail and the slab table." },
          { label: "Labour Welfare Fund Report", short: "LWF", href: "/reports/statutory/lwf", ready: true, description: "LWF register for a payroll run — employee and employer contributions." },
        ],
      },
      {
        label: "Visitor",
        items: [
          { label: "Visitor Register", short: "Visitor Register", href: "/reports/visitor/visitor-register", ready: true, description: "All visitor requests and gate passes." },
          { label: "Current Inside", short: "Current Inside", href: "/reports/visitor/current-inside", ready: true, description: "Visitors currently checked in on the premises." },
          { label: "GNR Register", short: "GNR Register", href: "/reports/visitor/gnr-register", ready: true, description: "All gate number register (GNR) records." },
          { label: "Gate Audit Trail", short: "Gate Audit", href: "/reports/visitor/gate-audit", ready: true, description: "Every gate action, the QR scan log, gate-wise movement and security-user activity." },
        ],
      },
      {
        label: "Business",
        items: [
          { label: "Attrition Report", short: "Attrition", href: "/reports/business/attrition", ready: true, description: "Monthly joins, exits and attrition rate across the financial year." },
          { label: "Increment Report", short: "Increment", href: "/reports/business/increment", ready: true, description: "Increments proposed through salary revision, with arrear and status." },
          { label: "Budget Report", short: "Budget", href: "/reports/business/budget", ready: true, description: "Budget vs actual salary cost, month by month across the financial year." },
          { label: "Bonus Report", short: "Bonus", href: "/reports/business/bonus", ready: true, description: "Accounting-year bonus register — eligibility, basis and amount per employee." },
        ],
      },
      {
        label: "Finance",
        items: [
          { label: "Salary to Bank Report", short: "Salary to Bank", href: "/reports/finance/salary-to-bank", ready: true, description: "Net-payable disbursal list for the run with bank account and IFSC, and the incentive (ATM) payout list.", tabs: [
            { label: "Salary to Bank Report", short: "Salary to Bank", href: "/reports/finance/salary-to-bank" },
            { label: "ATM List", href: "/reports/finance/atm-list" },
          ] },
          { label: "Cost Centre Report", short: "Cost Centre", href: "/reports/finance/cost-centre", ready: true, description: "Payroll headcount, gross and net per cost centre." },
          { label: "Project Cost", href: "/reports/finance/project-cost", ready: true, description: "Salary cost allocated to customer projects (Production / FAI split)." },
          { label: "TDS Report", short: "TDS", href: "/reports/finance/quarterly-tds", ready: true, description: "Employee-wise TDS by financial quarter, and the 24Q quarterly workings.", tabs: [
            { label: "Quarterly TDS Report", short: "Quarterly TDS", href: "/reports/finance/quarterly-tds" },
            { label: "TDS 24Q Statement", short: "TDS 24Q", href: "/reports/finance/tds-24q" },
          ] },
          { label: "Overall HRMS Budget Comparison", short: "Budget Comparison", href: "/reports/finance/budget-comparison", ready: true, description: "Department-wise budgeted vs actual salary cost for the payroll run." },
          { label: "Unpaid Salary & OT List", short: "Unpaid Salary & OT", href: "/reports/finance/unpaid-salary-ot", ready: true, description: "Payroll lines withheld from payment, with the reason for each." },
          { label: "ESI & PF Comparison (FY)", short: "ESI & PF (FY)", href: "/reports/finance/esi-pf-comparison", ready: true, description: "Employee-wise ESI and PF, employee and employer shares, summed across the FY." },
          { label: "Salary Comparison", short: "Comparison", href: "/reports/finance/salary-comparison", ready: true, description: "Per-employee gross and incentive against the previous month, and the month-wise FY comparison statement.", tabs: [
            { label: "Salary Comparison", short: "Month vs Previous", href: "/reports/finance/salary-comparison" },
            { label: "Comparison Statement", short: "FY Statement", href: "/reports/finance/comparison-statement" },
          ] },
          { label: "Department-wise Salary Details", short: "Salary by Dept", href: "/reports/finance/department-salary", ready: true, description: "Employee count per department per gross-salary band." },
          { label: "Salary JV (COPY-TABLE)", short: "Salary JV", href: "/reports/finance/salary-jv", ready: true, description: "Monthly salary journal voucher — GL code, Dr and Cr per ledger account." },
        ],
      },
    ],
  },

  {
    label: "Administration",
    key: "administration",
    icon: "admin",
    short: "Admin",
    href: "/admin",
    groups: [
      {
        label: "User & Access",
        items: [
          { label: "Users", href: "/admin/users", ready: true },
          { label: "Roles", href: "/admin/roles", ready: true },
          // Read-only role × module/page view of menus and grants.
          { label: "Role Permissions", href: "/admin/role-permissions", ready: true },
          { label: "Permissions", href: "/admin/permissions", ready: true },
          // Employee Master BRD §20: role × data scope.
          { label: "User Scopes", href: "/admin/user-scopes", ready: true },
          { label: "Page Permissions", href: "/admin/page-permissions", ready: true },
          // Every change in every module + sign-in events (2026-11-08).
          { label: "Audit Log", href: "/admin/audit-log", ready: true },
        ],
      },
      {
        label: "Company Settings",
        items: [
          { label: "Company Profile", href: "/admin/company-profile", ready: true },
          { label: "Branch Configuration", short: "Branch Config", href: "/admin/branch-configuration", ready: true },
          { label: "Salary Logic", href: "/admin/salary-logic", ready: true },
          { label: "Organization Chart", short: "Org Chart", href: "/admin/organization-chart", ready: true },
          // Document Templates moved to Masters → Communication → Document Templates (/admin/document-templates redirects there).
        ],
      },
      {
        label: "Communication",
        items: [
          { label: "Announcements & Circulars", short: "Announcements", href: "/admin/announcements", ready: true },
        ],
      },
      {
        label: "System Settings",
        items: [
          { label: "Email Configuration", short: "Email", href: "/admin/email-configuration", ready: true },
          { label: "WhatsApp Configuration", short: "WhatsApp", href: "/admin/whatsapp-configuration", ready: true },
          { label: "Utility Settings", short: "Utilities", href: "/admin/utility-settings", ready: true },
        ],
      },
    ],
  },

  // Last in the menu for every login (HR-side and ESS alike).
  {
    label: "Notifications",
    icon: "bell",
    href: "/notifications",
    groups: [
      {
        label: "Inbox",
        items: [{ label: "All Notifications", href: "/notifications", ready: true }],
      },
    ],
  },
];

/** Flat list of every leaf route, used by search and the placeholder screen. */
/**
 * A combined link (one with `tabs`) as one leaf per tab page, so search and
 * route lookups still find "PF Rates" or "Sub Departments" by name. `parent`
 * is the combined link's label. Plain leaves pass through unchanged.
 */
export function expandTabs(item: NavLeaf): (NavLeaf & { parent?: string })[] {
  if (!item.tabs?.length) return [item];
  return item.tabs.map((tab) => ({ ...item, label: tab.label, short: tab.short, href: tab.href, tabs: undefined, parent: item.label }));
}

/** Hrefs a leaf answers for: its own, plus every tab page of a combined link. */
export const leafHrefs = (item: NavLeaf): string[] => (item.tabs?.length ? item.tabs.map((t) => t.href) : [item.href]);

export const allNavLeaves: (NavLeaf & { module: string; group: string; parent?: string })[] =
  navigation.flatMap((mod) =>
    mod.groups.flatMap((group) =>
      group.items.flatMap((item) => expandTabs(item).map((leaf) => ({ ...leaf, module: mod.label, group: group.label }))),
    ),
  );

/**
 * Reports shows one sidebar link per report area (a "folder"); the reports
 * themselves are listed on the folder page (src/app/reports/<folder>/page.tsx).
 * The "Overview" group is the All Reports link, not a folder.
 */
export const REPORTS_MODULE_KEY = "reports";
export const REPORTS_OVERVIEW_GROUP = "Overview";
export const reportFolderHref = (groupLabel: string) => `/reports/${groupLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
