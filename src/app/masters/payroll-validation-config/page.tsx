'use client';

import SingleConfigPage from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';

const fields: FieldDef[] = [
  {
    name: 'allowNegativeNet',
    label: 'Allow Negative Net Salary',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'If unchecked, employees with negative net salary are put on HOLD',
  },
  {
    name: 'minNetPercentOfGross',
    label: 'Minimum Net (% of Gross)',
    type: 'number',
    required: true,
    min: 0,
    max: 100,
    step: '0.01',
    defaultValue: 0,
    helpText: 'Minimum net salary as % of gross (0 = no minimum)',
  },
  {
    name: 'requireApprovalIfNegative',
    label: 'Require Approval if Negative',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'With negative net allowed, still put the line on HOLD until HR releases it',
  },
  {
    name: 'maxDeductionPercent',
    label: 'Max Deduction (% of Gross)',
    type: 'number',
    required: true,
    min: 0,
    max: 100,
    step: '0.01',
    defaultValue: 100,
    helpText: 'Maximum total deductions as % of gross (100 = no limit)',
  },
  {
    name: 'statutoryIncludedInLimit',
    label: 'Statutory Included in Limit',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Whether PF/ESI/PT/TDS count toward the max deduction limit',
  },
  {
    name: 'maxOtHoursPerMonth',
    label: 'Max OT Hours per Month',
    type: 'number',
    min: 0,
    step: '0.01',
    helpText: 'More OT hours puts the employee on HOLD (blank = no limit)',
  },
  {
    name: 'maxOtPercentOfGross',
    label: 'Max OT (% of Gross)',
    type: 'number',
    min: 0,
    step: '0.01',
    helpText: 'Warning when OT pay goes above this (blank = no limit)',
  },
  {
    name: 'maxLopDaysPerMonth',
    label: 'Max LOP Days per Month',
    type: 'number',
    min: 0,
    max: 31,
    helpText: 'Warning when LOP days go above this (blank = no limit)',
  },
  {
    name: 'minPayableDays',
    label: 'Minimum Payable Days',
    type: 'number',
    min: 0,
    max: 31,
    step: '0.01',
    helpText: 'Warning when payable days are fewer (blank = no minimum)',
  },
  {
    name: 'checkGrossReconciliation',
    label: 'Check Gross Adds Up',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'HOLD when the salary components do not add up to the gross',
  },
  {
    name: 'checkDuplicateComponents',
    label: 'Check Duplicate Components',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'HOLD when the same component is paid or deducted twice',
  },
  {
    name: 'checkAttendanceFrozen',
    label: 'Check Attendance Is Frozen',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Warning when the month is not finalised or frozen',
  },
  {
    name: 'warnIfZeroGross',
    label: 'Warn on Zero Gross',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Warning when gross earnings are zero',
  },
];

export default function PayrollValidationConfigPage() {
  return (
    <SingleConfigPage
      title="Payroll Validation Configuration"
      description="Controls payroll validation rules — negative net salary, minimum net, deduction, OT and LOP limits. A HOLD rule stops the employee with a reason; a warning shows in Pre-Validation only."
      apiPath="/api/masters/payroll-validation-config"
      fields={fields}
    />
  );
}
