'use client';

import { useEffect, useMemo, useState } from 'react';
import { IndianRupee, ListChecks } from 'lucide-react';
import SingleConfigPage, { type ConfigSection } from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';
import { CalcRow, PlainWords, TryInput, TryIt } from '@/components/masters-ui/SideCards';
import { cycleLabel, cycleOf, makeCycleRule, type CycleRule } from '@/lib/salaryCycle';
import { lomDaysFromCounts, type LomCountMethod, type LomCountRule } from '@/lib/lomCounts';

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

type Values = Record<string, string | number | boolean | null | undefined>;

const byCounts = (v: Values) => v.deductionMode === 'COUNTS';

const countFields: FieldDef[] = [
  {
    name: 'deductionMode',
    label: 'Cut salary based on',
    type: 'select',
    required: true,
    defaultValue: 'MINUTES',
    span: 'full',
    helpText: 'Minutes: each late or early minute is cut. Number of times: salary is cut after a set number of times',
    options: [
      { label: 'Minutes late / early', value: 'MINUTES' },
      { label: 'Number of times late / early', value: 'COUNTS' },
    ],
  },
  {
    name: 'countMethod',
    label: 'How to count late and early',
    type: 'select',
    required: true,
    defaultValue: 'ADD',
    showIf: byCounts,
    helpText: 'Try it in the example below',
    options: [
      { label: 'Add late and early (3 + 3 = 6 times)', value: 'ADD' },
      { label: 'Use the bigger one only (3 and 3 = 3 times)', value: 'HIGHER' },
      { label: 'Late and early on same day = 1 time', value: 'SAME_DAY' },
      { label: 'Separate rule for late and for early', value: 'SEPARATE' },
    ],
  },
  {
    name: 'countsPerStep',
    label: 'Cut salary at how many times?',
    type: 'number',
    required: true,
    min: 1,
    max: 31,
    defaultValue: 3,
    showIf: (v) => byCounts(v) && v.countMethod !== 'SEPARATE',
    helpText: 'Enter 3 to cut on the 3rd time, 4 to cut only after more than 3 times',
  },
  {
    // Same setting, named for what it is when early-out has its own limit.
    name: 'countsPerStep',
    label: 'Late coming: cut at how many times?',
    type: 'number',
    required: true,
    min: 1,
    max: 31,
    defaultValue: 3,
    showIf: (v) => byCounts(v) && v.countMethod === 'SEPARATE',
    helpText: 'Enter 3 to cut on the 3rd late',
  },
  {
    name: 'earlyCountsPerStep',
    label: 'Early going: cut at how many times?',
    type: 'number',
    min: 1,
    max: 31,
    showIf: (v) => byCounts(v) && v.countMethod === 'SEPARATE',
    helpText: 'Blank = same number as late coming',
  },
  {
    name: 'daysPerStep',
    label: 'How many days salary to cut?',
    type: 'number',
    required: true,
    step: '0.25',
    min: 0.01,
    max: 31,
    defaultValue: 0.5,
    showIf: byCounts,
    helpText: '0.5 = half day, 1 = full day',
  },
  {
    name: 'maxDaysPerMonth',
    label: 'Maximum days to cut in a month',
    type: 'number',
    step: '0.5',
    min: 0,
    max: 31,
    showIf: byCounts,
    helpText: 'Blank = no limit',
  },
  {
    name: 'repeatSteps',
    label: 'Cut again for every next set?',
    type: 'checkbox',
    defaultValue: true,
    span: 'full',
    helpText: 'Yes: 3 times = ½ day, 6 = 1 day, 9 = 1½ days. If not ticked, cut only once a month',
    showIf: byCounts,
  },
];

/** A field the server doesn't send yet shows (and saves) its default, so the form always matches the example. */
const COUNT_DEFAULTS = Object.fromEntries(
  countFields.flatMap((f) => (f.defaultValue === undefined ? [] : [[f.name, f.defaultValue]]))
);

/** The unsaved settings as a rule; blanks fall back to the defaults. */
function ruleFrom(v: Values): LomCountRule {
  const num = (x: Values[string]) => (x === '' || x == null ? null : Number(x));
  return {
    countMethod: (v.countMethod as LomCountMethod) || 'ADD',
    countsPerStep: num(v.countsPerStep) ?? 3,
    earlyCountsPerStep: num(v.earlyCountsPerStep),
    daysPerStep: num(v.daysPerStep) ?? 0.5,
    repeatSteps: v.repeatSteps !== false,
    maxDaysPerMonth: num(v.maxDaysPerMonth),
  };
}

const dayText = (d: number) => (d === 0.5 ? 'half day' : `${d} day${d > 1 ? 's' : ''}`);

/** The settings on screen as one plain sentence. */
function ruleText(r: LomCountRule): string {
  const every = r.repeatSteps ? 'Every' : 'Once a month, at';
  const cut = `${dayText(r.daysPerStep)} salary cut`;
  const main =
    r.countMethod === 'SEPARATE' ? `${every} ${r.countsPerStep} late = ${cut}. ${every} ${r.earlyCountsPerStep ?? r.countsPerStep} early = ${cut}. Both cuts are added.`
    : r.countMethod === 'HIGHER' ? `${every} ${r.countsPerStep} times = ${cut}, using only the bigger of late and early.`
    : r.countMethod === 'SAME_DAY' ? `${every} ${r.countsPerStep} times = ${cut}. Late and early on the same day is 1 time.`
    : `${every} ${r.countsPerStep} times = ${cut}, late and early added together.`;
  return r.maxDaysPerMonth ? `${main} Not more than ${dayText(r.maxDaysPerMonth)} in a month.` : main;
}

/**
 * "What would this month cost?" — worked with the settings on screen, saved or
 * not. Masters redesign 2026-11-28: same example, now the "Try it" card in the
 * right-hand column; the rule sentence ("Your rule") heads the plain words.
 */
function CountExample({ values }: { values: Values }) {
  const [late, setLate] = useState(3);
  const [early, setEarly] = useState(3);
  const [both, setBoth] = useState(3);
  const rule = ruleFrom(values);
  const sameDay = Math.min(both, late, early);
  const { counts, days } = lomDaysFromCounts({ late, early, sameDay }, rule);
  const int = (v: string | number | boolean) => Math.max(0, Math.min(31, Math.floor(Number(v) || 0)));

  return (
    <TryIt>
      <TryInput label="Times late" value={String(late)} onChange={(v) => setLate(int(v))} />
      <TryInput label="Times early" value={String(early)} onChange={(v) => setEarly(int(v))} />
      {rule.countMethod === 'SAME_DAY' && (
        <TryInput label="Days both late and early" value={String(sameDay)} onChange={(v) => setBoth(int(v))} />
      )}
      <div aria-live="polite">
        <CalcRow label="Counted as" value={`${counts} time${counts === 1 ? '' : 's'}`} />
        <CalcRow label="Salary cut" value={days === 0 ? 'none' : dayText(days)} strong />
      </div>
    </TryIt>
  );
}

const BASIS_WORDS: Record<string, string> = { GROSS: 'gross', BASIC: 'basic' };

/** The settings on screen (saved or not) as short sentences. */
function lomWords(v: Values): string[] {
  const out: string[] = [];
  if (v.isActive === false) out.push('Switched off — payroll cuts no LOM.');
  const basis = BASIS_WORDS[String(v.calculationBasis ?? 'GROSS')] ?? String(v.calculationBasis ?? '');
  const days = v.payrollDaysDenominator === 'FIXED_26' ? '26' : 'the salary cycle days';
  const mult = Number(v.multiplier);
  const times = Number.isFinite(mult) && mult > 0 && mult !== 1 ? `, × ${mult}` : '';
  if (byCounts(v)) {
    out.push(`Your rule: ${ruleText(ruleFrom(v))}`);
    out.push(`One day's pay = ${basis} ÷ ${days}${times}.`);
  } else {
    const hours = v.shiftDurationSource === 'SHIFT_MASTER' ? "the shift's hours less its break" : '8 hours';
    out.push('Every late or early minute is cut.');
    out.push(`One minute's pay = ${basis} ÷ ${days} ÷ ${hours} ÷ 60${times}.`);
    const grace = Number(v.graceMinutesExempt) || 0;
    if (grace > 0) out.push(`${grace} late minutes are not counted on a day with no shift; a shift's own grace is used otherwise.`);
    const cap = v.dailyLomCap === '' || v.dailyLomCap == null ? null : Number(v.dailyLomCap);
    out.push(cap !== null && Number.isFinite(cap) ? `At most ${cap} minutes are cut in a day.` : 'No daily limit on minutes cut.');
  }
  return out;
}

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
  const sections = useMemo<ConfigSection[]>(() => {
    const base = baseFields.map((f) => (f.name === 'payrollDaysDenominator' ? { ...f, ...daysDenominator(cycleRule) } : f));
    return [
      {
        title: 'Late coming and early going',
        description: 'How salary is cut when someone comes late or leaves early in the salary month.',
        icon: <ListChecks />,
        fields: countFields,
      },
      {
        title: 'Salary calculation',
        description: 'What one LOM day or minute is worth.',
        icon: <IndianRupee />,
        fields: base,
      },
    ];
  }, [cycleRule]);

  return (
    <SingleConfigPage
      title="LOM Configuration"
      description="Loss of Minutes — converts approved late-in and early-out (Approvals > LOM), by minutes or by counts, to a salary deduction. When nothing is saved, payroll deducts by minutes: (gross / working days / 8 / 60) × minutes."
      apiPath="/api/masters/lom-config"
      sections={sections}
      defaults={COUNT_DEFAULTS}
      stacked
      cards={{ deductionMode: { MINUTES: 'Every late or early minute is cut', COUNTS: 'e.g. 3 lates = ½ day cut' } }}
      side={(values) => (
        <>
          <PlainWords items={lomWords(values)} />
          {byCounts(values) && <CountExample values={values} />}
        </>
      )}
    />
  );
}
