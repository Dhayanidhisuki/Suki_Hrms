'use client';

import RecruitmentMasterPage, { labelOf, type LookupMap, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const EMPLOYMENT_TYPES = ['Permanent', 'Contract', 'Trainee', 'Intern', 'Consultant', 'Probationary'].map((c) => ({ label: c, value: c }));

const fields = (lk: LookupMap): FieldDef[] => [
  { name: 'templateCode', label: 'Template Code', type: 'text', maxLength: 20 },
  { name: 'templateName', label: 'Template Name', type: 'text', required: true, maxLength: 100 },
  { name: 'departmentId', label: 'Department', type: 'select', options: lk.department, helpText: 'Leave blank for all' },
  { name: 'designationId', label: 'Designation', type: 'select', options: lk.designation, helpText: 'Leave blank for all' },
  { name: 'employmentType', label: 'Employment Type', type: 'select', options: EMPLOYMENT_TYPES },
  { name: 'version', label: 'Version', type: 'text', defaultValue: '1.0', maxLength: 20 },
  { name: 'subject', label: 'Subject', type: 'text', required: true, span: 'full', maxLength: 500 },
  { name: 'body', label: 'Order Text', type: 'textarea', required: true, span: 'full' },
];

const columns = (lk: LookupMap): Column<MasterRow>[] => [
  { key: 'templateCode', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'templateName', label: 'Template' },
  { key: 'departmentId', label: 'Department', render: (r) => (r.departmentId ? labelOf(lk.department, r.departmentId) : 'All') },
  { key: 'designationId', label: 'Designation', render: (r) => (r.designationId ? labelOf(lk.designation, r.designationId) : 'All') },
  { key: 'employmentType', label: 'Employment Type', render: (r) => String(r.employmentType ?? 'All') },
  { key: 'version', label: 'Version' },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="Appointment Order Templates"
      subtitle="Wording of the appointment order issued after the candidate accepts the offer."
      noun="Appointment Template"
      autoCode="templateCode"
      apiPath="/api/masters/appointment-templates"
      lookups={['department', 'designation']}
      fields={fields}
      columns={columns}
      defaults={{ version: '1.0' }}
    />
  );
}
