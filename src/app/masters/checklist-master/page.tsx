'use client';

import RecruitmentMasterPage, { yesNo, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const fields = (): FieldDef[] => [
  { name: 'itemCode', label: 'Item Code', type: 'text', maxLength: 20 },
  { name: 'itemName', label: 'Checklist Item', type: 'text', required: true, placeholder: 'e.g. Signed offer letter received', maxLength: 200 },
  { name: 'sourceForm', label: 'Source Form', type: 'text', maxLength: 100, placeholder: 'Joining form this item belongs to' },
  { name: 'mandatory', label: 'Mandatory', type: 'checkbox', defaultValue: true },
];

const columns = (): Column<MasterRow>[] => [
  { key: 'itemCode', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'itemName', label: 'Checklist Item' },
  { key: 'sourceForm', label: 'Source Form', render: (r) => String(r.sourceForm ?? '—') },
  { key: 'mandatory', label: 'Mandatory', render: (r) => yesNo(r.mandatory) },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="Checklist Master"
      subtitle="Items ticked off for every candidate before joining."
      noun="Checklist Item"
      autoCode="itemCode"
      apiPath="/api/masters/checklist-master"
      fields={fields}
      columns={columns}
      defaults={{ mandatory: true }}
    />
  );
}
