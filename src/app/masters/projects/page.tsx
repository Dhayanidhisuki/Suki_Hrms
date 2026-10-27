/**
 * Project master — customer projects (KUN "Final Project Wise General Costing"
 * sheet: Ametek, Amphenol, Circor…). Two things hang off a project:
 *   - Payroll > Project Allocations: month-wise % cost split for the Project
 *     Costing report (unchanged here);
 *   - "Assign" on a row: effective-dated employee assignments with a
 *     contribution %, batch name and from/to dates, mirrored on the employee
 *     profile's Projects tab.
 */

'use client';

import { useState } from 'react';
import SimpleMasterPage, { type SimpleMaster } from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import ProjectAssignmentsPanel, { type AssignableProject } from '@/components/masters/ProjectAssignmentsPanel';
import { Button, type FieldDef } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { useMastersPermissions } from '@/hooks/useMastersPermissions';

const detailFields: FieldDef[] = [
  { name: 'clientName', label: 'Client Name', type: 'text', placeholder: 'e.g. Lockheed Martin Corporation' },
];

const toAssignable = (row: SimpleMaster): AssignableProject => ({
  id: row.id,
  code: row.code,
  name: row.name,
  clientName: (row.clientName as string | null) ?? null,
});

export default function ProjectsPage() {
  const { masters } = useMastersPermissions();
  const canEdit = masters?.org === true;
  const [assignProject, setAssignProject] = useState<AssignableProject | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Organization" />
      <SimpleMasterPage
        title="Projects"
        apiPath="/api/masters/projects"
        mastersGroup="org"
        addLabel="Add Project"
        codeLabel="Project Code"
        autoCode
        detailFields={detailFields}
        refreshKey={refreshKey}
        extraColumns={[
          {
            key: 'clientName',
            label: 'Client',
            render: (row) => (row.clientName as string | null) ?? '—',
          },
          {
            key: 'assignedCount',
            label: 'Assigned',
            render: (row) => {
              const count = Number(row.assignedCount ?? 0);
              return (
                <div className="flex items-center gap-2">
                  <span
                    className="tabular-nums text-sm"
                    style={{ color: count > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }}
                    title="Employees assigned today or later"
                  >
                    {count} {count === 1 ? 'employee' : 'employees'}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    leftIcon={<Icon name="employee" />}
                    onClick={(e) => {
                      e.stopPropagation();
                      setAssignProject(toAssignable(row));
                    }}
                  >
                    {canEdit ? 'Assign' : 'View'}
                  </Button>
                </div>
              );
            },
          },
        ]}
        extraInitialValues={(row) => ({ clientName: (row.clientName as string | null) ?? '' })}
      />
      <ProjectAssignmentsPanel
        project={assignProject}
        canEdit={canEdit}
        onClose={() => setAssignProject(null)}
        onChanged={() => setRefreshKey((k) => k + 1)}
      />
    </div>
  );
}
