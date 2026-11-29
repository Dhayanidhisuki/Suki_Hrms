'use client';

import SingleConfigPage from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';
import { PlainWords } from '@/components/masters-ui/SideCards';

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
  {
    name: 'showSalaryInEss',
    label: 'Show Salary Details in Employee Self Service',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Off by default. Ticked = employees see their own salary structure and CTC on My Profile > Salary. Unticked = the Salary tab is hidden from employees (payslips are not affected)',
  },
];

/** Look only (Masters redesign 2026-11-28): what the payslip will show, from the form's current values. */
function displaySide(values: Record<string, string | number | boolean | null>) {
  const dp = values.decimalPlaces === null || values.decimalPlaces === undefined || values.decimalPlaces === '' ? null : Number(values.decimalPlaces);
  const shows = [
    values.showDeductionPercent && 'each deduction with its % of gross',
    values.showYTD && 'year-to-date totals',
    values.showLeaveBalance && 'leave balance',
    values.showTaxBreakdown && 'tax declaration and TDS (built-in layout only)',
  ].filter(Boolean) as string[];
  const sample = 24567.4;
  return (
    <PlainWords
      items={[
        dp !== null && Number.isFinite(dp)
          ? `Amounts print with ${dp} decimal place${dp === 1 ? '' : 's'}, e.g. ₹${sample.toLocaleString('en-IN', { minimumFractionDigits: Math.max(0, Math.min(4, dp)), maximumFractionDigits: Math.max(0, Math.min(4, dp)) })}.`
          : null,
        shows.length > 0 ? `The payslip also shows ${shows.join(', ')}.` : 'None of the optional extras are printed.',
        !values.showLeaveBalance ? 'Leave cells stay empty.' : null,
        values.showYTD ? 'An uploaded payslip design needs the year-to-date placeholders.' : null,
      ]}
    />
  );
}

export default function PayrollDisplayConfigPage() {
  return (
    <SingleConfigPage
      title="Payslip Display Configuration"
      description="Controls what information is shown on the employee payslip — deduction percentages, decimal places, YTD totals, leave balance, and tax breakdown."
      apiPath="/api/masters/payroll-display-config"
      fields={fields}
      side={displaySide}
    />
  );
}
