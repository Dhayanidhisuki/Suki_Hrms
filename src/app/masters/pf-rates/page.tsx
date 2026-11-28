'use client';

import { useEffect, useState } from 'react';
import SlabPage from '@/components/SlabPage';
import type { Column, FieldDef, FieldOption } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';
import { Card, StatTiles, PlainWords, TryIt, TryInput, CalcRow, inr } from '@/components/masters-ui/SideCards';

interface SalaryComponentRef {
  id: number;
  code: string;
  name: string;
}

interface RateComponent {
  salaryComponentId: number;
  calculationType: 'percentage' | 'inr';
  value: number;
  salaryComponent?: SalaryComponentRef;
}

interface PfRateRecord {
  id: number;
  code: string;
  employeeContributionRate: number;
  employerContributionRate: number;
  pensionContributionRate: number | null;
  wageCeilingMonthly: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  components?: RateComponent[];
  [key: string]: unknown;
}

// Code is optional on Add — blank lets the server assign the next PF-<n>
// (the same auto-code convention as ESI Rates). Editable on Edit.
function buildFields(isEditing: boolean, componentOptions: FieldOption[]): FieldDef[] {
  return [
    isEditing
      ? { name: 'code', label: 'Code', type: 'text', required: true }
      : codeField(),
    { name: 'employeeContributionRate', label: 'Employee Rate %', type: 'number', required: true, step: '0.01', min: 0, max: 100, span: 'half' },
    { name: 'employerContributionRate', label: 'Employer Rate %', type: 'number', required: true, step: '0.01', min: 0, max: 100, span: 'half' },
    { name: 'pensionContributionRate', label: 'Pension Rate %', type: 'number', step: '0.01', min: 0, max: 100, helpText: 'EPS share, e.g. 8.33' },
    { name: 'wageCeilingMonthly', label: 'Wage Ceiling (Monthly)', type: 'number', required: true, step: '0.01', min: 0, span: 'half', defaultValue: 15000, helpText: 'PF wage is capped at this amount (statutory ceiling ₹15,000). Payroll caps at min(ceiling, employee PF Restriction).' },
    { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true, span: 'half' },
    { name: 'effectiveTo', label: 'Effective To', type: 'date', helpText: 'Leave blank for currently active', span: 'half' },
    {
      name: 'components',
      label: 'Salary Components',
      type: 'repeater',
      helpText: "PF Wage Base = sum of this employee's full amount for every component added here.",
      repeaterConfig: {
        addLabel: 'Add Component',
        columns: [
          { name: 'salaryComponentId', label: 'Salary Component', type: 'select', required: true, options: componentOptions },
          // PF's wage base is just "sum of these components' full amounts", so
          // picking a component is the only input; calculationType/value still
          // satisfy the DB's NOT NULL columns, fixed at 'percentage'/100 (i.e.
          // 100% of the component's amount) since nothing reads them as a
          // per-component weight anymore.
          { name: 'calculationType', label: 'Calculation', type: 'text', hidden: true, defaultValue: 'percentage' },
          { name: 'value', label: 'Value', type: 'number', hidden: true, defaultValue: 100 },
        ],
      },
    },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ];
}

const columns: Column<PfRateRecord>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'employeeContributionRate', label: 'Emp Rate %', render: (row) => `${row.employeeContributionRate}%` },
  { key: 'employerContributionRate', label: 'Empr Rate %', render: (row) => `${row.employerContributionRate}%` },
  { key: 'pensionContributionRate', label: 'Pension %', render: (row) => (row.pensionContributionRate ? `${row.pensionContributionRate}%` : '—') },
  { key: 'wageCeilingMonthly', label: 'Wage Ceiling' },
  {
    key: 'components',
    label: 'Components',
    render: (row) =>
      row.components && row.components.length > 0
        ? row.components.map((c, i) => (
            <span
              key={i}
              className="mr-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-medium"
              style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
            >
              {c.salaryComponent?.code ?? '?'}
            </span>
          ))
        : '—',
  },
];

/** 'YYYY-MM-DD…' → '1 Apr 2025' (date-only, no time-zone shift). */
function fmtDay(v: unknown): string {
  const s = String(v ?? '').slice(0, 10);
  if (!s) return '—';
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

const pct = (v: unknown) => `${Number(v)}%`;

function ComponentChips({ items }: { items?: RateComponent[] }) {
  if (!items || items.length === 0) return <span>no components picked</span>;
  return (
    <>
      {items.map((c, i) => (
        <span
          key={i}
          className="mr-1 inline-block rounded px-1.5 py-0.5 text-[11px] font-medium"
          style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
        >
          {c.salaryComponent?.code ?? '?'}
        </span>
      ))}
    </>
  );
}

/** "Current PF rate" card above the history table. */
function CurrentRate({ current, canEdit, changeFrom }: { current: PfRateRecord[]; canEdit: boolean; changeFrom: (row: PfRateRecord) => void }) {
  if (current.length === 0) {
    return (
      <Card title="Provident Fund">
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No PF rate is in force today.</p>
      </Card>
    );
  }
  return (
    <>
      {current.map((r) => (
        <Card
          key={r.id}
          title={
            <span className="flex flex-wrap items-center gap-2">
              Provident Fund
              <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success-text)' }}>
                Current · from {fmtDay(r.effectiveFrom)}
              </span>
            </span>
          }
          right={
            canEdit && current.length === 1 ? (
              <button
                type="button"
                onClick={() => changeFrom(r)}
                className="rounded-lg border px-3 py-1.5 text-xs font-medium hover:opacity-80"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
              >
                Change from a date
              </button>
            ) : undefined
          }
        >
          <StatTiles
            items={[
              { label: 'Employee', value: pct(r.employeeContributionRate) },
              { label: 'Employer', value: pct(r.employerContributionRate) },
              {
                label: 'Pension (EPS)',
                value: r.pensionContributionRate != null ? pct(r.pensionContributionRate) : '—',
                hint: r.pensionContributionRate != null ? 'of the employer share' : 'blank: payroll uses 8.33%',
              },
              { label: 'Wage ceiling', value: inr(Number(r.wageCeilingMonthly)), hint: 'a month' },
            ]}
          />
          <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
            PF wage = <ComponentChips items={r.components} /> · code {r.code}
          </p>
        </Card>
      ))}
      {current.length > 1 && (
        <p className="text-xs" style={{ color: 'var(--color-warning-text)' }}>
          More than one PF rate is in force today. Set an Effective To on the older one so only one applies.
        </p>
      )}
    </>
  );
}

/** Right-hand column: the current rate in words + a PF calculator. */
function PfSide({ rate }: { rate?: PfRateRecord }) {
  const [wage, setWage] = useState('18000');
  if (!rate) return <PlainWords items={[]} />;
  const emp = Number(rate.employeeContributionRate);
  const empr = Number(rate.employerContributionRate);
  const pension = Number(rate.pensionContributionRate ?? 8.33);
  const ceiling = Number(rate.wageCeilingMonthly);
  // Same steps as payroll: PF wage capped at the ceiling, the employer total
  // split into pension (EPS) and the rest (EPF).
  const w = Math.min(Math.max(0, Number(wage) || 0), ceiling);
  const employee = Math.round(w * (emp / 100));
  const employerTotal = Math.round(w * (empr / 100));
  const eps = Math.round(w * (pension / 100));
  return (
    <>
      <PlainWords
        items={[
          `${emp}% of PF wage from the employee, ${empr}% from the company.`,
          `Of the company's share, ${pension}% goes to pension.`,
          `PF wage is capped at ${inr(ceiling)} a month.`,
        ]}
      />
      <TryIt note="Example only — nothing is saved. Payroll also caps each person at their own PF restriction, if set.">
        <TryInput label="PF wage for a month" prefix="₹" value={wage} onChange={setWage} />
        <div>
          <CalcRow label="PF wage used" value={inr(w)} />
          <CalcRow label={`Employee ${emp}%`} value={inr(employee)} />
          <CalcRow label={`Pension ${pension}%`} value={inr(eps)} />
          <CalcRow label="Employer PF (rest)" value={inr(employerTotal - eps)} strong />
        </div>
      </TryIt>
    </>
  );
}

export default function PfRatesPage() {
  const [componentOptions, setComponentOptions] = useState<FieldOption[]>([]);

  useEffect(() => {
    let alive = true;
    fetch('/api/masters/salary-components?limit=500')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!alive || !json) return;
        const items: SalaryComponentRef[] = json.data ?? json.items ?? json ?? [];
        setComponentOptions(items.map((sc) => ({ label: `${sc.code} — ${sc.name}`, value: sc.id })));
      })
      .catch(() => {
        // Optional lookup — the form still works, the picker is just empty.
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <SlabPage<PfRateRecord>
      title="PF Rates"
      apiPath="/api/masters/pf-rates"
      mastersGroup="statutory"
      itemLabel="PF Rate"
      deleteDialog={{
        title: 'Delete PF Rate',
        message: 'Are you sure you want to permanently delete this PF rate? This cannot be undone — to retire a rate version without deleting it, set its Effective To date instead.',
        confirmLabel: 'Delete',
      }}
      fields={(isEditing) => buildFields(isEditing, componentOptions)}
      columns={columns}
      summary={(current, { canEdit, changeFrom }) => <CurrentRate current={current} canEdit={canEdit} changeFrom={changeFrom} />}
      tableTitle="History"
      side={(current) => <PfSide rate={current[0]} />}
    />
  );
}
