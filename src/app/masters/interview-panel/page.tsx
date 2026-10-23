'use client';

import RecruitmentMasterPage, { labelOf, type LookupMap, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const fields = (lk: LookupMap): FieldDef[] => [
  { name: 'panelCode', label: 'Panel Code', type: 'text', required: true, placeholder: 'e.g. PNL-IT-TECH', maxLength: 20 },
  { name: 'departmentId', label: 'Department', type: 'select', options: lk.department, helpText: 'Leave blank for all' },
  { name: 'designationId', label: 'Designation', type: 'select', options: lk.designation, helpText: 'Leave blank for all' },
  { name: 'interviewLevelId', label: 'Interview Level', type: 'select', required: true, options: lk.interviewLevel },
  { name: 'interviewTypeId', label: 'Interview Type', type: 'select', required: true, options: lk.interviewType },
  { name: 'eligibleInterviewerId', label: 'Eligible Interviewer', type: 'select', required: true, options: lk.employee, typeToSearch: true },
];

const columns = (lk: LookupMap): Column<MasterRow>[] => [
  { key: 'panelCode', label: 'Panel Code', sortable: true, className: 'font-medium' },
  { key: 'departmentId', label: 'Department', render: (r) => (r.departmentId ? labelOf(lk.department, r.departmentId) : 'All') },
  { key: 'designationId', label: 'Designation', render: (r) => (r.designationId ? labelOf(lk.designation, r.designationId) : 'All') },
  { key: 'interviewLevelId', label: 'Level', render: (r) => labelOf(lk.interviewLevel, r.interviewLevelId) },
  { key: 'interviewTypeId', label: 'Type', render: (r) => labelOf(lk.interviewType, r.interviewTypeId) },
  { key: 'eligibleInterviewerId', label: 'Interviewer', render: (r) => labelOf(lk.employee, r.eligibleInterviewerId) },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      groupTabs="Interview Config"
      title="Interview Panel"
      subtitle="Which employees may interview for a department, designation and level."
      noun="Panel Member"
      autoCode="panelCode"
      apiPath="/api/masters/interview-panels"
      lookups={['department', 'designation', 'interviewLevel', 'interviewType', 'employee']}
      fields={fields}
      columns={columns}
    />
  );
}
