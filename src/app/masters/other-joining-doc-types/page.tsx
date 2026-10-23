'use client';

import RecruitmentMasterPage, { yesNo, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const fields = (): FieldDef[] => [
  { name: 'docCode', label: 'Doc Code', type: 'text', maxLength: 20 },
  { name: 'docName', label: 'Document Name', type: 'text', required: true, placeholder: 'e.g. Medical fitness certificate', maxLength: 200 },
  { name: 'mandatory', label: 'Mandatory', type: 'checkbox' },
  { name: 'description', label: 'Description', type: 'textarea' },
];

const columns = (): Column<MasterRow>[] => [
  { key: 'docCode', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'docName', label: 'Document' },
  { key: 'mandatory', label: 'Mandatory', render: (r) => yesNo(r.mandatory) },
  { key: 'description', label: 'Description', render: (r) => String(r.description ?? '—') },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="Other Joining Document Types"
      subtitle="Extra documents collected at joining, besides the standard ones."
      noun="Document Type"
      autoCode="docCode"
      apiPath="/api/masters/other-joining-doc-types"
      fields={fields}
      columns={columns}
    />
  );
}
