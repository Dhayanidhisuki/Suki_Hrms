/**
 * Masters > Employee > Levels. A level sits under a grade (migration
 * 000023), so the form offers the grade list and the table shows the grade.
 */

'use client';

import { useEffect, useState } from 'react';
import SimpleMasterPage from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import type { FieldOption } from '@/components/ui';
import { Layers, Users } from 'lucide-react';
import { useModuleStats } from '@/hooks/useModuleStats';

const FILTER_COLUMNS = [{ key: 'grade', label: 'Grades' }];

export default function LevelsPage() {
  const [gradeOptions, setGradeOptions] = useState<FieldOption[]>([]);
  const { stats } = useModuleStats('levels');

  useEffect(() => {
    fetch('/api/masters/grades?limit=500')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json) =>
        setGradeOptions(
          (json.data as Array<{ id: number; name: string; designation?: { name: string } | null }>).map((g) => ({
            label: g.designation?.name ? `${g.name} — ${g.designation.name}` : g.name,
            value: g.id,
          })),
        ),
      )
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Designation" />
      <SimpleMasterPage
        title="Levels"
        subtitle="Define organizational tier bands, reporting authority, and grade mapping structure."
        icon={<Layers />}
        statsModule="levels"
        extraStat={{
          label: 'Total Mapped Staff',
          value: (stats.custom?.currentHeadcount as number | undefined) ?? 0,
          icon: <Users />,
          subtitle: 'Active staff mapped to a tier band',
        }}
        apiPath="/api/masters/levels"
        mastersGroup="org"
        autoCode
        filterColumns={FILTER_COLUMNS}
        codeLabel="Level Code"
        nameLabel="Level Name"
        extraFields={[{ name: 'gradeId', label: 'Grade', type: 'select', required: true, options: gradeOptions }]}
        extraColumns={[
          { key: 'grade', label: 'Grade', render: (row) => (row.grade as { name: string } | null | undefined)?.name ?? '—' },
        ]}
        extraInitialValues={(row) => ({ gradeId: (row.gradeId as number | null | undefined) ?? undefined })}
        exportColumns={[
          { label: 'Level Code', value: (row) => row.code },
          { label: 'Level Name', value: (row) => row.name },
          { label: 'Grade', value: (row) => (row.grade as { name: string } | null | undefined)?.name ?? '' },
          { label: 'Status', value: (row) => (row.isActive ? 'Active' : 'Inactive') },
        ]}
      />
    </div>
  );
}
