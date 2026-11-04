'use client';

import SlabPage from '@/components/SlabPage';
import type { Column, FieldDef } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';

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

// Code is optional on Add — blank lets the server assign the next ESI-<n>
// (the same auto-code convention as PF Rates). Editable on Edit.
function buildFields(isEditing: boolean): FieldDef[] {
  return [
    isEditing
      ? { name: 'code', label: 'Code', type: 'text', required: true }
      : codeField(),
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
