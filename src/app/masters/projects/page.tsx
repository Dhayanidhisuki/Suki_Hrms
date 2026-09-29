/**
 * Project master — customer projects employee salary cost is allocated to in
 * the Project Costing report (KUN "Final Project Wise General Costing" sheet:
 * Ametek, Amphenol, Circor…). Allocations are entered under
 * Payroll > Project Allocations.
 */

'use client';

import SimpleMasterPage from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import type { FieldDef } from '@/components/ui';

const extraFields: FieldDef[] = [
  { name: 'clientName', label: 'Client Name', type: 'text', placeholder: 'e.g. Lockheed Martin Corporation' },
];

export default function ProjectsPage() {
  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Organization" />
      <SimpleMasterPage
        title="Projects"
        apiPath="/api/masters/projects"
        mastersGroup="org"
        addLabel="Add Project"
        codeLabel="Project Code"
        extraFields={extraFields}
        extraColumns={[
          {
            key: 'clientName',
            label: 'Client',
            render: (row) => (row.clientName as string | null) ?? '—',
          },
        ]}
        extraInitialValues={(row) => ({ clientName: (row.clientName as string | null) ?? '' })}
      />
    </div>
  );
}
