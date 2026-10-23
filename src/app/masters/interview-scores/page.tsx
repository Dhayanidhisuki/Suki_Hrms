'use client';

import RecruitmentMasterPage, { labelOf, type LookupMap, type MasterRow } from '@/components/recruitment/RecruitmentMasterPage';
import type { Column, FieldDef } from '@/components/ui';

const RATING_SCALES = [
  { label: '10 Point', value: '10' },
  { label: '5 Point', value: '5' },
  { label: 'Percentage (0–100)', value: 'Percentage' },
];

const fields = (lk: LookupMap): FieldDef[] => [
  { name: 'configCode', label: 'Score Configuration Code', type: 'text', required: true, placeholder: 'e.g. SC-DEV-L2-01', maxLength: 20 },
  { name: 'departmentId', label: 'Department', type: 'select', options: lk.department, helpText: 'Leave blank for all' },
  { name: 'designationId', label: 'Designation', type: 'select', options: lk.designation, helpText: 'Leave blank for all' },
  { name: 'interviewLevelId', label: 'Interview Level', type: 'select', required: true, options: lk.interviewLevel },
  { name: 'interviewTypeId', label: 'Interview Type', type: 'select', required: true, options: lk.interviewType },
  { name: 'criteriaId', label: 'Criteria', type: 'select', required: true, options: lk.interviewCriteria },
  { name: 'minScore', label: 'Minimum Score', type: 'number', min: 0 },
  { name: 'maxScore', label: 'Maximum Score', type: 'number', min: 0 },
  { name: 'weightage', label: 'Weightage (%)', type: 'number', min: 0, max: 100 },
  { name: 'passingScore', label: 'Passing Score (%)', type: 'number', min: 0, max: 100 },
  { name: 'ratingScale', label: 'Rating Scale', type: 'select', options: RATING_SCALES, defaultValue: '10' },
];

const columns = (lk: LookupMap): Column<MasterRow>[] => [
  { key: 'configCode', label: 'Config Code', sortable: true, className: 'font-medium' },
  { key: 'interviewLevelId', label: 'Level', render: (r) => labelOf(lk.interviewLevel, r.interviewLevelId) },
  { key: 'criteriaId', label: 'Criteria', render: (r) => labelOf(lk.interviewCriteria, r.criteriaId) },
  { key: 'departmentId', label: 'Department', render: (r) => (r.departmentId ? labelOf(lk.department, r.departmentId) : 'All') },
  { key: 'designationId', label: 'Designation', render: (r) => (r.designationId ? labelOf(lk.designation, r.designationId) : 'All') },
  { key: 'maxScore', label: 'Max' },
  { key: 'weightage', label: 'Weight', render: (r) => `${r.weightage ?? 0}%` },
  { key: 'passingScore', label: 'Pass', render: (r) => `${r.passingScore ?? 0}%` },
  { key: 'ratingScale', label: 'Scale' },
];

export default function Page() {
  return (
    <RecruitmentMasterPage
      groupTabs="Interview Config"
      title="Score & Weightage"
      subtitle="How interview scores are calculated: weighted criteria, passing score and rating scale. The weightages of one level's criteria should add up to 100%."
      noun="Score Configuration"
      autoCode="configCode"
      apiPath="/api/masters/interview-score-configs"
      lookups={['department', 'designation', 'interviewLevel', 'interviewType', 'interviewCriteria']}
      fields={fields}
      columns={columns}
      defaults={{ ratingScale: '10', minScore: 0, maxScore: 10, passingScore: 70 }}
      hardDelete
      validate={(v) => {
        if (v.minScore !== '' && v.maxScore !== '' && Number(v.minScore) > Number(v.maxScore)) {
          throw new Error('Minimum score cannot exceed maximum score.');
        }
      }}
    />
  );
}
