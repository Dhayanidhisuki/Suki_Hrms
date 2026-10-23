'use client';

import RecruitmentMasterPage, { labelOf, yesNo, type LookupMap, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const CATEGORIES = ['Technical', 'Functional', 'Behavioral', 'Communication', 'Leadership', 'Analytical', 'Domain Knowledge', 'Culture Fit', 'Problem Solving']
  .map((c) => ({ label: c, value: c }));
const SCORE_TYPES = [
  { label: '10 Point', value: '10' },
  { label: '5 Point', value: '5' },
  { label: 'Percentage', value: 'Percentage' },
];

const fields = (lk: LookupMap): FieldDef[] => [
  { name: 'criteriaCode', label: 'Criteria Code', type: 'text', required: true, placeholder: 'e.g. TECH-KN', maxLength: 20 },
  { name: 'criteriaName', label: 'Criteria Name', type: 'text', required: true, placeholder: 'e.g. Technical Knowledge', maxLength: 100 },
  { name: 'category', label: 'Category', type: 'select', required: true, options: CATEGORIES },
  { name: 'interviewTypeId', label: 'Interview Type', type: 'select', required: true, options: lk.interviewType },
  { name: 'interviewLevelId', label: 'Interview Level', type: 'select', options: lk.interviewLevel, helpText: 'Leave blank to apply to every level' },
  { name: 'departmentId', label: 'Applicable Department', type: 'select', options: lk.department, helpText: 'Leave blank for all' },
  { name: 'designationId', label: 'Applicable Designation', type: 'select', options: lk.designation, helpText: 'Leave blank for all' },
  { name: 'scoreType', label: 'Score Type', type: 'select', options: SCORE_TYPES, defaultValue: '10' },
  { name: 'minScore', label: 'Minimum Score', type: 'number', min: 0 },
  { name: 'maxScore', label: 'Maximum Score', type: 'number', min: 0 },
  { name: 'weightage', label: 'Weightage (%)', type: 'number', min: 0, max: 100 },
  { name: 'mandatory', label: 'Mandatory', type: 'checkbox', defaultValue: true },
  { name: 'remarksRequired', label: 'Remarks required', type: 'checkbox' },
  { name: 'description', label: 'Description', type: 'textarea' },
];

const columns = (lk: LookupMap): Column<MasterRow>[] => [
  { key: 'criteriaCode', label: 'Code', sortable: true, className: 'font-medium' },
  { key: 'criteriaName', label: 'Criteria' },
  { key: 'category', label: 'Category' },
  { key: 'interviewTypeId', label: 'Interview Type', render: (r) => labelOf(lk.interviewType, r.interviewTypeId) },
  { key: 'departmentId', label: 'Department', render: (r) => (r.departmentId ? labelOf(lk.department, r.departmentId) : 'All') },
  { key: 'designationId', label: 'Designation', render: (r) => (r.designationId ? labelOf(lk.designation, r.designationId) : 'All') },
  { key: 'maxScore', label: 'Max' },
  { key: 'weightage', label: 'Weight', render: (r) => `${r.weightage ?? 0}%` },
  { key: 'mandatory', label: 'Mandatory', render: (r) => yesNo(r.mandatory) },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      groupTabs="Interview Config"
      title="Interview Criteria"
      subtitle="What is evaluated in each interview — different designations can use different criteria."
      noun="Criteria"
      autoCode="criteriaCode"
      apiPath="/api/masters/interview-criteria"
      lookups={['interviewType', 'interviewLevel', 'department', 'designation']}
      fields={fields}
      columns={columns}
      defaults={{ scoreType: '10', mandatory: true, minScore: 0, maxScore: 10 }}
      validate={(v) => {
        if (v.minScore !== '' && v.maxScore !== '' && Number(v.minScore) > Number(v.maxScore)) {
          throw new Error('Minimum score cannot exceed maximum score.');
        }
      }}
    />
  );
}
