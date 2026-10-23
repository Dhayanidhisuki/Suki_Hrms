'use client';

import RecruitmentMasterPage, { labelOf, type LookupMap, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const fields = (lk: LookupMap): FieldDef[] => [
  { name: 'levelCode', label: 'Level Code', type: 'text', maxLength: 20 },
  { name: 'levelName', label: 'Level Name', type: 'text', required: true, placeholder: 'e.g. Senior Management', maxLength: 50 },
  { name: 'defaultApproverId', label: 'Default Approver', type: 'select', options: lk.employee, typeToSearch: true },
  { name: 'description', label: 'Description', type: 'textarea' },
];

const columns = (lk: LookupMap): Column<MasterRow>[] => [
  { key: 'levelCode', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'levelName', label: 'Level' },
  { key: 'defaultApproverId', label: 'Default Approver', render: (r) => (r.defaultApproverId ? labelOf(lk.employee, r.defaultApproverId) : '—') },
  { key: 'description', label: 'Description', render: (r) => String(r.description ?? '—') },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="Designation Levels"
      subtitle="Groups of designations used to route joining approvals."
      noun="Designation Level"
      autoCode="levelCode"
      apiPath="/api/masters/designation-levels"
      lookups={['employee']}
      fields={fields}
      columns={columns}
    />
  );
}
