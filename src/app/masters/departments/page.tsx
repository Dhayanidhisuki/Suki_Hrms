/**
 * Department Master — Pattern A simple master (code, name, description,
 * isActive) plus a sanctioned-headcount detail and two derived columns.
 */

'use client';

import Link from 'next/link';
import SimpleMasterPage, { type SimpleMaster, type MasterKpi } from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import HeadcountCell from '@/components/masters/HeadcountCell';
import type { Column, FieldDef } from '@/components/ui';

const detailFields: FieldDef[] = [
  { name: 'sanctionedHeadcount', label: 'Sanctioned Headcount', type: 'number', min: 0, placeholder: 'e.g. 25', helpText: 'Approved/budgeted staffing count for this department.' },
];

const extraColumns: Column<SimpleMaster>[] = [
  {
    key: 'headcount',
    label: 'Headcount (Current / Sanctioned)',
    render: (row) => <HeadcountCell current={row.currentHeadcount as number} sanctioned={row.sanctionedHeadcount as number | null} />,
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

// Same over/under logic as HeadcountCell's badge — sanctioned - current > 0
// means short-staffed, < 0 means over-staffed. Departments with no sanctioned
// figure set (null) don't count either way, same as the cell shows no badge.
function departmentKpis(rows: SimpleMaster[]): MasterKpi[] {
  let over = 0;
  let under = 0;
  for (const row of rows) {
    const sanctioned = row.sanctionedHeadcount as number | null;
    if (sanctioned == null) continue;
    const shortBy = sanctioned - (row.currentHeadcount as number);
    if (shortBy < 0) over++;
    else if (shortBy > 0) under++;
  }
  return [
    { label: 'Over sanctioned headcount', value: over, tone: 'danger', icon: 'alert-circle' },
    { label: 'Under sanctioned headcount', value: under, tone: 'warning', icon: 'employee' },
  ];
}

export default function DepartmentPage() {
  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Organization" />
      <SimpleMasterPage
        title="Departments"
        apiPath="/api/masters/departments"
        mastersGroup="org"
        kpis={departmentKpis}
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
