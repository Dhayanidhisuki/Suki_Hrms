'use client';

import SlabPage from '@/components/SlabPage';
import type { Column, FieldDef } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';
import { Bands, PlainWords, SideCard, inr } from '@/components/masters-ui/SideCards';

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

type TdsSlabRow = { id: number; code: string; minSalary: number; maxSalary: number | null; ratePercent: number; effectiveFrom: string; effectiveTo: string | null; isActive: boolean };

const columns: Column<TdsSlabRow>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'minSalary', label: 'Min Salary' },
  { key: 'maxSalary', label: 'Max Salary', render: (row) => row.maxSalary ?? 'No limit' },
  { key: 'ratePercent', label: 'Rate %', render: (row) => `${row.ratePercent}%` },
];

/** ₹ in lakhs for the band labels: 300000 → "3 L". */
const lakh = (n: number) => `${Math.round((n / 100000) * 100) / 100} L`;

function TdsSide({ current }: { current: TdsSlabRow[] }) {
  const slabs = [...current].sort((a, b) => Number(a.minSalary) - Number(b.minSalary));
  const widths = slabs.filter((s) => s.maxSalary != null).map((s) => Number(s.maxSalary) - Number(s.minSalary));
  const openWidth = widths.length ? widths.reduce((a, b) => a + b, 0) / widths.length : 1;
  return (
    <>
      {slabs.length > 0 && (
        <SideCard title="Current slabs (yearly)">
          <Bands
            bands={slabs.map((s) => ({
              label: `${s.maxSalary == null ? `${lakh(Number(s.minSalary))} +` : `${lakh(Number(s.minSalary))}–${lakh(Number(s.maxSalary))}`} · ${Number(s.ratePercent)}%`,
              weight: (s.maxSalary == null ? openWidth : Number(s.maxSalary) - Number(s.minSalary)) / 100000,
            }))}
          />
        </SideCard>
      )}
      <PlainWords
        items={slabs.map((s) =>
          s.maxSalary == null
            ? `${Number(s.ratePercent)}% on yearly income above ${inr(Number(s.minSalary))}.`
            : `${Number(s.ratePercent)}% from ${inr(Number(s.minSalary))} to ${inr(Number(s.maxSalary))}.`,
        )}
      />
    </>
  );
}

export default function TdsSlabsPage() {
  return (
    <SlabPage
      title="TDS Slabs"
      apiPath="/api/masters/tds-slabs"
      mastersGroup="statutory"
      fields={fields}
      columns={columns}
      itemLabel="TDS Slab"
      side={(current) => <TdsSide current={current} />}
      deleteDialog={{
        title: 'Delete TDS Slab',
        message: 'Are you sure you want to permanently delete this slab? This cannot be undone — to retire a slab version without deleting it, set its Effective To date instead.',
        confirmLabel: 'Delete',
      }}
    />
  );
}
