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
  { code: 'OT', label: 'Overtime', group: 'Workforce', defaults: RM_HR, wired: true },
  { code: 'OT_CONVERSION', label: 'OT ↔ Comp-Off Conversion', group: 'Workforce', defaults: HR },
  { code: 'COMP_OFF', label: 'Comp-Off Claim', group: 'Workforce', defaults: HR },
  { code: 'LOM', label: 'LOM (Loss of Minutes)', group: 'Workforce', defaults: HR },
  { code: 'SHIFT_CHANGE', label: 'Shift Change', group: 'Workforce', defaults: RM_HR, wired: true },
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
  // Payroll
  { code: 'PAYROLL_RUN', label: 'Salary Processing', group: 'Payroll', defaults: HR },
  { code: 'SALARY_REVISION', label: 'Salary Revision / Increment', group: 'Payroll', defaults: RM_HR },
  { code: 'LOAN', label: 'Loan', group: 'Payroll', defaults: HR },
  { code: 'OTHER_INCENTIVE', label: 'Double Machine & Other Incentives', group: 'Payroll', defaults: ['HR', 'Company Admin'] },
  { code: 'PERFORMANCE_INCENTIVE', label: 'Performance Incentive', group: 'Payroll', defaults: ['HR', 'Company Admin'] },
  { code: 'FULL_AND_FINAL', label: 'Full & Final Settlement', group: 'Payroll', defaults: HR },
  { code: 'LEAVE_ENCASHMENT', label: 'Leave Encashment', group: 'Payroll', defaults: HR },
  { code: 'TDS_DECLARATION', label: 'TDS Declaration', group: 'Payroll', defaults: HR },
  { code: 'ARREARS', label: 'Arrears', group: 'Payroll', defaults: HR },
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
  EMP_CONFIRMATION: '/approvals/employees/confirmation',
  EMP_TRANSFER: '/approvals/employees/transfer',
  EMP_PROMOTION: '/approvals/employees/promotion',
  EMP_DESIGNATION_CHANGE: '/approvals/employees/designation-change',
  RECRUIT_HIRING: '/approvals/recruitment/hiring',
  RECRUIT_FINAL_SELECTION: '/approvals/recruitment/final-selection',
  RECRUIT_OFFER: '/approvals/recruitment/offer',
  RECRUIT_JOINING: '/approvals/recruitment/joining',
  PAYROLL_RUN: '/approvals/payroll/salary-processing',
  SALARY_REVISION: '/approvals/payroll/salary-revision',
  LOAN: '/approvals/payroll/loans',
  OTHER_INCENTIVE: '/approvals/payroll/other-incentives',
  PERFORMANCE_INCENTIVE: '/approvals/payroll/performance-incentive',
  FULL_AND_FINAL: '/approvals/payroll/full-and-final',
  TDS_DECLARATION: '/payroll/tds',
  VISITOR_PASS: '/approvals/visitor/pass',
  GNR: '/visitor/gnr',
  TRAINING_NOMINATION: '/approvals/learning/nominations',
  TRAINING_EXTERNAL: '/learning/external',
  DOCUMENT_VERIFICATION: '/documents',
};

export const approvalPageFor = (code: string): string | undefined => APPROVAL_PAGES[code];
