'use client';

import SingleConfigPage from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';

const fields: FieldDef[] = [
  {
    name: 'showDeductionPercent',
    label: 'Show Deduction %',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Print each deduction with its percentage of gross',
  },
  {
    name: 'decimalPlaces',
    label: 'Decimal Places',
    type: 'number',
    required: true,
    min: 0,
    max: 4,
    defaultValue: 2,
    helpText: 'Number of decimal places to display (0-4)',
  },
  {
    name: 'showYTD',
    label: 'Show Year-to-Date',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Print the financial year so far. An uploaded payslip design needs the year-to-date placeholders',
  },
  {
    name: 'showLeaveBalance',
    label: 'Show Leave Balance',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Print leave in credit. Unticked = the leave cells stay empty',
  },
  {
    name: 'showTaxBreakdown',
    label: 'Show Tax Breakdown',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Print the tax declaration and TDS. Built-in payslip layout only',
  },
];

export default function PayrollDisplayConfigPage() {
  return (
    <SingleConfigPage
      title="Payslip Display Configuration"
      description="Controls what information is shown on the employee payslip — deduction percentages, decimal places, YTD totals, leave balance, and tax breakdown."
      apiPath="/api/masters/payroll-display-config"
      fields={fields}
    />
  );
}
