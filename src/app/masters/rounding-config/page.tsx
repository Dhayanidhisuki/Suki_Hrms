'use client';

import SingleConfigPage from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';
import { PlainWords } from '@/components/masters-ui/SideCards';

const fields: FieldDef[] = [
  {
    name: 'roundingMode',
    label: 'Rounding Mode',
    type: 'select',
    required: true,
    defaultValue: 'NEAREST_1',
    helpText: 'How to round salary amounts',
    options: [
      { label: 'No rounding', value: 'NONE' },
      { label: 'Nearest ₹1', value: 'NEAREST_1' },
      { label: 'Nearest ₹5', value: 'NEAREST_5' },
      { label: 'Nearest ₹10', value: 'NEAREST_10' },
      { label: 'Nearest ₹100', value: 'NEAREST_100' },
    ],
  },
  {
    name: 'applyTo',
    label: 'Apply To',
    type: 'select',
    required: true,
    defaultValue: 'NET_ONLY',
    helpText: 'All Components also rounds each earning of the gross. PF, ESI, PT and TDS stay to the rupee',
    options: [
      { label: 'Net Salary Only', value: 'NET_ONLY' },
      { label: 'All Components', value: 'ALL_COMPONENTS' },
    ],
  },
  {
    name: 'showRoundOff',
    label: 'Show Round-Off Line',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Display the rounding difference as a separate line on the payslip',
  },
];

// Look only (Masters redesign 2026-11-28): Rounding Mode drawn as choice
// cards (same values saved), plus a worked example on the side.
const CARDS = {
  roundingMode: {
    NONE: 'Keep paise',
    NEAREST_1: 'e.g. ₹24,567.40 → ₹24,567',
    NEAREST_5: 'e.g. ₹24,567.40 → ₹24,565',
    NEAREST_10: 'e.g. ₹24,567.40 → ₹24,570',
    NEAREST_100: 'e.g. ₹24,567.40 → ₹24,600',
  },
};

const STEP: Record<string, number> = { NEAREST_1: 1, NEAREST_5: 5, NEAREST_10: 10, NEAREST_100: 100 };
const SAMPLE = 24567.4;
const rupees = (n: number) => '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function RoundingSide({ values }: { values: Record<string, string | number | boolean | null> }) {
  const mode = String(values.roundingMode ?? '');
  const step = STEP[mode];
  const result = step ? Math.round(SAMPLE / step) * step : SAMPLE;
  const diff = Math.round((result - SAMPLE) * 100) / 100;
  const all = values.applyTo === 'ALL_COMPONENTS';
  return (
    <PlainWords
      title="Example"
      items={[
        step
          ? <>Net {rupees(SAMPLE)} → <b>{rupees(result)}</b>, round-off {diff > 0 ? '+' : diff < 0 ? '−' : ''}{Math.abs(diff).toFixed(2)}.</>
          : <>Net {rupees(SAMPLE)} stays <b>{rupees(SAMPLE)}</b> (paise kept).</>,
        all ? 'Each earning of the gross is rounded too, not just the net.' : 'Only the net salary is rounded.',
        'PF, ESI, PT and TDS always stay to the rupee.',
        values.showRoundOff ? 'The payslip shows the round-off as its own line.' : 'No separate round-off line on the payslip.',
      ]}
    />
  );
}

export default function RoundingConfigPage() {
  return (
    <SingleConfigPage
      title="Salary Rounding Configuration"
      description="Controls how salary amounts are rounded on the payslip. When no row exists, payroll uses Math.round() (nearest 1)."
      apiPath="/api/masters/rounding-config"
      fields={fields}
      cards={CARDS}
      side={(values) => <RoundingSide values={values} />}
    />
  );
}
