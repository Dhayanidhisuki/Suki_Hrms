'use client';

import { useEffect, useState } from 'react';
import SlabPage from '@/components/SlabPage';
import type { Column, FieldDef, FieldOption } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';

interface StatePtConfigRow {
  id: number;
  code: string;
  state: string;
  slabCode: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  [key: string]: unknown;
}

const columns: Column<StatePtConfigRow>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'state', label: 'State', sortable: true },
  { key: 'slabCode', label: 'PT Slab' },
];

const FILTER_COLUMNS = [{ key: 'state', label: 'States' }];

interface PtSlabRow { code: string; minSalary: number | string; maxSalary: number | string | null; monthlyAmount: number | string; isActive: boolean }

export default function StatePtConfigsPage() {
  // PT slab codes for the "PT Slab" pick-list — payroll uses the slab whose code matches.
  const [slabOptions, setSlabOptions] = useState<FieldOption[]>([]);
  useEffect(() => {
    fetch('/api/masters/professional-tax-slabs?limit=500')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { data?: PtSlabRow[] } | null) => {
        setSlabOptions(
          (j?.data ?? [])
            .filter((s) => s.isActive)
            .map((s) => ({
              value: s.code,
              label: `${s.code} — ₹${Number(s.minSalary).toLocaleString('en-IN')}${s.maxSalary == null ? '+' : `–${Number(s.maxSalary).toLocaleString('en-IN')}`} → ₹${Number(s.monthlyAmount).toLocaleString('en-IN')}/month`,
            }))
        );
      })
      .catch(() => {});
  }, []);

  // Code is optional on Add (blank → the server assigns SPT001, SPT002…), shown read-only on Edit.
  const fields = (isEditing: boolean): FieldDef[] => [
    isEditing ? { name: 'code', label: 'Code', type: 'text', disabled: true, helpText: 'Generated automatically' } : codeField(),
    { name: 'state', label: 'State', type: 'text', required: true, placeholder: 'e.g. Karnataka' },
    { name: 'slabCode', label: 'PT Slab', type: 'select', required: true, options: slabOptions, helpText: 'Professional Tax slab applied to employees working in this state' },
    { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true },
    { name: 'effectiveTo', label: 'Effective To', type: 'date', helpText: 'Leave blank for currently active' },
    { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
  ];

  return (
    <SlabPage<StatePtConfigRow>
      title="State PT Configs"
      apiPath="/api/masters/state-pt-configs"
      mastersGroup="statutory"
      fields={fields}
      columns={columns}
      itemLabel="State PT Config"
      filterColumns={FILTER_COLUMNS}
    />
  );
}
