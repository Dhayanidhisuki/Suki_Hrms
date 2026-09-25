'use client';

import SlabPage from '@/components/SlabPage';
import type { Column, FieldDef } from '@/components/ui';

interface EsiRateRecord {
  id: number;
  code: string;
  employeeContributionRate: number;
  employerContributionRate: number;
  wageCeilingMonthly: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  [key: string]: unknown;
}

// Code is auto-generated (ESI-<n>), not typed — mirrors Salary Components'
// and PF Rates' auto-code convention.
function generateEsiRateCode(existing: EsiRateRecord[]): string {
  const nums = existing
    .map((r) => /^ESI-(\d+)$/.exec(r.code))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]));
  return `ESI-${(nums.length ? Math.max(...nums) : 0) + 1}`;
}

function buildFields(isEditing: boolean, existing: EsiRateRecord[]): FieldDef[] {
  return [
    isEditing
      ? { name: 'code', label: 'Code', type: 'text', required: true }
      : { name: 'code', label: 'Code', type: 'text', required: true, hidden: true, compute: () => generateEsiRateCode(existing) },
    { name: 'employeeContributionRate', label: 'Employee Rate %', type: 'number', required: true, step: '0.01', min: 0, max: 100, span: 'half' },
    { name: 'employerContributionRate', label: 'Employer Rate %', type: 'number', required: true, step: '0.01', min: 0, max: 100, span: 'half' },
    { name: 'wageCeilingMonthly', label: 'Wage Ceiling (Monthly)', type: 'number', required: true, step: '0.01', min: 0 },
    { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true, span: 'half' },
    { name: 'effectiveTo', label: 'Effective To', type: 'date', helpText: 'Leave blank for currently active', span: 'half' },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ];
}

const columns: Column<EsiRateRecord>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'employeeContributionRate', label: 'Emp Rate %', render: (row) => `${row.employeeContributionRate}%` },
  { key: 'employerContributionRate', label: 'Empr Rate %', render: (row) => `${row.employerContributionRate}%` },
  { key: 'wageCeilingMonthly', label: 'Wage Ceiling' },
];

export default function EsiRatesPage() {
  return (
    <SlabPage<EsiRateRecord>
      statsModule="esi-rates"
      title="ESI Rates"
      apiPath="/api/masters/esi-rates"
      mastersGroup="statutory"
      itemLabel="ESI Rate"
      fields={buildFields}
      columns={columns}
      deleteDialog={{
        title: 'Deactivate ESI Rate',
        message: 'Are you sure you want to deactivate this ESI rate? This will set it as inactive.',
        confirmLabel: 'Deactivate',
      }}
    />
  );
}
