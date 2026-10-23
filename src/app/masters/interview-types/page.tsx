'use client';

import RecruitmentMasterPage, { yesNo, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const MODES = ['Physical', 'Online', 'Phone'].map((m) => ({ label: m, value: m }));

const fields = (): FieldDef[] => [
  { name: 'typeCode', label: 'Interview Type Code', type: 'text', required: true, placeholder: 'e.g. TECH', maxLength: 20 },
  { name: 'typeName', label: 'Interview Type Name', type: 'text', required: true, placeholder: 'e.g. Technical Interview', maxLength: 100 },
  { name: 'mode', label: 'Mode', type: 'select', required: true, options: MODES },
  { name: 'durationMins', label: 'Duration (minutes)', type: 'number', min: 1 },
  { name: 'evaluationRequired', label: 'Evaluation required', type: 'checkbox', defaultValue: true },
  { name: 'scoreRequired', label: 'Score required', type: 'checkbox', defaultValue: true },
  { name: 'remarksRequired', label: 'Remarks required', type: 'checkbox', defaultValue: true },
  { name: 'interviewerRequired', label: 'Interviewer required', type: 'checkbox', defaultValue: true },
  { name: 'meetingLinkRequired', label: 'Meeting link required', type: 'checkbox', helpText: 'Set for Online interviews' },
  { name: 'locationRequired', label: 'Location required', type: 'checkbox', helpText: 'Set for Physical interviews' },
  { name: 'description', label: 'Description', type: 'textarea' },
];

const columns = (): Column<MasterRow>[] => [
  { key: 'typeCode', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'typeName', label: 'Interview Type' },
  { key: 'mode', label: 'Mode' },
  { key: 'durationMins', label: 'Duration', render: (r) => (r.durationMins ? `${r.durationMins} min` : '—') },
  { key: 'evaluationRequired', label: 'Evaluation', render: (r) => yesNo(r.evaluationRequired) },
  { key: 'scoreRequired', label: 'Score', render: (r) => yesNo(r.scoreRequired) },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      groupTabs="Interview Config"
      title="Interview Types"
      subtitle="What kind of interview is conducted — mode, duration and what must be captured."
      noun="Interview Type"
      autoCode="typeCode"
      apiPath="/api/masters/interview-types"
      fields={fields}
      columns={columns}
      defaults={{ evaluationRequired: true, scoreRequired: true, remarksRequired: true, interviewerRequired: true }}
      validate={(v) => {
        if (v.mode === 'Online' && !v.meetingLinkRequired) throw new Error('An Online interview type must have "Meeting link required" on.');
        if (v.mode === 'Physical' && !v.locationRequired) throw new Error('A Physical interview type must have "Location required" on.');
      }}
    />
  );
}
