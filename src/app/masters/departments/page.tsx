/**
 * Department Master — Pattern A simple master (code, name, description,
 * isActive) plus a sanctioned-headcount detail and two derived columns.
 */

'use client';

import Link from 'next/link';
import SimpleMasterPage, { type SimpleMaster } from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import HeadcountCell from '@/components/masters/HeadcountCell';
import type { Column, FieldDef } from '@/components/ui';
import { useModuleStats } from '@/hooks/useModuleStats';
import { Building2, Users } from 'lucide-react';

const detailFields: FieldDef[] = [
  { name: 'sanctionedHeadcount', label: 'Sanctioned Headcount', type: 'number', min: 0, placeholder: 'e.g. 25', helpText: 'Approved/budgeted staffing count for this department.' },
];

const extraColumns: Column<SimpleMaster>[] = [
  {
    key: 'headcount',
    label: 'Headcount (Current / Sanctioned)',
    render: (row) => <HeadcountCell variant="progress" current={row.currentHeadcount as number} sanctioned={row.sanctionedHeadcount as number | null} />,
  },
  {
    key: 'subDepartments',
    label: 'Sub Departments',
    render: (row) => {
      const count = row.subDepartmentCount as number;
      return (
        <Link
          href={`/masters/sub-departments?departmentId=${row.id}`}
          className="hover:underline"
          style={{ color: 'var(--primary)' }}
          title="View / add sub departments under this department"
        >
          {count} {count === 1 ? 'sub dept' : 'sub depts'}
        </Link>
      );
    },
  },
];

export default function DepartmentPage() {
  const { stats } = useModuleStats('departments');
  const sanctioned = (stats.custom?.sanctionedHeadcount as number | undefined) ?? 0;

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Organization" />
      <SimpleMasterPage
        title="Departments"
        subtitle="Manage organizational departments, sanctioned headcounts, and sub-department mappings."
        apiPath="/api/masters/departments"
        mastersGroup="org"
        statsModule="departments"
        icon={<Building2 />}
        extraStat={{
          label: 'Total Headcount',
          value: (stats.custom?.currentHeadcount as number | undefined) ?? 0,
          icon: <Users />,
          subtitle: sanctioned > 0 ? `Sanctioned: ${sanctioned}` : 'No sanctioned headcount set',
        }}
        codeLabel="Dept Code"
        nameLabel="Dept Name"
        codePlaceholder="e.g. IT"
        namePlaceholder="e.g. Information Technology"
        detailFields={detailFields}
        extraColumns={extraColumns}
        extraInitialValues={(row) => ({ sanctionedHeadcount: (row.sanctionedHeadcount as number | null) ?? '' })}
        transformPayload={(p) => ({ ...p, sanctionedHeadcount: p.sanctionedHeadcount === '' ? null : p.sanctionedHeadcount })}
      />
    </div>
  );
}
