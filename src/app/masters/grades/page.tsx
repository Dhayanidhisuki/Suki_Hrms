'use client';

import { useCallback, useEffect, useState } from 'react';
import SimpleMasterPage, { type MasterKpi, type SimpleMaster } from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import type { FieldOption } from '@/components/ui';
import { Award } from 'lucide-react';

function gradeKpis(rows: SimpleMaster[]): MasterKpi[] {
  const total = rows.length;
  const active = rows.filter((r) => r.isActive).length;
  const mappedRoles = new Set(rows.filter((r) => r.designationId != null).map((r) => r.designationId)).size;
  const unmapped = rows.filter((r) => r.designationId == null).length;
  return [
    { label: 'Total Grades', value: total, tone: 'default', icon: 'award' },
    { label: 'Active Bands', value: active, tone: 'success', icon: 'check' },
    { label: 'Mapped Roles', value: mappedRoles, tone: 'default', icon: 'department' },
    { label: 'Shortfall / Unset', value: unmapped, tone: unmapped > 0 ? 'warning' : 'default', icon: 'alert-circle' },
  ];
}

const FILTER_COLUMNS = [{ key: 'designation', label: 'Designations' }];

export default function GradesPage() {
  const [designationOptions, setDesignationOptions] = useState<FieldOption[]>([]);

  const loadDesignations = useCallback(async () => {
    try {
      const res = await fetch('/api/masters/designations?limit=500');
      if (!res.ok) return;
      const json = await res.json();
      setDesignationOptions((json.data as Array<{ id: number; name: string }>).map((d) => ({ label: d.name, value: d.id })));
    } catch {
      /* select simply stays empty */
    }
  }, []);

  useEffect(() => {
    void loadDesignations();
  }, [loadDesignations]);

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Designation" />
      <SimpleMasterPage
        title="Grades"
        subtitle="Manage compensation pay-grades, bands, and designation mappings."
        icon={<Award />}
        apiPath="/api/masters/grades"
        mastersGroup="org"
        autoCode
        nameLabel="Grade Name"
        kpis={gradeKpis}
        filterColumns={FILTER_COLUMNS}
        extraFields={[{ name: 'designationId', label: 'Designation', type: 'select', required: true, options: designationOptions }]}
        extraColumns={[
          {
            key: 'designation',
            label: 'Designation',
            render: (row) => (row.designation as { name: string } | null | undefined)?.name ?? '—',
          },
        ]}
        extraInitialValues={(row) => ({ designationId: (row.designationId as number | null | undefined) ?? undefined })}
        exportColumns={[
          { label: 'Code', value: (row) => row.code },
          { label: 'Grade Name', value: (row) => row.name },
          { label: 'Designation', value: (row) => (row.designation as { name: string } | null | undefined)?.name ?? '' },
          { label: 'Status', value: (row) => (row.isActive ? 'Active' : 'Inactive') },
        ]}
      />
    </div>
  );
}
