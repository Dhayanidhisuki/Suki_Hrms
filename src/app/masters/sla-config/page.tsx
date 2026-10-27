'use client';

import RecruitmentMasterPage, { labelOf, type LookupMap, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const fields = (lk: LookupMap): FieldDef[] => [
  { name: 'stageCode', label: 'Stage', type: 'select', required: true, options: lk.recruitmentStatus, helpText: 'Recruitment status this SLA applies to' },
  { name: 'stageName', label: 'Stage Name', type: 'text', required: true, placeholder: 'e.g. Offer Sent — awaiting acceptance', maxLength: 100 },
  { name: 'slaDays', label: 'SLA (days)', type: 'number', required: true, min: 0, helpText: 'Days a candidate may stay in this stage before it counts as a breach' },
  { name: 'escalationRole', label: 'Escalate To', type: 'text', placeholder: 'e.g. HR Admin', maxLength: 100 },
];

const columns = (lk: LookupMap): Column<MasterRow>[] => [
  { key: 'stageCode', label: 'Stage', sortable: true, className: 'font-medium', render: (r) => (lk.recruitmentStatus.length ? labelOf(lk.recruitmentStatus, r.stageCode) : String(r.stageCode ?? '—')) },
  { key: 'stageName', label: 'Stage Name' },
  { key: 'slaDays', label: 'SLA (days)', sortable: true },
  { key: 'escalationRole', label: 'Escalate To', render: (r) => String(r.escalationRole ?? '—') },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="SLA Config"
      subtitle="How long a candidate may stay in each recruitment stage before the dashboard flags an SLA breach."
      noun="SLA"
      apiPath="/api/masters/sla-configs"
      lookups={['recruitmentStatus']}
      fields={fields}
      columns={columns}
    />
  );
}
