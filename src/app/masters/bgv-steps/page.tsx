'use client';

import RecruitmentMasterPage, { type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const fields = (): FieldDef[] => [
  { name: 'stepCode', label: 'Step Code', type: 'text', maxLength: 20 },
  { name: 'stepName', label: 'Step Name', type: 'text', required: true, placeholder: 'e.g. Education verification', maxLength: 100 },
  { name: 'sequence', label: 'Sequence', type: 'number', required: true, min: 0, helpText: 'Order of the check' },
];

const columns = (): Column<MasterRow>[] => [
  { key: 'stepCode', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'stepName', label: 'Step' },
  { key: 'sequence', label: 'Sequence' },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="BGV Steps"
      subtitle="Background-verification checks run on a selected candidate."
      noun="BGV Step"
      autoCode="stepCode"
      apiPath="/api/masters/bgv-steps"
      fields={fields}
      columns={columns}
    />
  );
}
