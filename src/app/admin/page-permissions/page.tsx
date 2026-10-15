/**
 * Administration > Page Permissions — read-only directory of which
 * permission codes guard which surface, grouped by the Permission.page /
 * module the catalog already carries. Grants are managed per-role on
 * Administration > Roles; permissions themselves are seed-defined.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { StatusBadge, DataTable, PageHeader, SectionCard, Spinner, useToast, type Column } from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface Permission {
  id: number;
  code: string;
  module: string;
  submodule: string | null;
  page: string | null;
  action: string;
  description: string | null;
}

interface PageGroup {
  id: string;
  module: string;
  page: string;
  codes: { code: string; action: string; description: string | null }[];
}

const GROUP_FILTERS: FilterDef<PageGroup>[] = [
  { key: 'module', label: 'Modules', get: (g) => g.module },
];

export default function PagePermissionsPage() {
  const toast = useToast();
  const [records, setRecords] = useState<Permission[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/permissions');
      if (!res.ok) throw new Error('Failed to fetch permissions');
      setRecords(await res.json());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const groups = useMemo<PageGroup[]>(() => {
    const map = new Map<string, PageGroup>();
    for (const p of records) {
      const page = p.page ?? p.submodule ?? 'general';
      const key = `${p.module}/${page}`;
      const g = map.get(key) ?? { id: key, module: p.module, page, codes: [] };
      g.codes.push({ code: p.code, action: p.action, description: p.description });
      map.set(key, g);
    }
    return [...map.values()].sort((a, b) => a.id.localeCompare(b.id));
  }, [records]);

  const f = useTableFilters(groups, GROUP_FILTERS);

  const columns: Column<PageGroup>[] = useMemo(() => [
    { key: 'module', label: 'Module', render: (g) => <StatusBadge tone="info">{g.module}</StatusBadge>, sortable: true },
    { key: 'page', label: 'Page / Surface', render: (g) => <span className="font-medium">{g.page}</span>, sortable: true },
    {
      key: 'codes', label: 'Permission Codes',
      render: (g) => (
        <div className="flex flex-wrap gap-1">
          {g.codes.map((c) => (
            <span key={c.code} className="rounded px-1.5 py-0.5 font-mono text-[11px]" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }} title={c.description ?? c.action}>
              {c.code}
            </span>
          ))}
        </div>
      ),
    },
    { key: 'count', label: 'Codes', numeric: true, numericValue: (g) => g.codes.length },
  ], []);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Page Permissions"
        description="Which permission codes guard which page or API surface. Grant codes to roles on the Roles page."
      />

      <SectionCard
        title="Permission Directory"
        actions={
          <Link href="/admin/roles" className="text-sm font-medium" style={{ color: 'var(--primary)' }}>
            Manage grants on Roles →
          </Link>
        }
      >
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <DataTable columns={columns} data={f.filtered} filters={f.controls} emptyMessage="No permissions registered." />
        )}
      </SectionCard>
    </div>
  );
}
