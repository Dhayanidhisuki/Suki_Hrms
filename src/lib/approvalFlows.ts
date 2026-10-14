/**
 * Every approval flow in the app, as listed on Masters > Approval Chain
 * Configuration. `code` is the ApprovalChainConfig.module value. A flow with no
 * approvers set keeps working the way it does today (`current`); approvers set
 * in the master are what the flow will follow once it is wired to read them
 * (`wired: true` = already reads the master today).
 */

export interface ApprovalFlowDef {
  code: string;
  label: string;
  group: string;
  /** How the flow decides approvers today, when nothing is set in the master. */
  current: string;
  wired?: boolean;
}

export const APPROVAL_FLOWS: ApprovalFlowDef[] = [
  // Workforce
  { code: 'LEAVE', label: 'Leave', group: 'Workforce', current: 'Reporting Manager → HR', wired: true },
  { code: 'LEAVE_CONFLICT', label: 'Leave Conflict', group: 'Workforce', current: 'HR' },
  { code: 'MISPUNCH', label: 'Mispunch', group: 'Workforce', current: 'Reporting Manager → HR' },
  { code: 'ON_DUTY', label: 'On-Duty', group: 'Workforce', current: 'Reporting Manager → HR' },
  { code: 'WFH', label: 'Work From Home', group: 'Workforce', current: 'Reporting Manager → HR' },
  { code: 'PERMISSION', label: 'Permission', group: 'Workforce', current: 'Reporting Manager → HR' },
  { code: 'OT', label: 'Overtime', group: 'Workforce', current: 'Reporting Manager → HR', wired: true },
  { code: 'OT_CONVERSION', label: 'OT ↔ Comp-Off Conversion', group: 'Workforce', current: 'HR' },
  { code: 'COMP_OFF', label: 'Comp-Off Claim', group: 'Workforce', current: 'HR' },
  { code: 'LOM', label: 'LOM (Loss of Minutes)', group: 'Workforce', current: 'HR' },
  { code: 'SHIFT_CHANGE', label: 'Shift Change', group: 'Workforce', current: 'Reporting Manager or HR', wired: true },
  // Employees
  { code: 'EMP_CONFIRMATION', label: 'Confirmation', group: 'Employees', current: 'Reporting Manager → HR' },
  { code: 'EMP_TRANSFER', label: 'Transfer', group: 'Employees', current: 'Reporting Manager → HR Admin' },
  { code: 'EMP_PROMOTION', label: 'Promotion', group: 'Employees', current: 'Reporting Manager → HR Admin' },
  { code: 'EMP_DESIGNATION_CHANGE', label: 'Designation Change', group: 'Employees', current: 'Reporting Manager → HR Admin' },
  // Recruitment
  { code: 'RECRUIT_HIRING', label: 'Hiring', group: 'Recruitment', current: 'HR' },
  { code: 'RECRUIT_FINAL_SELECTION', label: 'Final Selection', group: 'Recruitment', current: 'HR' },
  { code: 'RECRUIT_OFFER', label: 'Offer', group: 'Recruitment', current: 'HR' },
  { code: 'RECRUIT_JOINING', label: 'Employee Joining', group: 'Recruitment', current: 'HR' },
  // Payroll
  { code: 'PAYROLL_RUN', label: 'Salary Processing', group: 'Payroll', current: 'Payroll approver (HR)' },
  { code: 'SALARY_REVISION', label: 'Salary Revision / Increment', group: 'Payroll', current: 'Reporting Manager → HR' },
  { code: 'LOAN', label: 'Loan', group: 'Payroll', current: 'HR' },
  { code: 'OTHER_INCENTIVE', label: 'Double Machine & Other Incentives', group: 'Payroll', current: 'HR submits → Company Admin' },
  { code: 'PERFORMANCE_INCENTIVE', label: 'Performance Incentive', group: 'Payroll', current: 'Manager + HR → Company Admin' },
  { code: 'FULL_AND_FINAL', label: 'Full & Final Settlement', group: 'Payroll', current: 'HR (or Manager → HR → Finance)' },
  { code: 'LEAVE_ENCASHMENT', label: 'Leave Encashment', group: 'Payroll', current: 'HR' },
  { code: 'TDS_DECLARATION', label: 'TDS Declaration', group: 'Payroll', current: 'HR' },
  { code: 'ARREARS', label: 'Arrears', group: 'Payroll', current: 'HR' },
  { code: 'BONUS', label: 'Bonus', group: 'Payroll', current: 'HR' },
  { code: 'GRATUITY', label: 'Gratuity', group: 'Payroll', current: 'HR' },
  { code: 'PETROL_ALLOWANCE', label: 'Petrol Allowance', group: 'Payroll', current: 'HR' },
  // Visitor
  { code: 'VISITOR_PASS', label: 'Visitor Pass', group: 'Visitor', current: 'HR (host can reject / return)' },
  { code: 'GNR', label: 'Goods In / Out (GNR)', group: 'Visitor', current: 'GNR authoriser' },
  // Learning
  { code: 'TRAINING_NOMINATION', label: 'Training Nomination', group: 'Learning', current: 'Single step (HR)', wired: true },
  { code: 'TRAINING', label: 'Training Need', group: 'Learning', current: 'Single step (HR)', wired: true },
  { code: 'TRAINING_PLAN', label: 'Training Plan', group: 'Learning', current: 'Single step (HR)', wired: true },
  { code: 'TRAINING_EXTERNAL', label: 'External Training', group: 'Learning', current: 'Single step (HR)', wired: true },
  // Other
  { code: 'DOCUMENT_VERIFICATION', label: 'Document Verification', group: 'Other', current: 'Document verifier (HR)' },
  { code: 'KPI_REVISION', label: 'KPI Revision', group: 'Other', current: 'HR' },
];

export const APPROVAL_FLOW_CODES = new Set(APPROVAL_FLOWS.map((f) => f.code));
