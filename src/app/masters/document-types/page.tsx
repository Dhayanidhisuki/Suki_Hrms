'use client';

import RecruitmentMasterPage, { labelOf, yesNo, type LookupMap, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const CATEGORIES = ['Identity', 'Education', 'Employment', 'Other'].map((c) => ({ label: c, value: c }));
const EMPLOYMENT_TYPES = ['Permanent', 'Contract', 'Trainee', 'Intern', 'Consultant', 'Probationary'].map((c) => ({ label: c, value: c }));

const fields = (lk: LookupMap): FieldDef[] => [
  { name: 'documentCode', label: 'Document Code', type: 'text', required: true, placeholder: 'e.g. AADHAAR', maxLength: 20 },
  { name: 'documentName', label: 'Document Name', type: 'text', required: true, placeholder: 'e.g. Aadhaar Card', maxLength: 100 },
  { name: 'category', label: 'Category', type: 'select', required: true, options: CATEGORIES },
  { name: 'departmentId', label: 'Applicable Department', type: 'select', options: lk.department, helpText: 'Leave blank for all' },
  { name: 'designationId', label: 'Applicable Designation', type: 'select', options: lk.designation, helpText: 'Leave blank for all' },
  { name: 'employmentType', label: 'Applicable Employment Type', type: 'select', options: EMPLOYMENT_TYPES },
  { name: 'allowedFileTypes', label: 'Allowed File Types', type: 'text', placeholder: 'pdf,jpg,png' },
  { name: 'maxFileSizeMb', label: 'Maximum File Size (MB)', type: 'number', min: 1, defaultValue: 5 },
  { name: 'mandatory', label: 'Mandatory', type: 'checkbox' },
  { name: 'verificationRequired', label: 'Verification required', type: 'checkbox', defaultValue: true },
  { name: 'multipleFiles', label: 'Multiple files allowed', type: 'checkbox' },
  { name: 'expiryRequired', label: 'Expiry date required', type: 'checkbox', helpText: 'e.g. passport, driving licence' },
  { name: 'description', label: 'Description', type: 'textarea' },
];

const columns = (lk: LookupMap): Column<MasterRow>[] => [
  { key: 'documentCode', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'documentName', label: 'Document' },
  { key: 'category', label: 'Category' },
  { key: 'departmentId', label: 'Department', render: (r) => (r.departmentId ? labelOf(lk.department, r.departmentId) : 'All') },
  { key: 'designationId', label: 'Designation', render: (r) => (r.designationId ? labelOf(lk.designation, r.designationId) : 'All') },
  { key: 'mandatory', label: 'Mandatory', render: (r) => yesNo(r.mandatory) },
  { key: 'verificationRequired', label: 'Verification', render: (r) => yesNo(r.verificationRequired) },
  { key: 'maxFileSizeMb', label: 'Max Size', render: (r) => `${r.maxFileSizeMb ?? 5} MB` },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="Document Types"
      subtitle="Documents required from candidates during recruitment, and how they are verified."
      noun="Document Type"
      autoCode="documentCode"
      apiPath="/api/masters/document-types"
      lookups={['department', 'designation']}
      fields={fields}
      columns={columns}
      defaults={{ verificationRequired: true, maxFileSizeMb: 5 }}
    />
  );
}
