'use client';

import SlabPage from '@/components/SlabPage';
import type { Column, FieldDef } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';

const baseFields: FieldDef[] = [
  { name: 'minSalary', label: 'Min Salary', type: 'number', required: true, step: '0.01', min: 0 },
  { name: 'maxSalary', label: 'Max Salary', type: 'number', step: '0.01', min: 0, helpText: 'Leave blank for no upper limit' },
  { name: 'ratePercent', label: 'Rate %', type: 'number', required: true, step: '0.01', min: 0, max: 100 },
  { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true },
  { name: 'effectiveTo', label: 'Effective To', type: 'date', helpText: 'Leave blank for currently active' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

// Code is optional on Add (blank → the server assigns TDS001, TDS002…), shown read-only on Edit.
const fields = (isEditing: boolean): FieldDef[] => [
  isEditing ? { name: 'code', label: 'Code', type: 'text', disabled: true, helpText: 'Generated automatically' } : codeField(),
  ...baseFields,
];

const columns: Column<{ id: number; code: string; minSalary: number; maxSalary: number | null; ratePercent: number; effectiveFrom: string; effectiveTo: string | null; isActive: boolean }>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'minSalary', label: 'Min Salary' },
  { key: 'maxSalary', label: 'Max Salary', render: (row) => row.maxSalary ?? 'No limit' },
  { key: 'ratePercent', label: 'Rate %', render: (row) => `${row.ratePercent}%` },
];

export default function TdsSlabsPage() {
  return (
    <SlabPage
      title="TDS Slabs"
      apiPath="/api/masters/tds-slabs"
      mastersGroup="statutory"
      fields={fields}
      columns={columns}
      itemLabel="TDS Slab"
      deleteDialog={{
        title: 'Delete TDS Slab',
        message: 'Are you sure you want to permanently delete this slab? This cannot be undone — to retire a slab version without deleting it, set its Effective To date instead.',
        confirmLabel: 'Delete',
      }}
    />
  );
}
