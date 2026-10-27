'use client';

import RecruitmentMasterPage, { yesNo, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const STAGES = ['Screening', 'Interview', 'Verification', 'Selection', 'Offer', 'Joining'].map((s) => ({ label: s, value: s }));

const fields = (): FieldDef[] => [
  { name: 'statusCode', label: 'Status Code', type: 'text', required: true, placeholder: 'e.g. OFFER_SENT', maxLength: 40 },
  { name: 'statusName', label: 'Status Name', type: 'text', required: true, placeholder: 'e.g. Offer Sent', maxLength: 80 },
  { name: 'sequence', label: 'Sequence', type: 'number', required: true, min: 0 },
  { name: 'stageCategory', label: 'Stage', type: 'select', required: true, options: STAGES },
  { name: 'color', label: 'Colour', type: 'text', placeholder: 'e.g. #2563eb' },
  { name: 'isTerminal', label: 'Terminal status (end of the process)', type: 'checkbox' },
  { name: 'description', label: 'Description', type: 'textarea' },
];

const columns = (): Column<MasterRow>[] => [
  { key: 'sequence', label: 'Seq', sortable: true },
  { key: 'statusCode', label: 'Code', className: 'font-medium' },
  { key: 'statusName', label: 'Status' },
  { key: 'stageCategory', label: 'Stage' },
  { key: 'isTerminal', label: 'Terminal', render: (r) => yesNo(r.isTerminal) },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="Recruitment Status"
      subtitle="The controlled status lifecycle a candidate moves through."
      noun="Status"
      autoCode="statusCode"
      apiPath="/api/masters/recruitment-status"
      fields={fields}
      columns={columns}
      hardDelete
    />
  );
}
