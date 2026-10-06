'use client';

import SimpleMasterPage, { type MasterKpi, type SimpleMaster } from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import HeadcountCell from '@/components/masters/HeadcountCell';
import { Briefcase } from 'lucide-react';

function designationKpis(rows: SimpleMaster[]): MasterKpi[] {
  let totalSanctioned = 0;
  let activeFilled = 0;
  let deficit = 0;
  let overAllocated = 0;
  for (const row of rows) {
    const sanctioned = row.sanctionedHeadcount as number | null;
    const current = (row.currentHeadcount as number | undefined) ?? 0;
    activeFilled += current;
    if (sanctioned == null) continue;
    totalSanctioned += sanctioned;
    const shortBy = sanctioned - current;
    if (shortBy > 0) deficit += shortBy;
    else if (shortBy < 0) overAllocated += 1;
  }
  return [
    { label: 'Total Sanctioned', value: totalSanctioned, tone: 'default', icon: 'employee' },
    { label: 'Active Filled', value: activeFilled, tone: 'success', icon: 'check' },
    { label: 'Staffing Deficit', value: deficit, suffix: 'short', tone: deficit > 0 ? 'warning' : 'default', icon: 'alert-circle' },
    { label: 'Over-allocated', value: overAllocated, suffix: overAllocated === 1 ? 'role' : 'roles', tone: overAllocated > 0 ? 'danger' : 'default', icon: 'alert-circle' },
  ];
}

export default function DesignationsPage() {
  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Designation" />
      <SimpleMasterPage
      title="Designations"
      subtitle="Configure company-wide job titles, sanctioned headcount, and role descriptions."
      icon={<Briefcase />}
      apiPath="/api/masters/designations"
      mastersGroup="org"
      autoCode
      kpis={designationKpis}
      extraFields={[
        { name: 'qualification', label: 'Qualification', type: 'text', placeholder: 'e.g. B.E / B.Tech' },
        { name: 'experienceYears', label: 'Experience (years)', type: 'number', min: 0, max: 60, step: '0.5', placeholder: 'e.g. 2' },
        { name: 'budget', label: 'Budget', type: 'number', min: 0, placeholder: 'Monthly budget for this designation' },
        { name: 'sanctionedHeadcount', label: 'Sanctioned Headcount', type: 'number', min: 0, placeholder: 'e.g. 5' },
      ]}
      extraColumns={[
        {
          key: 'headcount',
          label: 'Headcount (Current / Sanctioned)',
          render: (row) => {
            const { sanctionedHeadcount: sanctioned, currentHeadcount: current } = row as unknown as { sanctionedHeadcount: number | null; currentHeadcount: number };
            return <HeadcountCell current={current} sanctioned={sanctioned} />;
          },
        },
        {
          key: 'jobDescription',
          label: 'JD',
          render: (row) =>
            (row.jobDescription as string | null | undefined) ? (
              <span className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)' }}>
                Set
              </span>
            ) : (
              <span style={{ color: 'var(--text-muted)' }}>—</span>
            ),
        },
      ]}
      extraInitialValues={(row) => ({
        qualification: (row.qualification as string | null | undefined) ?? '',
        experienceYears: (row.experienceYears as number | null | undefined) ?? '',
        budget: (row.budget as number | null | undefined) ?? '',
        sanctionedHeadcount: (row.sanctionedHeadcount as number | null | undefined) ?? '',
      })}
      exportColumns={[
        { label: 'Code', value: (row) => row.code },
        { label: 'Name', value: (row) => row.name },
        { label: 'Current Headcount', value: (row) => (row.currentHeadcount as number | undefined) ?? 0 },
        { label: 'Sanctioned Headcount', value: (row) => (row.sanctionedHeadcount as number | null | undefined) ?? '' },
        { label: 'Status', value: (row) => (row.isActive ? 'Active' : 'Inactive') },
      ]}
      />
    </div>
  );
}
