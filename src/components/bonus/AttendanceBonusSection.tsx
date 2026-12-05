'use client';

/** Attendance bonus settings — moved out of src/app/masters/attendance-bonus-config/page.tsx (2026-12-04) so the Bonus page shows it too. */

import SingleConfigPage from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';
import { useState } from 'react';
import { PlainWords, TryIt, TryInput, CalcRow, inr } from '@/components/masters-ui/SideCards';

const fields: FieldDef[] = [
  {
    name: 'bonusAmount',
    label: 'Bonus Amount',
    type: 'number',
    required: true,
    min: 0,
    step: '0.01',
    defaultValue: 0,
    helpText: 'Flat bonus amount for qualifying attendance',
  },
  {
    name: 'requiresZeroLop',
    label: 'Requires Zero LOP',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Employee must have zero LOP days to qualify',
  },
  {
    name: 'requiresZeroLate',
    label: 'Requires Zero Late',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Employee must have zero late minutes to qualify',
  },
  {
    name: 'requiresZeroEarlyOut',
    label: 'Requires Zero Early-Out',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Employee must have zero early-out minutes to qualify',
  },
  {
    name: 'requiresZeroCl',
    label: 'Requires Zero CL (Casual Leave)',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Employee must have zero Casual Leave days to qualify',
  },
  {
    name: 'prorateByPayableDays',
    label: 'Prorate by Payable Days',
    type: 'checkbox',
    defaultValue: false,
    helpText: 'Prorate bonus by payableDays/totalDays ratio',
  },
  {
    name: 'minPayableDaysPercent',
    label: 'Min Payable Days (%)',
    type: 'number',
    required: true,
    min: 0,
    max: 100,
    step: '0.01',
    defaultValue: 100,
    helpText: 'Minimum % of payable days to qualify (100 = full month)',
  },
  {
    name: 'isActive',
    label: 'Active',
    type: 'checkbox',
    defaultValue: true,
  },
];

type Values = Record<string, string | number | boolean | null>;

/** Look only (Masters redesign 2026-11-28): plain words + a worked example from the form's current values. */
function AttendanceBonusSide({ values }: { values: Values }) {
  const [lop, setLop] = useState('0');
  const [late, setLate] = useState('2');
  const [payable, setPayable] = useState('30');

  const amount = Number(values.bonusAmount ?? 0) || 0;
  const active = Boolean(values.isActive);
  const zeroLop = Boolean(values.requiresZeroLop);
  const zeroLate = Boolean(values.requiresZeroLate);
  const zeroEarly = Boolean(values.requiresZeroEarlyOut);
  const zeroCl = Boolean(values.requiresZeroCl);
  const prorate = Boolean(values.prorateByPayableDays);
  const minPct = Number(values.minPayableDaysPercent ?? 0) || 0;
  const saved = values.id != null;

  const conditions = [zeroLop && 'no LOP', zeroLate && 'no late coming', zeroEarly && 'no early going', zeroCl && 'no casual leave'].filter(Boolean) as string[];

  // The example month has 30 days.
  const lopN = Number(lop) || 0;
  const lateN = Number(late) || 0;
  const payN = Math.max(0, Math.min(30, Number(payable) || 0));
  const payPct = (payN / 30) * 100;
  let reason = '';
  if (!active) reason = 'switched off';
  else if (zeroLop && lopN > 0) reason = 'has LOP';
  else if (zeroLate && lateN > 0) reason = 'came late';
  else if (payPct < minPct) reason = `payable days below ${minPct}%`;
  const bonus = reason ? 0 : prorate ? (amount * payN) / 30 : amount;

  return (
    <>
      <PlainWords
        items={[
          !saved ? 'Not saved yet: no attendance bonus is paid until this is saved.' : null,
          !active ? 'Switched off: no attendance bonus is paid.' : null,
          `${inr(amount)} a month for a clean month.`,
          conditions.length > 0 ? `Paid only with ${conditions.join(', ')}.` : 'No attendance conditions ticked.',
          minPct > 0 ? `And at least ${minPct}% of the month's days payable.` : null,
          prorate ? 'Reduced by payable days (pro-rata).' : 'Full amount when it qualifies (not pro-rata).',
        ]}
      />
      <TryIt note="Example only — a 30-day month; early going and casual leave are taken as nil. Nothing here is saved.">
        <TryInput label="LOP days" value={lop} onChange={setLop} />
        <TryInput label="Times late" value={late} onChange={setLate} />
        <TryInput label="Payable days of 30" value={payable} onChange={setPayable} />
        <div className="pt-1">
          <CalcRow label="Bonus" value={inr(bonus)} strong />
          {reason && <CalcRow label="Why nil" value={reason} />}
        </div>
      </TryIt>
    </>
  );
}

/**
 * The attendance bonus settings (one row per company), as a section: on the
 * Bonus page (2026-12-04) and on its old address.
 */
export default function AttendanceBonusSection({
  title = 'Attendance bonus',
  description = 'A flat monthly bonus for a clean attendance month. When it is not saved, no attendance bonus is paid.',
}: {
  title?: string;
  description?: string;
}) {
  return (
    <SingleConfigPage
      title={title}
      description={description}
      apiPath="/api/masters/attendance-bonus-config"
      fields={fields}
      side={(values) => <AttendanceBonusSide values={values} />}
      footerInCard
    />
  );
}
