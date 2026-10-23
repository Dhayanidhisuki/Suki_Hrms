'use client';

import RecruitmentMasterPage, { labelOf, yesNo, type LookupMap, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const fields = (lk: LookupMap): FieldDef[] => [
  { name: 'matrixCode', label: 'Matrix Code', type: 'text', maxLength: 20 },
  { name: 'departmentId', label: 'Department', type: 'select', options: lk.department, helpText: 'Leave blank for all' },
  { name: 'designationLevelId', label: 'Designation Level', type: 'select', required: true, options: lk.designationLevel },
  { name: 'approvalLevel', label: 'Approval Level', type: 'number', required: true, min: 1, defaultValue: 1 },
  { name: 'sequence', label: 'Sequence', type: 'number', required: true, min: 0, defaultValue: 1, helpText: 'Approval order' },
  { name: 'approverId', label: 'Approver', type: 'select', required: true, options: lk.employee, typeToSearch: true },
  { name: 'approverRole', label: 'Approver Role', type: 'text', maxLength: 100, placeholder: 'e.g. HR Manager' },
  { name: 'escalationDays', label: 'Escalation Days (SLA)', type: 'number', min: 1 },
  { name: 'mandatory', label: 'Mandatory', type: 'checkbox', defaultValue: true },
];

const columns = (lk: LookupMap): Column<MasterRow>[] => [
  { key: 'matrixCode', label: 'Matrix Code', sortable: true, className: 'font-medium' },
  { key: 'departmentId', label: 'Department', render: (r) => (r.departmentId ? labelOf(lk.department, r.departmentId) : 'All') },
  { key: 'designationLevelId', label: 'Designation Level', render: (r) => labelOf(lk.designationLevel, r.designationLevelId) },
  { key: 'approvalLevel', label: 'Level' },
  { key: 'sequence', label: 'Seq' },
  { key: 'approverId', label: 'Approver', render: (r) => labelOf(lk.employee, r.approverId) },
  { key: 'mandatory', label: 'Mandatory', render: (r) => yesNo(r.mandatory) },
  { key: 'escalationDays', label: 'SLA (days)', render: (r) => String(r.escalationDays ?? '—') },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      title="Joining Approval Matrix"
      subtitle="Who approves a candidate's joining, by department and designation level."
      noun="Approval Rule"
      autoCode="matrixCode"
      apiPath="/api/masters/joining-approval-matrix"
      lookups={['department', 'designationLevel', 'employee']}
      fields={fields}
      columns={columns}
      defaults={{ approvalLevel: 1, sequence: 1, mandatory: true }}
    />
  );
}
