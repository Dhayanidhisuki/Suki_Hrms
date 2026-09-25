'use client';

import { useEffect, useState } from 'react';
import SlabPage from '@/components/SlabPage';
import type { Column, FieldDef, FieldOption } from '@/components/ui';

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

// Code is auto-generated (PF-<n>), not typed — mirrors Salary Components'
// auto-code convention.
function generatePfRateCode(existing: PfRateRecord[]): string {
  const nums = existing
    .map((r) => /^PF-(\d+)$/.exec(r.code))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]));
  return `PF-${(nums.length ? Math.max(...nums) : 0) + 1}`;
}

function buildFields(isEditing: boolean, existing: PfRateRecord[], componentOptions: FieldOption[]): FieldDef[] {
  return [
    isEditing
      ? { name: 'code', label: 'Code', type: 'text', required: true }
      : { name: 'code', label: 'Code', type: 'text', required: true, hidden: true, compute: () => generatePfRateCode(existing) },
    { name: 'employeeContributionRate', label: 'Employee Rate %', type: 'number', required: true, step: '0.01', min: 0, max: 100, span: 'half' },
    { name: 'employerContributionRate', label: 'Employer Rate %', type: 'number', required: true, step: '0.01', min: 0, max: 100, span: 'half' },
    { name: 'pensionContributionRate', label: 'Pension Rate %', type: 'number', step: '0.01', min: 0, max: 100, helpText: 'EPS share, e.g. 8.33' },
    // PF no longer applies a wage ceiling (calculated as Actual Gross × the
    // rate above, on whichever Salary Components are attached below) — the
    // DB column stays NOT NULL for now, so a harmless large default is sent
    // silently rather than asking for a value nothing reads anymore.
    { name: 'wageCeilingMonthly', label: 'Wage Ceiling (Monthly)', type: 'number', required: true, step: '0.01', min: 0, defaultValue: 999999999, hidden: true },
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
              style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              {c.salaryComponent?.code ?? '?'}
            </span>
          ))
        : '—',
  },
];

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
      statsModule="pf-rates"
      title="PF Rates"
      apiPath="/api/masters/pf-rates"
      mastersGroup="statutory"
      itemLabel="PF Rate"
      fields={(isEditing, records) => buildFields(isEditing, records, componentOptions)}
      columns={columns}
      deleteDialog={{
        title: 'Deactivate PF Rate',
        message: 'Are you sure you want to deactivate this PF rate? This will set it as inactive.',
        confirmLabel: 'Deactivate',
      }}
    />
  );
}
