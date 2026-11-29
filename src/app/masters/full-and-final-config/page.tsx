'use client';

import SingleConfigPage, { type ConfigSection } from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';
import { PlainWords } from '@/components/masters-ui/SideCards';

const fields: FieldDef[] = [
  {
    name: 'includeUnpaidSalary',
    label: 'Include Unpaid Salary',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Pay salary up to the last working day',
  },
  {
    name: 'includeLeaveEncashment',
    label: 'Include Leave Encashment',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Exit F&F: last-drawn Basic ÷ calendar days of last salary month × EL days. No in-service 45-day cap.',
  },
  {
    name: 'includeGratuity',
    label: 'Include Gratuity',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Pay gratuity if eligible per GratuityPolicy',
  },
  {
    name: 'includeBonusProportion',
    label: 'Include Proportionate Bonus',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'KUN: statutory bonus on FY earned basic × rate. Skipped if bonus is already PROCESSED.',
  },
  {
    name: 'includeNoticePay',
    label: 'Include Notice Pay',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Notice pay recovery (short notice) or payable (served)',
  },
  {
    name: 'noticePeriodDays',
    label: 'Notice Period (days)',
    type: 'number',
    required: true,
    min: 0,
    defaultValue: 30,
    helpText: 'Standard notice period in days',
  },
  {
    name: 'includeLoanRecovery',
    label: 'Include Loan Recovery',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Recover outstanding loan balance from settlement',
  },
  {
    name: 'includeAssetRecovery',
    label: 'Include Asset Recovery',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Deduct value of unreturned assets',
  },
  {
    name: 'salaryDivisor',
    label: 'Salary divisor (days)',
    type: 'number',
    required: true,
    min: 1,
    defaultValue: 30,
    helpText: 'Daily salary = monthly salary ÷ this divisor when mode is 30 days',
  },
  {
    name: 'salaryDivisorMode',
    label: 'Divisor mode',
    type: 'select',
    required: true,
    defaultValue: 'CALENDAR',
    options: [
      { label: '30 days', value: 'DAYS_30' },
      { label: 'Calendar days in month', value: 'CALENDAR' },
      { label: 'Payroll / working days', value: 'PAYROLL' },
    ],
  },
  {
    name: 'noticeRateBasis',
    label: 'Notice rate basis',
    type: 'select',
    required: true,
    defaultValue: 'GROSS',
    options: [
      { label: 'Gross', value: 'GROSS' },
      { label: 'Basic', value: 'BASIC' },
      { label: 'Basic + DA', value: 'BASIC_DA' },
    ],
  },
  {
    name: 'includeTds',
    label: 'Include TDS',
    type: 'checkbox',
    defaultValue: true,
  },
  {
    name: 'includePf',
    label: 'Include PF (employee)',
    type: 'checkbox',
    defaultValue: true,
  },
  {
    name: 'includeEsi',
    label: 'Include ESI (employee)',
    type: 'checkbox',
    defaultValue: true,
  },
  {
    name: 'includePt',
    label: 'Include professional tax',
    type: 'checkbox',
    defaultValue: true,
  },
  {
    name: 'clearanceRequired',
    label: 'Require exit clearance before calculate',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Payroll can override with a remark if clearance is incomplete',
  },
  {
    name: 'enforceSegregationOfDuties',
    label: 'Enforce segregation of duties',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'No one person can take two approval steps on the same settlement. Turn off only if payroll is too small to separate the roles.',
  },
  {
    name: 'approvalStages',
    label: 'Approval Chain',
    type: 'select',
    required: true,
    defaultValue: 'HR_FINANCE',
    helpText: 'Who needs to approve the FnF settlement',
    options: [
      { label: 'HR Only', value: 'HR' },
      { label: 'HR → Finance', value: 'HR_FINANCE' },
      { label: 'Manager → HR → Finance', value: 'MANAGER_HR_FINANCE' },
    ],
  },
  {
    name: 'isActive',
    label: 'Active',
    type: 'checkbox',
    defaultValue: true,
  },
];

// Masters redesign (2026-11-28): the same fields as above — names, defaults,
// options and help text untouched — grouped into four cards with shorter labels.
const byName = Object.fromEntries(fields.map((f) => [f.name, f])) as Record<string, FieldDef>;
const pick = (name: string, label?: string): FieldDef => ({ ...byName[name], ...(label ? { label } : {}) });

const sections: ConfigSection[] = [
  {
    title: 'Paid to the employee',
    fields: [
      pick('includeUnpaidSalary', 'Unpaid salary'),
      pick('includeLeaveEncashment', 'Leave encashment'),
      pick('includeGratuity', 'Gratuity'),
      pick('includeBonusProportion', 'Proportionate bonus'),
    ],
  },
  {
    title: 'Recovered from the employee',
    fields: [
      pick('includeNoticePay', 'Notice pay'),
      pick('noticePeriodDays', 'Notice period (days)'),
      pick('includeLoanRecovery', 'Loan'),
      pick('includeAssetRecovery', 'Company assets'),
      pick('includeTds', 'TDS'),
      pick('includePf', 'PF (employee)'),
      pick('includeEsi', 'ESI (employee)'),
      pick('includePt', 'Professional tax'),
    ],
  },
  {
    title: "One day's pay",
    fields: [
      pick('salaryDivisorMode', 'Days in a month'),
      pick('salaryDivisor', 'Divide by (days)'),
      pick('noticeRateBasis', 'Notice pay is worked out on'),
    ],
  },
  {
    title: 'Checks and approval',
    fields: [
      pick('clearanceRequired', 'Exit clearance first'),
      pick('enforceSegregationOfDuties', 'Different people prepare and approve'),
      pick('approvalStages', 'Approved by'),
      pick('isActive'),
    ],
  },
];

const DIVISOR: Record<string, string> = {
  CALENDAR: 'the calendar days in that month',
  PAYROLL: 'the payroll / working days',
};
const BASIS: Record<string, string> = { GROSS: 'gross', BASIC: 'basic', BASIC_DA: 'basic + DA' };
const APPROVAL: Record<string, string> = {
  HR: 'HR approves.',
  HR_FINANCE: 'HR approves, then Finance.',
  MANAGER_HR_FINANCE: 'The manager approves, then HR, then Finance.',
};

/** Joins ['a','b','c'] as 'a, b and c'. */
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

function FnfSide({ v }: { v: Record<string, string | number | boolean | null> }) {
  const on = (k: string) => v[k] !== false;
  const paid = [
    on('includeUnpaidSalary') && 'unpaid salary',
    on('includeLeaveEncashment') && 'leave encashment',
    on('includeGratuity') && 'gratuity',
    on('includeBonusProportion') && 'bonus share',
  ].filter(Boolean) as string[];
  const recovered = [
    on('includeNoticePay') && `notice (${Number(v.noticePeriodDays ?? 0)} days on ${BASIS[String(v.noticeRateBasis)] ?? String(v.noticeRateBasis ?? '')})`,
    on('includeLoanRecovery') && 'loans',
    on('includeAssetRecovery') && 'unreturned assets',
    on('includeTds') && 'TDS',
    on('includePf') && 'PF',
    on('includeEsi') && 'ESI',
    on('includePt') && 'professional tax',
  ].filter(Boolean) as string[];
  const mode = String(v.salaryDivisorMode ?? '');
  return (
    <PlainWords
      items={[
        paid.length ? `Pays ${list(paid)}.` : 'Pays nothing extra.',
        recovered.length ? `Recovers ${list(recovered)}.` : 'Recovers nothing.',
        mode === 'DAYS_30'
          ? `One day's pay = monthly pay ÷ ${Number(v.salaryDivisor ?? 30)}.`
          : DIVISOR[mode] ? `One day's pay = monthly pay ÷ ${DIVISOR[mode]}.` : null,
        on('clearanceRequired') ? 'Exit clearance must be done before calculating.' : null,
        APPROVAL[String(v.approvalStages)] ?? null,
        v.isActive === false ? 'Marked inactive.' : null,
      ]}
    />
  );
}

export default function FullAndFinalConfigPage() {
  return (
    <SingleConfigPage
      title="Full & Final Settlement Configuration"
      description="Controls which components are included in exit settlement and the approval chain. When no config exists, all components are included with HR → Finance approval."
      apiPath="/api/masters/full-and-final-config"
      sections={sections}
      stacked
      side={(values) => <FnfSide v={values} />}
    />
  );
}
