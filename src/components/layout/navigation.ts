import type { IconName } from "./NavIcons";

/**
 * KUN / Suki HRMS navigation tree.
 *
 * Structure mirrors the BRD sidebar exactly: Module > Group > Item.
 * `ready: true` marks routes that already have a real page; everything else
 * resolves to the placeholder screen until its module is built.
 */

export type NavLeaf = {
  /** Full BRD name. Used for page titles, breadcrumbs and search results. */
  label: string;
  /** Compact name shown in the sidebar rail. Falls back to `label`. */
  short?: string;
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
};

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
          { label: "Announcements", href: "/ess/announcements", ready: true },
          { label: "Chat", href: "/ess/chat", ready: true },
        ],
      },
    ],
  },

  {
    label: "Masters",
    key: "masters",
    icon: "masters",
    href: "/masters",
    groups: [
      {
        label: "Organization",
        items: [
          { label: "Departments", href: "/masters/departments", ready: true },
          { label: "Sub Departments", href: "/masters/sub-departments", ready: true },
          { label: "Branch / Unit", href: "/masters/units", ready: true },
          { label: "Site Master", href: "/masters/sites", ready: true },
          // Gate Locations removed from Masters nav 2026-10-07 (unused empty
          // master per admin) — the API route and page still exist because
          // the Visitor module's gate-scan dropdown
          // (src/components/visitor/GateScanBox.tsx) still reads from it.
          // Employee Master BRD §5 also defines Business Unit and Location,
          // but Unit already serves that role in this app — kept out of the
          // menu to avoid two masters for the same concept (2026-09-15).
          { label: "Cost Centres", href: "/masters/cost-centres", ready: true },
          { label: "Projects", href: "/masters/projects", ready: true },
          // Reporting Structure is now a real module (org chart, manager
          // approval stages, bulk reassign) — see /masters/reporting-structure.
          { label: "Reporting Structure", short: "Reporting", href: "/masters/reporting-structure", ready: true },
        ],
      },
      {
        label: "Employee",
        items: [
          { label: "Employee Types", href: "/masters/employee-types", ready: true },
          { label: "Employee Categories", href: "/masters/categories", ready: true },
        ],
      },
      {
        // Designation -> Grade -> Level is a real dependency chain (a Grade
        // sits under a Designation, migration 000022) — its own group so it
        // reads top-to-bottom instead of sitting flat among unrelated
        // Employee items. Split back into separate sidebar entries
        // (2026-09-21) — each goes straight to its own page instead of a
        // shared tab strip.
        label: "Designation",
        items: [
          { label: "Designations", href: "/masters/designations", ready: true },
          { label: "Grades", href: "/masters/grades", ready: true },
          { label: "Levels", href: "/masters/levels", ready: true },
        ],
      },
      {
        label: "Workforce",
        items: [
          { label: "Shift Master", href: "/masters/shift-masters", ready: true },
          { label: "Shift Rotation Plans", href: "/masters/shift-rotation-plans", ready: true },
          { label: "OT Plans", href: "/masters/ot-plans", ready: true },
          { label: "OT Incentive Slabs", href: "/masters/ot-incentive-slabs", ready: true },
          { label: "Leave Master", href: "/masters/leave-masters", ready: true },
          { label: "Holiday Master", href: "/masters/holidays", ready: true },
          { label: "Attendance Policy", href: "/masters/attendance-policy", ready: true },
          { label: "Comp-Off Policy", href: "/masters/comp-off-policy", ready: true },
          { label: "Mis-Punch Policy", href: "/masters/mispunch-policy", ready: true },
        ],
      },
      {
        label: "Payroll & Statutory",
        items: [
          { label: "Loan Types", href: "/masters/loan-types", ready: true },
          { label: "Deduction Rates", href: "/masters/deduction-rates", ready: true },
          { label: "TDS Slabs", href: "/masters/tds-slabs", ready: true },
          { label: "TDS Regime Config", href: "/masters/tds-regime-config", ready: true },
          { label: "Professional Tax Slabs", short: "PT Slabs", href: "/masters/professional-tax-slabs", ready: true },
          { label: "State PT Configs", href: "/masters/state-pt-configs", ready: true },
          { label: "Income Tax Slabs", href: "/masters/income-tax-slabs", ready: true },
          { label: "Salary Components", href: "/masters/salary-components", ready: true },
          { label: "Benefit Components", href: "/masters/benefit-rates", ready: true },
          { label: "Bonus Rates", href: "/masters/bonus-rates", ready: true },
          { label: "Attendance Bonus Config", short: "Att Bonus", href: "/masters/attendance-bonus-config", ready: true },
          { label: "Gratuity Policies", href: "/masters/gratuity-policies", ready: true },
          { label: "Leave Encashment Config", href: "/masters/leave-encashment-config", ready: true },
          { label: "Full & Final Config", href: "/masters/full-and-final-config", ready: true },
          { label: "LWF Rates", href: "/masters/lwf-rates", ready: true },
          { label: "LOM Config", href: "/masters/lom-config", ready: true },
          { label: "Approval Chain Configuration", short: "Approval Chain", href: "/masters/approval-chain", ready: true },
          { label: "Rounding Config", href: "/masters/rounding-config", ready: true },
          { label: "Payroll Validation Config", short: "Validation", href: "/masters/payroll-validation-config", ready: true },
          { label: "Payroll Workflow Config", short: "Workflow", href: "/masters/payroll-workflow-config", ready: true },
          { label: "Payroll Display Config", short: "Display", href: "/masters/payroll-display-config", ready: true },
          { label: "Bank File Templates", href: "/masters/bank-file-templates", ready: true },
          { label: "Common Logic", href: "/masters/common-logic", ready: true },
        ],
      },
      // Recruitment masters — BRD v6.4 §11/§12/§13. The nav model supports
      // only Group > Item, so the approved "HR Masters sub-groups" render as
      // these four sibling groups, followed by the existing HR Masters group.
      {
        label: "Interview Config",
        items: [
          { label: "Interview Process", short: "Process", href: "/masters/interview-process", ready: true },
          { label: "Interview Types", short: "Types", href: "/masters/interview-types", ready: true },
          { label: "Interview Criteria", short: "Criteria", href: "/masters/interview-criteria", ready: true },
          { label: "Score & Weightage", short: "Scoring", href: "/masters/interview-scores", ready: true },
          { label: "Interview Panel", short: "Panel", href: "/masters/interview-panel", ready: true },
        ],
      },
      {
        label: "Recruitment Setup",
        items: [
          { label: "Recruitment Status", short: "Status", href: "/masters/recruitment-status", ready: true },
          { label: "Document Types", short: "Doc Types", href: "/masters/document-types", ready: true },
          { label: "BGV Steps", short: "BGV", href: "/masters/bgv-steps", ready: true },
          { label: "SLA Config", short: "SLA", href: "/masters/sla-config", ready: true },
          { label: "Checklist Master", short: "Checklist", href: "/masters/checklist-master", ready: true },
          { label: "Other Joining Doc Types", short: "Other Docs", href: "/masters/other-joining-doc-types", ready: true },
          { label: "Designation Levels", short: "Desig. Levels", href: "/masters/designation-levels", ready: true },
          { label: "Employee ID Config", short: "Emp ID", href: "/masters/employee-id-config", ready: true },
        ],
      },
      {
        label: "Templates",
        items: [
          { label: "Email Templates", short: "Email", href: "/masters/email-templates", ready: true },
          { label: "Offer Letter Templates", short: "Offer Letter", href: "/masters/offer-templates", ready: true },
          { label: "Appointment Templates", short: "Appointment", href: "/masters/appointment-templates", ready: true },
          { label: "Internship Policy", short: "Internship", href: "/masters/internship-policies", ready: true },
        ],
      },
      {
        label: "Approval Config",
        items: [
          { label: "Recruitment Approval Matrix", short: "Recruit. Matrix", href: "/masters/recruitment-approval", ready: true },
          { label: "Joining Approval Matrix", short: "Joining Matrix", href: "/masters/joining-approval", ready: true },
        ],
      },
      {
        label: "HR Masters",
        items: [
          { label: "JD Master", href: "/masters/jd-master", ready: true },
          { label: "Performance Cycles", href: "/masters/performance-cycles", ready: true },
          { label: "KRA Master", href: "/masters/kra", ready: true },
          { label: "KPI Master", href: "/masters/kpi", ready: true },
        ],
      },
      {
        // Not in the BRD sidebar list, but these pages already exist and work.
        label: "System",
        items: [
          { label: "ESI Rates", href: "/masters/esi-rates", ready: true },
          { label: "PF Rates", href: "/masters/pf-rates", ready: true },
          { label: "Asset Masters", href: "/masters/asset-masters", ready: true },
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
        // redirect to the matching tab inside Offer & Joining.
        label: "Pipeline",
        items: [
          { label: "Applicants", href: "/recruitment/applicants", ready: true },
          { label: "Interviews", href: "/recruitment/interviews", ready: true },
          { label: "Offer & Joining", short: "Offer/Joining", href: "/recruitment/offer-joining", ready: true },
          { label: "Reports", href: "/recruitment/reports", ready: true },
        ],
      },
      {
        label: "Hiring",
        items: [
          { label: "Manpower Requisition", short: "Requisition", href: "/recruitment/requisitions", ready: true },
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
    groups: [
      {
        label: "Profile",
        items: [
          { label: "Employee Master", href: "/employees", ready: true },
          { label: "Employee Activity", href: "/employees/activity", ready: true },
        ],
      },
      {
        label: "Lifecycle",
        items: [
          { label: "Confirmation", href: "/employees/lifecycle/confirmation", ready: true },
          { label: "Transfer", href: "/employees/lifecycle/transfer", ready: true },
          { label: "Promotion", href: "/employees/lifecycle/promotion", ready: true },
          { label: "Designation Change", href: "/employees/lifecycle/designation-change", ready: true },
          { label: "Increment", href: "/employees/lifecycle/increment", ready: true },
        ],
      },
      {
        label: "Letters & Certificates",
        items: [
          { label: "Service Letter", href: "/employees/letters/service-letter", ready: true },
          { label: "Bonafide Certificate", href: "/employees/letters/bonafide-certificate", ready: true },
          { label: "Warning Letter", href: "/employees/letters/warning-letter", ready: true },
          { label: "Show Cause Notice", href: "/employees/letters/show-cause-notice", ready: true },
          { label: "Confirmation Letter", href: "/employees/letters/confirmation-letter", ready: true },
          { label: "Promotion Letter", href: "/employees/letters/promotion-letter", ready: true },
          { label: "Designation Change Letter", href: "/employees/letters/designation-change-letter", ready: true },
          { label: "Internal Transfer Letter", href: "/employees/letters/internal-transfer-letter", ready: true },
          { label: "Internship Acceptance", href: "/employees/letters/internship-acceptance", ready: true },
          { label: "Internship Completion", href: "/employees/letters/internship-completion", ready: true },
          { label: "Increment Letter", href: "/employees/letters/increment-letter", ready: true },
        ],
      },
      {
        label: "Separation",
        items: [
          { label: "Exit Form", href: "/employees/separation/exit-form", ready: true },
          { label: "Exit Interview Details", short: "Exit Interview", href: "/employees/separation/exit-interview", ready: true },
          { label: "No Due Form", href: "/employees/separation/no-due-form", ready: true },
          { label: "Relieving Letter", href: "/employees/separation/relieving-letter", ready: true },
        ],
      },
    ],
  },

  {
    label: "Workforce",
    key: "workforce",
    icon: "workforce",
    href: "/workforce",
    groups: [
      {
        label: "Overview",
        items: [
          { label: "Attendance Overview", href: "/workforce/attendance/overview", ready: true },
          { label: "Benefits Overview", href: "/workforce/benefits", ready: true },
        ],
      },
      {
        label: "Attendance",
        items: [
          { label: "Daily Attendance", href: "/workforce/attendance/daily", ready: true },
          { label: "Monthly Attendance", href: "/workforce/attendance/monthly", ready: true },
          { label: "Biometric Integration", short: "Biometric", href: "/workforce/attendance/biometric", ready: true },
          { label: "Time Office Final", href: "/workforce/attendance/time-office-final", ready: true },
          { label: "Shift Plan", href: "/workforce/shift-plan", ready: true },
          { label: "Shift Change Request", short: "Shift Change", href: "/workforce/shift-change-request", ready: true },
          { label: "Shift Notifications", short: "Notifications", href: "/workforce/shift-notifications", ready: true },
          { label: "Bulk Shift Upload", short: "Bulk Upload", href: "/workforce/bulk-shift-upload", ready: true },
          { label: "Comp-off Request", short: "Comp-off", href: "/workforce/comp-off-request", ready: true },
        ],
      },
      {
        label: "Leave",
        items: [
          { label: "Leave Entry", href: "/workforce/leave/entry", ready: true },
          { label: "Leave Approval", href: "/workforce/leave/approval", ready: true },
          { label: "Leave History", href: "/workforce/leave/history", ready: true },
        ],
      },
      {
        label: "Overtime",
        items: [
          { label: "OT Approval", href: "/approvals/workforce/overtime", ready: true },
        ],
      },
      {
        label: "Requests",
        items: [
          { label: "Comp-Off Approval", href: "/workforce/comp-off-approval", ready: true },
          { label: "Permission Policy & Usage", short: "Permission", href: "/workforce/permission", ready: true },
        ],
      },
      {
        label: "Benefits",
        items: [
          // Benefit components themselves are configured in Masters → Benefit
          // Components; the KPI card view lives under Overview above.
          { label: "Performance Incentive", href: "/workforce/benefits/performance-incentive", hiddenForRole: "company-admin", ready: true },
          // HR enters here; the Company Admin approves from Approvals → Payroll, so it is hidden from that role.
          { label: "Double Machine & Other Incentives", short: "Other Incentives", href: "/workforce/benefits/other-incentives", hiddenForRole: "company-admin", ready: true },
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
          { label: "Salary Processing", href: "/payroll/processing/salary", ready: true },
          { label: "Project Allocations", short: "Project Alloc", href: "/payroll/project-allocations", ready: true },
          { label: "Additions & Deductions", href: "/payroll/processing/additions-deductions", ready: true },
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
          { label: "Salary Reconciliation", short: "Reconciliation", href: "/payroll/outputs/reconciliation", ready: true },
        ],
      },
    ],
  },

  {
    // KPI/KRA Performance Management — BRD §17 goal setting plus §18-§27
    // assessment (docs/PERFORMANCE_ASSESSMENT_SCOPE_2026-09-22.md). Masters
    // live under Masters > HR Masters.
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
        ],
      },
      {
        label: "Assessment",
        items: [
          { label: "My Assessment", href: "/performance/my-assessment", ready: true, selfService: true },
          { label: "My Performance", href: "/performance/my-performance", ready: true, selfService: true },
          { label: "Team Assessment", short: "Team", href: "/performance/team-assessment", ready: true, managerQueue: true, managerOnly: true },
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
      {
        label: "Overview",
        items: [{ label: "Training Dashboard", short: "Dashboard", href: "/learning/dashboard", ready: true }],
      },
      {
        label: "Competency",
        items: [
          { label: "Competency Management", short: "Competency", href: "/learning/competency", ready: true },
          { label: "Skill Matrix", href: "/learning/skill-matrix", ready: true },
          { label: "Skill Levels", href: "/learning/skill-levels", ready: true },
        ],
      },
      {
        label: "Training",
        items: [
          { label: "Yearly Training Plan", short: "Training Plan", href: "/learning/training-plan", ready: true },
          { label: "Monthly Training Plan", short: "Monthly Plan", href: "/learning/monthly-plan", ready: true },
          { label: "Training Calendar", href: "/learning/training-calendar", ready: true },
          { label: "Operations", short: "Operations", href: "/learning/operations", ready: true },
          { label: "Masters", short: "Masters", href: "/learning/masters", ready: true },
          { label: "Audit Trail", short: "Audit", href: "/learning/audit", ready: true },
          { label: "Training Reports", short: "Reports", href: "/learning/reports", ready: true },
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
        label: "Recruitment",
        items: [
          { label: "Hiring Approval", short: "Hiring", href: "/approvals/recruitment/hiring", ready: true },
          { label: "Interview Override Approval", short: "Override", href: "/approvals/recruitment/interview-override", ready: true },
          { label: "Final Selection Approval", short: "Selection", href: "/approvals/recruitment/final-selection", ready: true },
          { label: "Offer Approval", short: "Offer", href: "/approvals/recruitment/offer", ready: true },
          { label: "Employee Joining Approval", short: "Employee Joining", href: "/approvals/recruitment/joining", ready: true },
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
        items: [{ label: "Nomination Approval", short: "Nominations", href: "/approvals/learning/nominations", ready: true }],
      },
    ],
  },

  {
    label: "Services",
    icon: "services",
    href: "/ess/services",
    groups: [
      {
        label: "Request & Approval",
        items: [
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
          { label: "My Trainings", href: "/ess/my-trainings", ready: true },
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
    groups: [
      {
        label: "Employee",
        items: [
          { label: "Employee Summary", short: "Summary", href: "/reports/employee/summary", ready: true },
          { label: "KYC Report", short: "KYC", href: "/reports/employee/kyc", ready: true },
          { label: "Birthday List", short: "Birthdays", href: "/reports/employee/birthday", ready: true },
          { label: "Headcount", href: "/reports/headcount", ready: true },
        ],
      },
      {
        label: "Attendance",
        items: [
          { label: "Attendance Summary", short: "Summary", href: "/reports/attendance-summary", ready: true },
          { label: "Attendance Statement", short: "Statement", href: "/reports/attendance/statement", ready: true },
          { label: "Leave Report", short: "Leave", href: "/reports/attendance/leave-summary", ready: true },
          { label: "OT Report", short: "Overtime", href: "/reports/attendance/overtime", ready: true },
          { label: "Comp-Off Report", short: "Comp-Off", href: "/reports/attendance/comp-off", ready: true },
        ],
      },
      {
        label: "Payroll",
        items: [
          { label: "Payroll Summary", short: "Summary", href: "/reports/payroll-summary", ready: true },
          { label: "Exception Report", short: "Exceptions", href: "/reports/exceptions", ready: true },
          { label: "Salary Statement", href: "/reports/payroll/salary-statement", ready: true },
          { label: "Bank Statement", href: "/reports/payroll/bank-letters", ready: true },
          { label: "Payslip Report", short: "Payslip", href: "/reports/payroll/payslip", ready: true },
          { label: "OT Justification Comparison", short: "OT Justification", href: "/reports/attendance/ot-justification", ready: true },
          { label: "Salary Reconciliation", short: "Reconciliation", href: "/reports/payroll/reconciliation", ready: true },
          { label: "OT Comparison Report", short: "OT Comparison", href: "/reports/payroll/ot-comparison", ready: true },
          { label: "Performance Incentive Report", short: "Performance Incentive", href: "/reports/payroll/performance-incentive", ready: true },
          { label: "OT & Other Incentive Register", short: "OT & Other Incentive", href: "/reports/payroll/ot-other-incentive", ready: true },
          { label: "F&F Settlement Register", short: "F&F Register", href: "/reports/payroll/full-and-final", ready: true },
          { label: "Arrear Report", short: "Arrears", href: "/reports/payroll/arrears", ready: true },
          { label: "PT Slab Report", short: "PT Slabs", href: "/reports/payroll/pt-slab", ready: true },
          { label: "Salary Revision Report", short: "Salary Revision", href: "/reports/payroll/salary-revision", ready: true },
        ],
      },
      {
        label: "Performance",
        items: [
          { label: "Goal Assignment Coverage", short: "Goal Coverage", href: "/reports/performance/goal-coverage", ready: true },
        ],
      },
      {
        label: "Statutory",
        items: [
          { label: "PF Report", short: "PF", href: "/reports/statutory/pf", ready: true },
          { label: "ESI Report", short: "ESI", href: "/reports/statutory/esi", ready: true },
          { label: "Professional Tax Report", short: "Professional Tax", href: "/reports/statutory/professional-tax", ready: true },
          { label: "Labour Welfare Fund Report", short: "LWF", href: "/reports/statutory/lwf", ready: true },
          { label: "ESI Return Report", short: "ESI Return", href: "/reports/statutory/esi-return", ready: true },
        ],
      },
      {
        label: "Visitor",
        items: [
          { label: "Visitor Register", short: "Visitor Register", href: "/reports/visitor/visitor-register", ready: true },
          { label: "Current Inside", short: "Current Inside", href: "/reports/visitor/current-inside", ready: true },
          { label: "GNR Register", short: "GNR Register", href: "/reports/visitor/gnr-register", ready: true },
          { label: "Gate Audit Trail", short: "Gate Audit", href: "/reports/visitor/gate-audit", ready: true },
        ],
      },
      {
        label: "Business",
        items: [
          { label: "Attrition Report", short: "Attrition", href: "/reports/business/attrition", ready: true },
          { label: "Increment Report", short: "Increment", href: "/reports/business/increment", ready: true },
          { label: "Budget Report", short: "Budget", href: "/reports/business/budget", ready: true },
          { label: "Bonus Report", short: "Bonus", href: "/reports/business/bonus", ready: true },
        ],
      },
      {
        label: "Finance",
        items: [
          { label: "Salary to Bank Report", short: "Salary to Bank", href: "/reports/finance/salary-to-bank", ready: true },
          { label: "Project Cost", href: "/reports/finance/project-cost", ready: true },
          { label: "Quarterly TDS Report", short: "Quarterly TDS", href: "/reports/finance/quarterly-tds", ready: true },
          { label: "Headcount", href: "/reports/finance/headcount", ready: true },
          { label: "ATM List", href: "/reports/finance/atm-list", ready: true },
          { label: "Overall HRMS Budget Comparison", short: "Budget Comparison", href: "/reports/finance/budget-comparison", ready: true },
          { label: "Unpaid Salary & OT List", short: "Unpaid Salary & OT", href: "/reports/finance/unpaid-salary-ot", ready: true },
          { label: "ESI & PF Comparison (FY)", short: "ESI & PF (FY)", href: "/reports/finance/esi-pf-comparison", ready: true },
          { label: "Comparison Statement", short: "Comparison", href: "/reports/finance/comparison-statement", ready: true },
          { label: "TDS 24Q Statement", short: "TDS 24Q", href: "/reports/finance/tds-24q", ready: true },
          { label: "Department-wise Salary Details", short: "Salary by Dept", href: "/reports/finance/department-salary", ready: true },
          { label: "Salary Comparison", href: "/reports/finance/salary-comparison", ready: true },
          { label: "Salary JV (COPY-TABLE)", short: "Salary JV", href: "/reports/finance/salary-jv", ready: true },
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
          { label: "Permissions", href: "/admin/permissions", ready: true },
          // Employee Master BRD §20: role × data scope.
          { label: "User Scopes", href: "/admin/user-scopes", ready: true },
          { label: "Page Permissions", href: "/admin/page-permissions", ready: true },
        ],
      },
      {
        label: "Company Settings",
        items: [
          { label: "Company Profile", href: "/admin/company-profile", ready: true },
          { label: "Branch Configuration", short: "Branch Config", href: "/admin/branch-configuration", ready: true },
          { label: "Salary Logic", href: "/admin/salary-logic", ready: true },
          { label: "Organization Chart", short: "Org Chart", href: "/admin/organization-chart", ready: true },
          { label: "Document Templates", short: "Templates", href: "/admin/document-templates", ready: true },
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
export const allNavLeaves: (NavLeaf & { module: string; group: string })[] =
  navigation.flatMap((mod) =>
    mod.groups.flatMap((group) =>
      group.items.map((item) => ({ ...item, module: mod.label, group: group.label })),
    ),
  );
