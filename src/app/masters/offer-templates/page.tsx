'use client';

import RecruitmentMasterPage, { labelOf, type LookupMap, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const EMPLOYMENT_TYPES = ['Permanent', 'Contract', 'Trainee', 'Intern', 'Consultant', 'Probationary'].map((c) => ({ label: c, value: c }));
const day = (v: unknown) => (v ? String(v).slice(0, 10) : '—');

const fields = (lk: LookupMap): FieldDef[] => [
  { name: 'templateCode', label: 'Template Code', type: 'text', required: true, placeholder: 'e.g. OFR-PERM', maxLength: 20 },
  { name: 'templateName', label: 'Template Name', type: 'text', required: true, maxLength: 100 },
  { name: 'departmentId', label: 'Department', type: 'select', options: lk.department, helpText: 'Leave blank for all' },
  { name: 'designationId', label: 'Designation', type: 'select', options: lk.designation, helpText: 'Leave blank for all' },
  { name: 'employmentType', label: 'Employment Type', type: 'select', options: EMPLOYMENT_TYPES },
  { name: 'gradeId', label: 'Grade', type: 'select', options: lk.grade },
  { name: 'locationId', label: 'Location', type: 'select', options: lk.site },
  { name: 'version', label: 'Version', type: 'text', defaultValue: '1.0', maxLength: 20 },
  { name: 'effectiveFrom', label: 'Effective From', type: 'date' },
  { name: 'effectiveTo', label: 'Effective To', type: 'date', helpText: 'Leave blank for open-ended' },
];

const columns = (lk: LookupMap): Column<MasterRow>[] => [
  { key: 'templateCode', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'templateName', label: 'Template' },
  { key: 'employmentType', label: 'Employment Type', render: (r) => String(r.employmentType ?? 'All') },
  { key: 'departmentId', label: 'Department', render: (r) => (r.departmentId ? labelOf(lk.department, r.departmentId) : 'All') },
  { key: 'designationId', label: 'Designation', render: (r) => (r.designationId ? labelOf(lk.designation, r.designationId) : 'All') },
  { key: 'version', label: 'Version' },
  { key: 'effectiveFrom', label: 'Effective From', render: (r) => day(r.effectiveFrom) },
  { key: 'effectiveTo', label: 'Effective To', render: (r) => day(r.effectiveTo) },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="Offer Letter Templates"
      subtitle="Reusable offer-letter templates by employment category, with version and effective dates."
      noun="Offer Template"
      autoCode="templateCode"
      apiPath="/api/masters/offer-templates"
      lookups={['department', 'designation', 'grade', 'site']}
      fields={fields}
      columns={columns}
      dateFields={['effectiveFrom', 'effectiveTo']}
      defaults={{ version: '1.0' }}
      validate={(v) => {
        if (v.effectiveFrom && v.effectiveTo && String(v.effectiveTo) < String(v.effectiveFrom)) {
          throw new Error('Effective To cannot be before Effective From.');
        }
      }}
    />
  );
}
