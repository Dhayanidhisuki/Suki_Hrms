'use client';

import RecruitmentMasterPage, { yesNo, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const FREQUENCIES = ['Monthly', 'Weekly', 'One-time'].map((f) => ({ label: f, value: f }));
const day = (v: unknown) => (v ? String(v).slice(0, 10) : '—');

const fields = (): FieldDef[] => [
  { name: 'policyCode', label: 'Policy Code', type: 'text', maxLength: 20 },
  { name: 'policyName', label: 'Policy Name', type: 'text', required: true, placeholder: 'e.g. Summer internship 2026', maxLength: 100 },
  { name: 'stipendApplicable', label: 'Stipend applicable', type: 'checkbox' },
  { name: 'defaultStipendAmount', label: 'Default Stipend Amount', type: 'number', min: 0 },
  { name: 'stipendFrequency', label: 'Stipend Frequency', type: 'select', options: FREQUENCIES },
  { name: 'allowancesApplicable', label: 'Allowances applicable', type: 'checkbox' },
  { name: 'effectiveFrom', label: 'Effective From', type: 'date' },
  { name: 'effectiveTo', label: 'Effective To', type: 'date', helpText: 'Leave blank for open-ended' },
];

const columns = (): Column<MasterRow>[] => [
  { key: 'policyCode', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'policyName', label: 'Policy' },
  { key: 'stipendApplicable', label: 'Stipend', render: (r) => yesNo(r.stipendApplicable) },
  { key: 'defaultStipendAmount', label: 'Amount', render: (r) => (r.defaultStipendAmount == null ? '—' : Number(r.defaultStipendAmount).toLocaleString('en-IN')) },
  { key: 'stipendFrequency', label: 'Frequency', render: (r) => String(r.stipendFrequency ?? '—') },
  { key: 'effectiveFrom', label: 'Effective From', render: (r) => day(r.effectiveFrom) },
  { key: 'effectiveTo', label: 'Effective To', render: (r) => day(r.effectiveTo) },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="Internship Policies"
      subtitle="Stipend and allowance rules applied to interns."
      noun="Internship Policy"
      autoCode="policyCode"
      apiPath="/api/masters/internship-policies"
      fields={fields}
      columns={columns}
      dateFields={['effectiveFrom', 'effectiveTo']}
      validate={(v) => {
        if (v.effectiveFrom && v.effectiveTo && String(v.effectiveTo) < String(v.effectiveFrom)) {
          throw new Error('Effective To cannot be before Effective From.');
        }
      }}
    />
  );
}
