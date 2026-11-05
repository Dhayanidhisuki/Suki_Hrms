'use client';

import { useCallback, useEffect, useState } from 'react';
import SimpleMasterPage, { type MasterKpi, type SimpleMaster } from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import type { FieldOption } from '@/components/ui';
import { Award } from 'lucide-react';

type GradeDesignationMapping = { designation: { id: number; name: string } };

function mappedDesignations(row: SimpleMaster): { id: number; name: string }[] {
  const mappings = row.designationMappings as GradeDesignationMapping[] | undefined;
  if (mappings && mappings.length > 0) return mappings.map((m) => m.designation);
  const single = row.designation as { id: number; name: string } | null | undefined;
  return single ? [single] : [];
}

function gradeKpis(rows: SimpleMaster[]): MasterKpi[] {
  const total = rows.length;
  const active = rows.filter((r) => r.isActive).length;
  const mappedRoles = new Set(rows.flatMap((r) => mappedDesignations(r).map((d) => d.id))).size;
  const unmapped = rows.filter((r) => mappedDesignations(r).length === 0).length;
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
        codeRequired={false}
        codePlaceholder="e.g. G7 — leave blank to auto-generate"
        nameLabel="Grade Name"
        kpis={gradeKpis}
        filterColumns={FILTER_COLUMNS}
        extraFields={[{ name: 'designationIds', label: 'Designations', type: 'multiselect', required: true, options: designationOptions }]}
        extraColumns={[
          {
            key: 'designation',
            label: 'Designations',
            render: (row) => {
              const names = mappedDesignations(row).map((d) => d.name);
              return names.length > 0 ? names.join(' · ') : '—';
            },
          },
        ]}
        extraInitialValues={(row) => ({ designationIds: mappedDesignations(row).map((d) => String(d.id)) })}
        transformPayload={(values) => ({
          ...values,
          designationIds: ((values.designationIds as unknown as string[] | undefined) ?? []).map(Number),
        })}
        exportColumns={[
          { label: 'Code', value: (row) => row.code },
          { label: 'Grade Name', value: (row) => row.name },
          { label: 'Designations', value: (row) => mappedDesignations(row).map((d) => d.name).join(' · ') },
          { label: 'Status', value: (row) => (row.isActive ? 'Active' : 'Inactive') },
        ]}
      />
    </div>
  );
}
