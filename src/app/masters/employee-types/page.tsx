'use client';

import SimpleMasterPage from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { Users2, BarChart3 } from 'lucide-react';
import { useModuleStats } from '@/hooks/useModuleStats';

export default function EmployeeTypesPage() {
  const { stats } = useModuleStats('employee-types');

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Employee" />
      <SimpleMasterPage
        title="Employee Types"
        subtitle="Manage workplace classification schemes, probation rules, overtime eligibility, and statutory assignments."
        apiPath="/api/masters/employee-types"
        mastersGroup="org"
        statsModule="employee-types"
        icon={<Users2 />}
        extraStat={{
          label: 'Mapped Workforce',
          value: (stats.custom?.currentHeadcount as number | undefined) ?? 0,
          icon: <BarChart3 />,
          subtitle: 'Active staff currently classified',
        }}
        autoCode
      />
    </div>
  );
}
