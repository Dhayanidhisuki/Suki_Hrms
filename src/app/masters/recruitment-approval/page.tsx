'use client';

import RecruitmentMasterPage, { labelOf, yesNo, type LookupMap, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const PROCESSES = [
  { label: 'Recruitment — Manpower Requisition', value: 'Recruitment' },
  { label: 'Selection', value: 'Selection' },
  { label: 'Offer', value: 'Offer' },
  { label: 'Override — interview result', value: 'Override' },
];
const APPROVER_TYPES = ['Employee', 'Role', 'Position'].map((p) => ({ label: p, value: p }));
const EMPLOYMENT_TYPES = ['Permanent', 'Contract', 'Trainee', 'Intern', 'Consultant', 'Probationary'].map((c) => ({ label: c, value: c }));

const fields = (lk: LookupMap): FieldDef[] => [
  { name: 'matrixCode', label: 'Matrix Code', type: 'text', required: true, placeholder: 'e.g. AM-SEL-01', maxLength: 20 },
  { name: 'process', label: 'Process', type: 'select', required: true, options: PROCESSES },
  { name: 'departmentId', label: 'Department', type: 'select', options: lk.department, helpText: 'Leave blank for all' },
  { name: 'designationId', label: 'Designation', type: 'select', options: lk.designation, helpText: 'Leave blank for all' },
  { name: 'employmentType', label: 'Employment Type', type: 'select', options: EMPLOYMENT_TYPES },
  { name: 'minSalary', label: 'Min Salary / CTC', type: 'number', min: 0 },
  { name: 'maxSalary', label: 'Max Salary / CTC', type: 'number', min: 0 },
  { name: 'approvalLevel', label: 'Approval Level', type: 'number', required: true, min: 1, defaultValue: 1 },
  { name: 'sequence', label: 'Sequence', type: 'number', required: true, min: 0, defaultValue: 1, helpText: 'Approval order' },
  { name: 'approverType', label: 'Approver Type', type: 'select', required: true, options: APPROVER_TYPES },
  { name: 'approverId', label: 'Approver', type: 'select', options: lk.employee, typeToSearch: true, helpText: 'Specific employee, when Approver Type is Employee' },
  { name: 'escalationDays', label: 'Escalation Days (SLA)', type: 'number', min: 1 },
  { name: 'mandatory', label: 'Mandatory', type: 'checkbox', defaultValue: true },
];

const money = (v: unknown) => (v == null ? '—' : Number(v).toLocaleString('en-IN'));

const columns = (lk: LookupMap): Column<MasterRow>[] => [
  { key: 'matrixCode', label: 'Matrix Code', sortable: true, className: 'font-medium' },
  { key: 'process', label: 'Process' },
  { key: 'departmentId', label: 'Department', render: (r) => (r.departmentId ? labelOf(lk.department, r.departmentId) : 'All') },
  { key: 'designationId', label: 'Designation', render: (r) => (r.designationId ? labelOf(lk.designation, r.designationId) : 'All') },
  { key: 'minSalary', label: 'Salary Range', render: (r) => `${money(r.minSalary)} – ${money(r.maxSalary)}` },
  { key: 'approvalLevel', label: 'Level' },
  { key: 'sequence', label: 'Seq' },
  { key: 'approverType', label: 'Approver', render: (r) => (r.approverId ? labelOf(lk.employee, r.approverId) : String(r.approverType ?? '—')) },
  { key: 'mandatory', label: 'Mandatory', render: (r) => yesNo(r.mandatory) },
  { key: 'escalationDays', label: 'SLA (days)', render: (r) => String(r.escalationDays ?? '—') },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="Recruitment Approval Matrix"
      subtitle="Who must approve recruitment, selection and offers, by department, designation and salary range."
      noun="Approval Rule"
      autoCode="matrixCode"
      apiPath="/api/masters/recruitment-approval-matrix"
      lookups={['department', 'designation', 'employee']}
      fields={fields}
      columns={columns}
      defaults={{ approvalLevel: 1, sequence: 1, mandatory: true }}
      validate={(v) => {
        if (v.minSalary !== '' && v.maxSalary !== '' && Number(v.minSalary) > Number(v.maxSalary)) {
          throw new Error('Min salary cannot exceed max salary.');
        }
        if (v.approverType === 'Employee' && !v.approverId) throw new Error('Choose the approver employee.');
      }}
    />
  );
}
