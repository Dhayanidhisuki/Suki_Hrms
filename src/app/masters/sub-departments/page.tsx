'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import SimpleMasterPage, { type SimpleMaster } from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import HeadcountCell from '@/components/masters/HeadcountCell';
import { useToast, type Column, type FieldDef, type FieldOption } from '@/components/ui';

const detailFields: FieldDef[] = [
  { name: 'sanctionedHeadcount', label: 'Sanctioned Headcount', type: 'number', min: 0, placeholder: 'e.g. 10', helpText: 'Approved/budgeted staffing count for this sub-department.' },
];

const extraColumns: Column<SimpleMaster>[] = [
  { key: 'department', label: 'Department', render: (row) => (row.department as { name: string } | null | undefined)?.name ?? '—' },
  {
    key: 'headcount',
    label: 'Headcount (Current / Sanctioned)',
    render: (row) => <HeadcountCell current={row.currentHeadcount as number} sanctioned={row.sanctionedHeadcount as number | null} />,
  },
];

export default function SubDepartmentsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm" style={{ color: 'var(--foreground-muted)' }}>Loading…</div>}>
      <SubDepartmentsPageInner />
    </Suspense>
  );
}

function SubDepartmentsPageInner() {
  const toast = useToast();
  const searchParams = useSearchParams();
  const router = useRouter();
  // Arriving from a department row ("View Sub Departments") scopes the list
  // and pre-fills the Add form to that department.
  const departmentIdFilter = searchParams.get('departmentId');
  const [deptOptions, setDeptOptions] = useState<FieldOption[]>([]);

  useEffect(() => {
    let alive = true;
    fetch('/api/masters/departments?limit=100')
      .then(async (r) => {
        if (!r.ok) throw new Error('Failed to fetch departments');
        const json: { data: { id: number; name: string }[] } = await r.json();
        if (alive) setDeptOptions((json.data ?? []).map((d) => ({ label: d.name, value: d.id })));
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to fetch departments'));
    return () => {
      alive = false;
    };
  }, [toast]);

  const filteredDeptName = departmentIdFilter
    ? deptOptions.find((o) => String(o.value) === departmentIdFilter)?.label
    : undefined;

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Organization" />
      <SimpleMasterPage
        title="Sub Departments"
        apiPath="/api/masters/sub-departments"
        mastersGroup="org"
        codeLabel="Sub-Code"
        nameLabel="Sub Name"
        codePlaceholder="e.g. IT-SUPP"
        namePlaceholder="e.g. IT Support"
        subtitle={
          departmentIdFilter && (
            <>
              Showing sub departments under <strong>{filteredDeptName ?? `department #${departmentIdFilter}`}</strong> &mdash;{' '}
              <button onClick={() => router.push('/masters/sub-departments')} className="hover:underline" style={{ color: 'var(--accent)' }}>
                clear filter
              </button>
            </>
          )
        }
        queryParams={departmentIdFilter ? { departmentId: departmentIdFilter } : undefined}
        addDefaults={departmentIdFilter ? { departmentId: Number(departmentIdFilter) } : undefined}
        extraFields={[{ name: 'departmentId', label: 'Department', type: 'select', required: true, options: deptOptions }]}
        detailFields={detailFields}
        extraColumns={extraColumns}
        extraInitialValues={(row) => ({
          departmentId: row.departmentId as number,
          sanctionedHeadcount: (row.sanctionedHeadcount as number | null) ?? '',
        })}
        transformPayload={(p) => ({ ...p, sanctionedHeadcount: p.sanctionedHeadcount === '' ? null : p.sanctionedHeadcount })}
        deleteDialog={{ title: 'Delete Sub Department', message: 'Are you sure you want to soft-delete this sub department?' }}
      />
    </div>
  );
}
