'use client';

import { useEffect, useMemo, useState } from 'react';
import SingleConfigPage from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';
import { cycleLabel, cycleOf, makeCycleRule, type CycleRule } from '@/lib/salaryCycle';

/**
 * The denominator is the days of the salary cycle, which Payroll Settings >
 * Workflow > "Salary cycle ends on day" decides — so its wording follows it.
 */
function daysDenominator(cycleRule: CycleRule | null): Pick<FieldDef, 'options' | 'helpText'> {
  const today = new Date(`${new Date().toLocaleDateString('en-CA')}T00:00:00Z`);
  const cycle = cycleOf(today, cycleRule);
  const calendar = cycle.start.getUTCDate() === 1 && cycle.end.getUTCMonth() === cycle.start.getUTCMonth();
  return {
    options: [
      { label: calendar ? 'Calendar Days (28-31)' : `Salary cycle days (${ordinal(cycle.start.getUTCDate())} to ${ordinal(cycle.end.getUTCDate())})`, value: 'CALENDAR' },
      { label: 'Fixed 26 Days', value: 'FIXED_26' },
    ],
    helpText: `Denominator for daily rate calculation. Now: ${cycleLabel(cycle)}, ${cycle.divisor} days`,
  };
}

function ordinal(n: number): string {
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${suffix}`;
}

const baseFields: FieldDef[] = [
  {
    name: 'calculationBasis',
    label: 'Calculation Basis',
    type: 'select',
    required: true,
    defaultValue: 'GROSS',
    helpText: 'Which salary base to use for LOM deduction',
    options: [
      { label: 'Gross Salary', value: 'GROSS' },
      { label: 'Basic Salary', value: 'BASIC' },
    ],
  },
  {
    name: 'multiplier',
    label: 'Multiplier',
    type: 'number',
    required: true,
    step: '0.01',
    min: 0.01,
    max: 10,
    defaultValue: 1,
    helpText: 'Multiplier applied to LOM amount (1 = no extra penalty, 2 = double)',
  },
  {
    name: 'shiftDurationSource',
    label: 'Shift Duration Source',
    type: 'select',
    required: true,
    defaultValue: 'FIXED_8',
    helpText: 'Work hours behind the per-minute rate: always 8, or the shift of the day less its break',
    options: [
      { label: 'Fixed 8 Hours', value: 'FIXED_8' },
      { label: 'From Shift Master', value: 'SHIFT_MASTER' },
    ],
  },
  {
    name: 'payrollDaysDenominator',
    label: 'Payroll Days Denominator',
    type: 'select',
    required: true,
    defaultValue: 'CALENDAR',
    helpText: 'Denominator for daily rate calculation',
    options: [
      { label: 'Calendar Days (28-31)', value: 'CALENDAR' },
      { label: 'Fixed 26 Days', value: 'FIXED_26' },
    ],
  },
  {
    name: 'graceMinutesExempt',
    label: 'Grace Minutes (Exempt)',
    type: 'number',
    required: true,
    min: 0,
    defaultValue: 0,
    helpText: "Late minutes exempt on a day with no shift. A shift's own grace is used when the day has one",
  },
  {
    name: 'dailyLomCap',
    label: 'Daily LOM Cap (minutes)',
    type: 'number',
    min: 0,
    helpText: 'Maximum LOM minutes per day (blank = no cap)',
  },
  {
    name: 'isActive',
    label: 'Active',
    type: 'checkbox',
    defaultValue: true,
    helpText: 'Unticked = payroll deducts no LOM',
  },
];

export default function LomConfigPage() {
  const [cycleRule, setCycleRule] = useState<CycleRule | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/masters/payroll-workflow-config')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!cancelled && j) setCycleRule(makeCycleRule(j.cutoffDayOfMonth, j.cycleFrom)); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  const fields = useMemo(
    () => baseFields.map((f) => (f.name === 'payrollDaysDenominator' ? { ...f, ...daysDenominator(cycleRule) } : f)),
    [cycleRule]
  );

  return (
    <SingleConfigPage
      title="LOM Configuration"
      description="Loss of Minutes — converts approved late + early-out minutes (Approvals > LOM) to a salary deduction. When no row exists, payroll uses the default formula: (gross / working days / 8 / 60) × minutes."
      apiPath="/api/masters/lom-config"
      fields={fields}
    />
  );
}
