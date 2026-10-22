'use client';

import RecruitmentMasterPage, { labelOf, yesNo, type LookupMap, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const fields = (lk: LookupMap): FieldDef[] => [
  { name: 'levelCode', label: 'Level Code', type: 'text', required: true, placeholder: 'e.g. L01', maxLength: 20 },
  { name: 'levelName', label: 'Level Name', type: 'text', required: true, placeholder: 'e.g. HR Screening', maxLength: 100 },
  { name: 'sequenceNo', label: 'Sequence No.', type: 'number', required: true, min: 0, helpText: 'Order in which levels are processed' },
  { name: 'interviewTypeId', label: 'Interview Type', type: 'select', required: true, options: lk.interviewType },
  { name: 'minPassingScore', label: 'Minimum Passing Score (%)', type: 'number', min: 0, max: 100 },
  { name: 'maxAttempts', label: 'Maximum Attempts', type: 'number', min: 1 },
  { name: 'mandatory', label: 'Mandatory (cannot be skipped)', type: 'checkbox', defaultValue: true },
  { name: 'autoProgressNext', label: 'Auto progress to next level', type: 'checkbox' },
  { name: 'allowReinterview', label: 'Allow re-interview', type: 'checkbox' },
  { name: 'description', label: 'Description', type: 'textarea' },
];

const columns = (lk: LookupMap): Column<MasterRow>[] => [
  { key: 'levelCode', label: 'Level Code', sortable: true, className: 'font-medium' },
  { key: 'levelName', label: 'Level Name' },
  { key: 'sequenceNo', label: 'Sequence' },
  { key: 'interviewTypeId', label: 'Interview Type', render: (r) => labelOf(lk.interviewType, r.interviewTypeId) },
  { key: 'mandatory', label: 'Mandatory', render: (r) => yesNo(r.mandatory) },
  { key: 'minPassingScore', label: 'Min Score', render: (r) => (r.minPassingScore == null ? '—' : `${r.minPassingScore}%`) },
  { key: 'autoProgressNext', label: 'Auto Next', render: (r) => yesNo(r.autoProgressNext) },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      groupTabs="Interview Config"
      title="Interview Levels"
      subtitle="The sequence of interview rounds a candidate must pass."
      noun="Interview Level"
      apiPath="/api/masters/interview-levels"
      lookups={['interviewType']}
      fields={fields}
      columns={columns}
      defaults={{ mandatory: true }}
    />
  );
}
