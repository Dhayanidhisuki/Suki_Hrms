'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import SimpleMasterPage, { type SimpleMaster } from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import HeadcountCell from '@/components/masters/HeadcountCell';
import { useToast, type Column, type FieldDef, type FieldOption } from '@/components/ui';
import { useModuleStats } from '@/hooks/useModuleStats';
import { Network, Users } from 'lucide-react';

const detailFields: FieldDef[] = [
  {
    name: 'sanctionedHeadcount',
    label: 'Sanctioned Headcount',
    type: 'number',
    min: 0,
    placeholder: 'e.g. 10',
    helpText: 'Approved staffing for this sub-department. Raising it above today’s strength opens a draft job opening automatically; the department total follows the sum of its sub-departments.',
  },
];

const extraColumns: Column<SimpleMaster>[] = [
  { key: 'department', label: 'Department', render: (row) => (row.department as { name: string } | null | undefined)?.name ?? '—' },
  {
    key: 'headcount',
    label: 'Headcount (Current / Sanctioned)',
    render: (row) => <HeadcountCell current={row.currentHeadcount as number} sanctioned={row.sanctionedHeadcount as number | null} />,
  },
  {
    key: 'inHiring',
    label: 'In Hiring',
    render: (row) => (
      <span className="tabular-nums" style={{ color: 'var(--text-primary)' }} title="Places still open in this sub-department's job openings (drafts included)">
        {(row.inHiring as number | undefined) ?? 0}
      </span>
    ),
  },
  {
    key: 'vacant',
    label: 'Vacant',
    render: (row) => {
      const vacant = (row.vacant as number | undefined) ?? 0;
      if (row.sanctionedHeadcount == null) {
        return <span style={{ color: 'var(--text-muted)' }} title="No sanctioned headcount — not planned, no automatic job opening">—</span>;
      }
      return (
        <span
          className="tabular-nums"
          style={{ color: vacant > 0 ? 'var(--color-warning)' : 'var(--text-muted)', fontWeight: vacant > 0 ? 600 : 400 }}
          title="Sanctioned − active employees − places in hiring. A vacancy opens a draft job opening automatically."
        >
          {vacant}
        </span>
      );
    },
  },
];

const FILTER_COLUMNS = [{ key: 'department', label: 'Departments' }];

export default function SubDepartmentsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</div>}>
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
  const { stats } = useModuleStats('sub-departments');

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

  const sanctioned = (stats.custom?.sanctionedHeadcount as number | undefined) ?? 0;

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Organization" />
      <SimpleMasterPage
        title="Sub Departments"
        apiPath="/api/masters/sub-departments"
        mastersGroup="org"
        statsModule="sub-departments"
        icon={<Network />}
        extraStat={{
          label: 'Average Team Size',
          value: (stats.custom?.avgTeamSize as number | undefined) ?? 0,
          icon: <Users />,
          subtitle: sanctioned > 0
            ? `Sanctioned strength variance: ${Math.round((Number(stats.custom?.currentHeadcount ?? 0) / sanctioned) * 100)}%`
            : 'Members',
        }}
        codeLabel="Sub-Code"
        nameLabel="Sub Name"
        codePlaceholder="e.g. IT-SUPP"
        namePlaceholder="e.g. IT Support"
        subtitle={
          <>
            Configure granular sub-units, functional teams, and reporting linkages within departments.
            {departmentIdFilter && (
              <>
                {' '}Showing sub departments under <strong>{filteredDeptName ?? `department #${departmentIdFilter}`}</strong> &mdash;{' '}
                <button onClick={() => router.push('/masters/sub-departments')} className="hover:underline" style={{ color: 'var(--primary)' }}>
                  clear filter
                </button>
              </>
            )}
          </>
        }
        queryParams={departmentIdFilter ? { departmentId: departmentIdFilter } : undefined}
        addDefaults={departmentIdFilter ? { departmentId: Number(departmentIdFilter) } : undefined}
        extraFields={[{ name: 'departmentId', label: 'Department', type: 'select', required: true, options: deptOptions }]}
        detailFields={detailFields}
        extraColumns={extraColumns}
        filterColumns={FILTER_COLUMNS}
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
