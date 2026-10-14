/**
 * Unit Master — doubles as Branch/Site/Plant/Work Location, scoped to a Company.
 * Pattern B: simple master + FK (companyId). Code is server-generated per
 * company ("<CompanyCode>-001"...) — no field on Add; shown disabled on Edit.
 */

'use client';

import { useEffect, useState } from 'react';
import SimpleMasterPage, { type SimpleMaster } from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import type { Column, FieldDef, FieldOption } from '@/components/ui';
import { useModuleStats } from '@/hooks/useModuleStats';
import { Factory, ShieldCheck } from 'lucide-react';

const extraColumns: Column<SimpleMaster>[] = [
  { key: 'company', label: 'Company', render: (row) => (row.company as { name: string } | null | undefined)?.name ?? '—' },
  { key: 'gstNumber', label: 'GST No.', render: (row) => (row.gstNumber as string | null) ?? '—' },
  { key: 'address', label: 'Address', render: (row) => (row.address as string | null) ?? '—' },
];

const FILTER_COLUMNS = [{ key: 'company', label: 'Companies' }];

export default function UnitsPage() {
  const [companyOptions, setCompanyOptions] = useState<FieldOption[]>([]);
  const { stats } = useModuleStats('units');

  useEffect(() => {
    let alive = true;
    fetch('/api/masters/companies?limit=100')
      .then((r) => r.json())
      .then((json: { data: { id: number; name: string }[] }) => {
        if (alive) setCompanyOptions(json.data.map((c) => ({ label: c.name, value: c.id })));
      })
      .catch(() => {
        // Optional lookup — the form still opens, the picker is just empty.
      });
    return () => {
      alive = false;
    };
  }, []);

  const detailFields: FieldDef[] = [
    { name: 'companyId', label: 'Company', type: 'select', required: true, options: companyOptions },
    { name: 'gstNumber', label: 'GST No.', type: 'text', placeholder: 'e.g. 29ABCDE1234F1Z5' },
    { name: 'address', label: 'Address', type: 'textarea', placeholder: 'Optional' },
  ];

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Organization" />
      <SimpleMasterPage
        title="Units"
        subtitle="Manage corporate offices, registered establishments, manufacturing units, and plants."
        apiPath="/api/masters/units"
        mastersGroup="org"
        statsModule="units"
        icon={<Factory />}
        extraStat={{
          label: 'GSTIN Compliance',
          value: `${stats.custom?.gstinCompliancePct ?? 0}%`,
          icon: <ShieldCheck />,
          subtitle: `${stats.custom?.withGstin ?? 0} of ${stats.active ?? 0} active units carry a GSTIN`,
        }}
        autoCode
        namePlaceholder="e.g. Chennai Plant"
        detailFields={detailFields}
        extraColumns={extraColumns}
        filterColumns={FILTER_COLUMNS}
        extraInitialValues={(row) => ({
          companyId: row.companyId as number,
          gstNumber: (row.gstNumber as string | null) ?? '',
          address: (row.address as string | null) ?? '',
        })}
        transformPayload={(p) => ({ ...p, address: p.address || null, gstNumber: p.gstNumber || null })}
      />
    </div>
  );
}
