'use client';

import SlabPage from '@/components/SlabPage';
import type { Column, FieldDef } from '@/components/ui';
import { codeField, AUTO_CODE_HELP } from '@/components/ui/codeField';

// Code is optional on Add (blank → the server assigns ITS001, ITS002…), required and editable on Edit.
const fields = (isEditing: boolean): FieldDef[] => [
  isEditing
    ? { name: 'code', label: 'Code', type: 'text', required: true, placeholder: 'e.g. NEW-3-6' }
    : codeField({ helpText: `e.g. NEW-3-6. ${AUTO_CODE_HELP}` }),
  {
    name: 'regime',
    label: 'Regime',
    type: 'select',
    required: true,
    defaultValue: 'NEW',
    options: [
      { label: 'New Regime', value: 'NEW' },
      { label: 'Old Regime', value: 'OLD' },
    ],
  },
  { name: 'financialYear', label: 'Financial Year', type: 'text', required: true, placeholder: 'e.g. 2026-27', helpText: 'Format YYYY-YY' },
  { name: 'minIncome', label: 'Income From', type: 'number', required: true, step: '0.01', min: 0 },
  { name: 'maxIncome', label: 'Income To', type: 'number', step: '0.01', min: 0, helpText: 'Leave blank for no upper limit' },
  { name: 'ratePercent', label: 'Rate %', type: 'number', required: true, step: '0.01', min: 0, max: 100 },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

// A `type` (not `interface`) is required here — SlabRecord's index signature
// only accepts object literals with implicit index signatures.
type IncomeTaxSlabRow = {
  id: number;
  code: string;
  regime: string;
  financialYear: string;
  minIncome: number;
  maxIncome: number | null;
  ratePercent: number;
  isActive: boolean;
  // SlabPage's SlabRecord contract requires these; this table versions by
  // financialYear instead, so they are never populated or rendered.
  effectiveFrom: string;
  effectiveTo: string | null;
};

const columns: Column<IncomeTaxSlabRow>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'regime', label: 'Regime' },
  { key: 'financialYear', label: 'FY', sortable: true },
  { key: 'minIncome', label: 'Income From' },
  { key: 'maxIncome', label: 'Income To', render: (row) => row.maxIncome ?? 'No limit' },
  { key: 'ratePercent', label: 'Rate %', render: (row) => `${row.ratePercent}%` },
];

const FILTER_COLUMNS = [{ key: 'regime', label: 'Regimes' }];

export default function IncomeTaxSlabsPage() {
  return <SlabPage title="Income Tax Slabs" apiPath="/api/masters/income-tax-slabs" mastersGroup="statutory" fields={fields} columns={columns} itemLabel="Income Tax Slab" filterColumns={FILTER_COLUMNS} />;
}
