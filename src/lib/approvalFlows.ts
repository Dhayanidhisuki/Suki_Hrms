/**
 * Every approval flow in the app, as listed on Masters > Approval Chain
 * Configuration. `code` is the ApprovalChainConfig.module value. A flow with no
 * approvers set keeps working the way it does today — `defaults` lists those
 * built-in approvers in order (shown greyed on the page and used to pre-fill the
 * editor). `wired: true` = the flow already follows approvers set on the page.
 */

export interface ApprovalFlowDef {
  code: string;
  label: string;
  group: string;
  /** Built-in approvers in order: 'Reporting Manager', 'HR', or a role name. */
  defaults: string[];
  wired?: boolean;
  /** No built-in approvers: with none set, requests wait (`defaults` only decides who sees the page). */
  waitsUntilSet?: boolean;
}

const RM_HR = ['Reporting Manager', 'HR'];
const HR = ['HR'];

export const APPROVAL_FLOWS: ApprovalFlowDef[] = [
  // Workforce
  { code: 'LEAVE', label: 'Leave', group: 'Workforce', defaults: RM_HR, wired: true },
  { code: 'LEAVE_CONFLICT', label: 'Leave Conflict', group: 'Workforce', defaults: HR },
  { code: 'MISPUNCH', label: 'Mispunch', group: 'Workforce', defaults: RM_HR, wired: true },
  { code: 'ON_DUTY', label: 'On-Duty', group: 'Workforce', defaults: RM_HR, wired: true },
  { code: 'WFH', label: 'Work From Home', group: 'Workforce', defaults: RM_HR, wired: true },
  { code: 'PERMISSION', label: 'Permission', group: 'Workforce', defaults: RM_HR, wired: true },
  { code: 'OT', label: 'Overtime', group: 'Workforce', defaults: RM_HR, wired: true, waitsUntilSet: true },
  { code: 'OT_CONVERSION', label: 'OT ↔ Comp-Off Conversion', group: 'Workforce', defaults: HR, wired: true },
  { code: 'COMP_OFF', label: 'Comp-Off Claim', group: 'Workforce', defaults: HR, wired: true },
  { code: 'LOM', label: 'LOM (Loss of Minutes)', group: 'Workforce', defaults: HR, wired: true },
  { code: 'SHIFT_CHANGE', label: 'Shift Change', group: 'Workforce', defaults: RM_HR, wired: true },
  { code: 'BENEFIT_REQUEST', label: 'Benefit Request', group: 'Workforce', defaults: ['HR', 'Company Admin'] },
  // Employees
  { code: 'EMP_CONFIRMATION', label: 'Confirmation', group: 'Employees', defaults: RM_HR },
  { code: 'EMP_TRANSFER', label: 'Transfer', group: 'Employees', defaults: ['Reporting Manager', 'HR Admin'] },
  { code: 'EMP_PROMOTION', label: 'Promotion', group: 'Employees', defaults: ['Reporting Manager', 'HR Admin'] },
  { code: 'EMP_DESIGNATION_CHANGE', label: 'Designation Change', group: 'Employees', defaults: ['Reporting Manager', 'HR Admin'] },
  // Recruitment
  { code: 'RECRUIT_HIRING', label: 'Hiring', group: 'Recruitment', defaults: HR },
  { code: 'RECRUIT_FINAL_SELECTION', label: 'Final Selection', group: 'Recruitment', defaults: HR },
  { code: 'RECRUIT_OFFER', label: 'Offer', group: 'Recruitment', defaults: HR },
  { code: 'RECRUIT_JOINING', label: 'Employee Joining', group: 'Recruitment', defaults: HR },
  // Raising a sub-department's sanctioned headcount above its vacancy. Unlike
  // the other flows, Blocked (or no approvers) means "no approval needed — the
  // change applies at once", and Connected needs at least one approver.
  { code: 'RECRUIT_HEADCOUNT', label: 'Headcount Extension', group: 'Recruitment', defaults: [], wired: true },
  // Payroll
  { code: 'PAYROLL_RUN', label: 'Salary Processing', group: 'Payroll', defaults: HR },
  { code: 'SALARY_REVISION', label: 'Salary Revision / Increment', group: 'Payroll', defaults: RM_HR, wired: true },
  { code: 'LOAN', label: 'Loan', group: 'Payroll', defaults: HR, wired: true },
  { code: 'OTHER_INCENTIVE', label: 'Double Machine & Other Incentives', group: 'Payroll', defaults: ['HR', 'Company Admin'] },
  { code: 'PERFORMANCE_INCENTIVE', label: 'Performance Incentive', group: 'Payroll', defaults: ['HR', 'Company Admin'] },
  { code: 'FULL_AND_FINAL', label: 'Full & Final Settlement', group: 'Payroll', defaults: HR },
  { code: 'LEAVE_ENCASHMENT', label: 'Leave Encashment', group: 'Payroll', defaults: HR },
  { code: 'TDS_DECLARATION', label: 'TDS Declaration', group: 'Payroll', defaults: HR },
  { code: 'ARREARS', label: 'Manual Arrears', group: 'Payroll', defaults: HR, wired: true },
  { code: 'BONUS', label: 'Bonus', group: 'Payroll', defaults: HR },
  { code: 'GRATUITY', label: 'Gratuity', group: 'Payroll', defaults: HR },
  { code: 'PETROL_ALLOWANCE', label: 'Petrol Allowance', group: 'Payroll', defaults: HR },
  // Visitor
  { code: 'VISITOR_PASS', label: 'Visitor Pass', group: 'Visitor', defaults: HR },
  { code: 'GNR', label: 'Goods In / Out (GNR)', group: 'Visitor', defaults: HR },
  // Learning
  { code: 'TRAINING_NOMINATION', label: 'Training Nomination', group: 'Learning', defaults: HR, wired: true },
  { code: 'TRAINING', label: 'Training Need', group: 'Learning', defaults: HR, wired: true },
  { code: 'TRAINING_PLAN', label: 'Training Plan', group: 'Learning', defaults: HR, wired: true },
  { code: 'TRAINING_EXTERNAL', label: 'External Training', group: 'Learning', defaults: HR, wired: true },
  // Other
  { code: 'DOCUMENT_VERIFICATION', label: 'Document Verification', group: 'Other', defaults: HR },
  { code: 'KPI_REVISION', label: 'KPI Revision', group: 'Other', defaults: HR },
];

export const APPROVAL_FLOW_CODES = new Set(APPROVAL_FLOWS.map((f) => f.code));

/** The page where each flow's approvers act — opened from the flow name / Live badge on the master. */
const APPROVAL_PAGES: Record<string, string> = {
  LEAVE: '/approvals/workforce/leave',
  LEAVE_CONFLICT: '/approvals/workforce/leave-conflicts',
  MISPUNCH: '/approvals/workforce/mispunch',
  ON_DUTY: '/approvals/workforce/on-duty',
  WFH: '/approvals/workforce/wfh',
  PERMISSION: '/approvals/workforce/permission',
  OT: '/approvals/workforce/overtime',
  OT_CONVERSION: '/approvals/workforce/overtime',
  COMP_OFF: '/workforce/comp-off-request',
  LOM: '/approvals/workforce/lom',
  SHIFT_CHANGE: '/workforce/shift-change-request',
  BENEFIT_REQUEST: '/approvals/workforce/benefit-requests',
  EMP_CONFIRMATION: '/approvals/employees/confirmation',
  EMP_TRANSFER: '/approvals/employees/transfer',
  EMP_PROMOTION: '/approvals/employees/promotion',
  EMP_DESIGNATION_CHANGE: '/approvals/employees/designation-change',
  RECRUIT_HIRING: '/approvals/recruitment/hiring',
  RECRUIT_FINAL_SELECTION: '/approvals/recruitment/final-selection',
  RECRUIT_OFFER: '/approvals/recruitment/offer',
  RECRUIT_JOINING: '/approvals/recruitment/joining',
  RECRUIT_HEADCOUNT: '/approvals/recruitment/headcount',
  PAYROLL_RUN: '/approvals/payroll/salary-processing',
  SALARY_REVISION: '/approvals/payroll/salary-revision',
  LOAN: '/approvals/payroll/loans',
  PETROL_ALLOWANCE: '/approvals/payroll/petrol-claims',
  OTHER_INCENTIVE: '/approvals/payroll/other-incentives',
  PERFORMANCE_INCENTIVE: '/approvals/payroll/performance-incentive',
  FULL_AND_FINAL: '/approvals/payroll/full-and-final',
  VISITOR_PASS: '/approvals/visitor/pass',
  GNR: '/visitor/gnr',
  TRAINING_NOMINATION: '/approvals/learning/nominations',
  TRAINING_EXTERNAL: '/approvals/learning/external-training',
  DOCUMENT_VERIFICATION: '/documents',
};

export const approvalPageFor = (code: string): string | undefined => APPROVAL_PAGES[code];

/**
 * The permission that makes someone "HR" for a flow (an approver when a stage
 * is HR, including the built-in ones). Flows not listed fall back to "holds any
 * HR permission".
 */
const HR_PERMISSIONS: Record<string, string> = {
  LEAVE: 'workforce.leave.approve',
  LEAVE_CONFLICT: 'workforce.leave.approve',
  MISPUNCH: 'workforce.mispunch.approve',
  ON_DUTY: 'workforce.on-duty.approve',
  WFH: 'workforce.wfh.approve',
  PERMISSION: 'workforce.permission.approve',
  OT: 'workforce.ot.approve',
  OT_CONVERSION: 'workforce.ot.approve',
  COMP_OFF: 'workforce.leave.approve',
  LOM: 'workforce.ot.approve',
  SHIFT_CHANGE: 'workforce.attendance.edit',
  // No benefits-specific permission exists yet; HR for this flow is whoever
  // approves leave, same as Comp-Off and Leave Conflicts.
  BENEFIT_REQUEST: 'workforce.leave.approve',
  EMP_CONFIRMATION: 'employee.edit',
  EMP_TRANSFER: 'platform.workflow.act',
  RECRUIT_HEADCOUNT: 'platform.workflow.act',
  EMP_PROMOTION: 'platform.workflow.act',
  EMP_DESIGNATION_CHANGE: 'platform.workflow.act',
  PAYROLL_RUN: 'payroll.processing.approve',
  SALARY_REVISION: 'payroll.revision.approve',
  LOAN: 'payroll.processing.manage',
  OTHER_INCENTIVE: 'payroll.dm.approve',
  PERFORMANCE_INCENTIVE: 'payroll.pms.approve',
  FULL_AND_FINAL: 'payroll.processing.manage',
  LEAVE_ENCASHMENT: 'payroll.processing.manage',
  TDS_DECLARATION: 'payroll.processing.manage',
  ARREARS: 'payroll.processing.manage',
  BONUS: 'payroll.bonus.approve',
  GRATUITY: 'payroll.gratuity.approve',
  PETROL_ALLOWANCE: 'payroll.processing.manage',
  VISITOR_PASS: 'visitor.gate.approve',
  GNR: 'gnr.authorize',
  DOCUMENT_VERIFICATION: 'platform.document.verify',
};
export const hrPermissionFor = (code: string): string | undefined => HR_PERMISSIONS[code];

/** Employee self-service pages where a flow's requests are raised — hidden while the flow is on Hold. */
const ESS_PAGES: Record<string, string[]> = {
  LEAVE: ['/ess/leave'],
  MISPUNCH: ['/ess/mis-punch'],
  ON_DUTY: ['/ess/on-duty'],
  WFH: ['/ess/wfh'],
  PERMISSION: ['/ess/permission'],
  OT: ['/ess/ot-request'],
  COMP_OFF: ['/ess/comp-off'],
  SHIFT_CHANGE: ['/ess/shift-change'],
  LEAVE_ENCASHMENT: ['/ess/leave-encashment'],
  LOAN: ['/ess/loans'],
  VISITOR_PASS: ['/ess/visitor-request'],
};
export const essPagesFor = (code: string): string[] => ESS_PAGES[code] ?? [];
