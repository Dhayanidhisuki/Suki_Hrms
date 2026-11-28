'use client';

import { useEffect, useMemo, useState } from 'react';
import SlabPage, { getSlabStatus, type SlabRecord } from '@/components/SlabPage';
import type { Column, FieldDef } from '@/components/ui';
import { codeField } from '@/components/ui/codeField';

const baseFields: FieldDef[] = [
  { name: 'minSalary', label: 'Min Salary', type: 'number', required: true, step: '0.01', min: 0 },
  { name: 'maxSalary', label: 'Max Salary', type: 'number', step: '0.01', min: 0, helpText: 'Leave blank for no upper limit' },
  { name: 'monthlyAmount', label: 'Monthly Amount', type: 'number', required: true, step: '0.01', min: 0 },
  { name: 'effectiveFrom', label: 'Effective From', type: 'date', required: true },
  { name: 'effectiveTo', label: 'Effective To', type: 'date', helpText: 'Leave blank for currently active' },
  { name: 'isActive', label: 'Active', type: 'checkbox', defaultValue: true },
];

// Code is optional on Add (blank → the server assigns PT001, PT002…), shown read-only on Edit.
const fields = (isEditing: boolean): FieldDef[] => [
  isEditing ? { name: 'code', label: 'Code', type: 'text', disabled: true, helpText: 'Generated automatically' } : codeField(),
  ...baseFields,
];

type PtSlabRow = { id: number; code: string; minSalary: number; maxSalary: number | null; monthlyAmount: number; effectiveFrom: string; effectiveTo: string | null; isActive: boolean };

const baseColumns: Column<PtSlabRow>[] = [
  { key: 'code', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'minSalary', label: 'Min Salary' },
  { key: 'maxSalary', label: 'Max Salary', render: (row) => row.maxSalary ?? 'No limit' },
  { key: 'monthlyAmount', label: 'Monthly Amount' },
];

type StateLink = SlabRecord & { state: string; slabCode: string };

export default function ProfessionalTaxSlabsPage() {
  // Read-only: which states' current State PT Config points at each slab code.
  const [usedBy, setUsedBy] = useState<Record<string, string[]>>({});
  useEffect(() => {
    let alive = true;
    fetch('/api/masters/state-pt-configs?page=1&limit=500')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { data?: StateLink[] } | null) => {
        if (!alive || !j?.data) return;
        const map: Record<string, string[]> = {};
        for (const c of j.data) {
          if (getSlabStatus(c) !== 'current') continue;
          const list = (map[c.slabCode] ??= []);
          if (!list.includes(c.state)) list.push(c.state);
        }
        setUsedBy(map);
      })
      .catch(() => {
        // Optional extra column — the table works without it.
      });
    return () => {
      alive = false;
    };
  }, []);

  const columns = useMemo<Column<PtSlabRow>[]>(
    () => [
      ...baseColumns,
      {
        key: 'usedBy',
        label: 'Used by',
        render: (row) => (usedBy[row.code]?.length ? usedBy[row.code].join(', ') : <span style={{ color: 'var(--text-muted)' }}>—</span>),
      },
    ],
    [usedBy],
  );

  return <SlabPage title="Professional Tax Slabs" apiPath="/api/masters/professional-tax-slabs" mastersGroup="statutory" fields={fields} columns={columns} itemLabel="PT Slab" />;
}
