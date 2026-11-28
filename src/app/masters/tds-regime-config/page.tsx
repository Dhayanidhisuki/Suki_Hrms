'use client';

import Link from 'next/link';
import SingleConfigPage, { type ConfigSection } from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';
import { PlainWords, inr } from '@/components/masters-ui/SideCards';

const fields: FieldDef[] = [
  {
    name: 'defaultRegime',
    label: 'Default Regime',
    type: 'select',
    required: true,
    defaultValue: 'NEW',
    helpText: 'Which TDS regime to apply by default',
    options: [
      { label: 'New Regime', value: 'NEW' },
      { label: 'Old Regime', value: 'OLD' },
    ],
  },
  {
    name: 'financialYearStart',
    label: 'Financial Year Start Month',
    type: 'number',
    required: true,
    min: 1,
    max: 12,
    defaultValue: 4,
    helpText: 'Month (1-12) the financial year starts (April = 4)',
  },
  {
    name: 'cessRate',
    label: 'Cess Rate (%)',
    type: 'number',
    required: true,
    min: 0,
    max: 100,
    step: '0.01',
    defaultValue: 4,
    helpText: 'Health & education cess on tax',
  },
  {
    name: 'surchargeThreshold',
    label: 'Surcharge Threshold',
    type: 'number',
    required: true,
    min: 0,
    step: '0.01',
    defaultValue: 5000000,
    helpText: 'Annual income above which surcharge applies',
  },
  {
    name: 'surchargeRate',
    label: 'Surcharge Rate (%)',
    type: 'number',
    required: true,
    min: 0,
    max: 100,
    step: '0.01',
    defaultValue: 10,
    helpText: 'Surcharge percentage on tax',
  },
  {
    name: 'rebateUptoIncome',
    label: '87A Rebate Income Limit',
    type: 'number',
    required: true,
    min: 0,
    step: '0.01',
    defaultValue: 500000,
    helpText: 'Annual income up to which 87A rebate applies',
  },
  {
    name: 'rebateAmount',
    label: '87A Rebate Amount',
    type: 'number',
    required: true,
    min: 0,
    step: '0.01',
    defaultValue: 12500,
    helpText: 'Rebate amount under section 87A',
  },
  {
    name: 'standardDeduction',
    label: 'Standard Deduction',
    type: 'number',
    required: true,
    min: 0,
    step: '0.01',
    defaultValue: 50000,
    helpText: 'Old regime standard deduction',
  },
  {
    name: 'isActive',
    label: 'Active',
    type: 'checkbox',
    defaultValue: true,
  },
];

// Masters redesign (2026-11-28): the same 9 fields as above — names, defaults,
// limits and help text untouched — in three groups with shorter labels.
const byName = Object.fromEntries(fields.map((f) => [f.name, f])) as Record<string, FieldDef>;
const pick = (name: string, label?: string): FieldDef => ({ ...byName[name], ...(label ? { label } : {}) });

const sections: ConfigSection[] = [
  {
    title: 'Year and regime',
    fields: [pick('defaultRegime', 'Default regime'), pick('financialYearStart', 'Financial year starts in (month)'), pick('isActive')],
  },
  {
    title: 'On top of the tax',
    description: 'Added after the slab tax is worked out.',
    fields: [pick('cessRate', 'Cess (%)'), pick('surchargeThreshold', 'Surcharge above (₹ a year)'), pick('surchargeRate', 'Surcharge (%)')],
  },
  {
    title: 'Reductions',
    description: 'Taken off the income or the tax.',
    fields: [pick('rebateUptoIncome', '87A rebate if income up to (₹)'), pick('rebateAmount', '87A rebate amount (₹)'), pick('standardDeduction', 'Standard deduction (₹)')],
  },
];

const CARDS = {
  defaultRegime: {
    NEW: 'Investment declarations are not counted.',
    OLD: 'Investment declarations (80C, 80D, HRA…) are counted.',
  },
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function TdsRegimeSide({ v }: { v: Record<string, string | number | boolean | null> }) {
  const n = (k: string) => Number(v[k] ?? 0);
  const month = MONTHS[n('financialYearStart') - 1];
  return (
    <>
      <PlainWords
        items={[
          `The ${v.defaultRegime === 'OLD' ? 'old' : 'new'} regime is used by default.`,
          month ? `The tax year starts in ${month}.` : null,
          `${n('cessRate')}% cess is added on the tax.`,
          `${n('surchargeRate')}% surcharge when yearly income is above ${inr(n('surchargeThreshold'))}.`,
          `Income up to ${inr(n('rebateUptoIncome'))}: up to ${inr(n('rebateAmount'))} off the tax (87A).`,
          `${inr(n('standardDeduction'))} standard deduction.`,
          v.isActive === false ? 'Marked inactive.' : null,
        ]}
      />
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
        Check the numbers on{' '}
        <Link href="/masters/tds-overview" className="underline" style={{ color: 'var(--primary)' }}>
          Overview
        </Link>
        , which has a calculator.
      </p>
    </>
  );
}

export default function TdsRegimeConfigPage() {
  return (
    <SingleConfigPage
      title="TDS Regime Configuration"
      description="Controls TDS calculation regime, cess, surcharge, and 87A rebate. When no config exists, payroll uses the new regime with statutory defaults."
      apiPath="/api/masters/tds-regime-config"
      sections={sections}
      stacked
      cards={CARDS}
      side={(values) => <TdsRegimeSide v={values} />}
    />
  );
}
