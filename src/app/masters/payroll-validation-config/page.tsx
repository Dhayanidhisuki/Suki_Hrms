'use client';

import SingleConfigPage, { type ConfigSection } from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';

const fields: FieldDef[] = [
  {
    name: 'allowNegativeNet',
    label: 'Allow negative net salary',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'If unchecked, employees with negative net salary are put on HOLD',
  },
  {
    name: 'minNetPercentOfGross',
    label: 'Net at least (% of gross)',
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
    label: 'Approval needed if negative',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'With negative net allowed, still put the line on HOLD until HR releases it',
  },
  {
    name: 'maxDeductionPercent',
    label: 'Deductions at most (% of gross)',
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
    label: 'PF, ESI, PT and TDS count in that limit',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Whether PF/ESI/PT/TDS count toward the max deduction limit',
  },
  {
    name: 'maxOtHoursPerMonth',
    label: 'OT more than (hours a month)',
    type: 'number',
    min: 0,
    step: '0.01',
    helpText: 'More OT hours puts the employee on HOLD (blank = no limit)',
  },
  {
    name: 'maxOtPercentOfGross',
    label: 'OT more than (% of gross)',
    type: 'number',
    min: 0,
    step: '0.01',
    helpText: 'Warning when OT pay goes above this (blank = no limit)',
  },
  {
    name: 'maxLopDaysPerMonth',
    label: 'LOP more than (days)',
    type: 'number',
    min: 0,
    max: 31,
    helpText: 'Warning when LOP days go above this (blank = no limit)',
  },
  {
    name: 'minPayableDays',
    label: 'Payable days fewer than',
    type: 'number',
    min: 0,
    max: 31,
    step: '0.01',
    helpText: 'Warning when payable days are fewer (blank = no minimum)',
  },
  {
    name: 'checkGrossReconciliation',
    label: 'Gross does not add up',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'HOLD when the salary components do not add up to the gross',
  },
  {
    name: 'checkDuplicateComponents',
    label: 'Same component twice',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'HOLD when the same component is paid or deducted twice',
  },
  {
    name: 'checkAttendanceFrozen',
    label: 'Attendance not frozen',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Warning when the month is not finalised or frozen',
  },
  {
    name: 'warnIfZeroGross',
    label: 'Gross is zero',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Warning when gross earnings are zero',
  },
];

// Look only (Masters redesign 2026-11-28): the same 13 fields, grouped by
// what they do. Every field is still sent on Save exactly as before.
const byName = (names: string[]): FieldDef[] =>
  names.map((n) => {
    const f = fields.find((x) => x.name === n);
    if (!f) throw new Error(`Unknown field ${n}`);
    return f;
  });

const sections: ConfigSection[] = [
  {
    title: 'Net pay limits',
    description: 'How low net pay may go, and how much may be deducted.',
    fields: byName(['allowNegativeNet', 'requireApprovalIfNegative', 'minNetPercentOfGross', 'maxDeductionPercent', 'statutoryIncludedInLimit']),
  },
  {
    title: 'Stop the employee (HOLD)',
    description: 'The employee is put on HOLD, with the reason, when:',
    fields: byName(['maxOtHoursPerMonth', 'checkGrossReconciliation', 'checkDuplicateComponents']),
  },
  {
    title: 'Warn only',
    description: 'A warning in Pre-Validation; salary is still processed, when:',
    fields: byName(['maxOtPercentOfGross', 'maxLopDaysPerMonth', 'minPayableDays', 'checkAttendanceFrozen', 'warnIfZeroGross']),
  },
];

export default function PayrollValidationConfigPage() {
  return (
    <SingleConfigPage
      title="Payroll Validation Configuration"
      description="Controls payroll validation rules — negative net salary, minimum net, deduction, OT and LOP limits. A HOLD rule stops the employee with a reason; a warning shows in Pre-Validation only."
      apiPath="/api/masters/payroll-validation-config"
      fields={fields}
      sections={sections}
      stacked
    />
  );
}
