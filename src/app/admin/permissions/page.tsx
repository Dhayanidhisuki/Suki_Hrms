/**
 * Permissions catalog — read-only view.
 * Permissions are defined by the seed script (POST /api/auth/seed), not
 * created or edited through the UI, so this page has no Add/Edit/Delete.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { DataTable, PageHeader, useToast, type Column } from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

interface Permission {
  id: number;
  code: string;
  module: string;
  submodule: string | null;
  page: string | null;
  action: string;
  description: string | null;
  isActive: boolean;
}

const PERMISSION_FILTERS: FilterDef<Permission>[] = [
  { key: 'module', label: 'Modules', get: (r) => r.module },
  { key: 'submodule', label: 'Submodules', get: (r) => r.submodule, width: 'w-48' },
  { key: 'action', label: 'Actions', get: (r) => r.action },
];

export default function PermissionsPage() {
  const toast = useToast();
  const [records, setRecords] = useState<Permission[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/permissions');
      if (!res.ok) throw new Error('Failed to fetch');
      const json: Permission[] = await res.json();
      setRecords(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filtered = search
    ? records.filter((r) =>
        [r.code, r.module, r.submodule ?? '', r.page ?? '', r.action, r.description ?? '']
          .join(' ')
          .toLowerCase()
          .includes(search.toLowerCase())
      )
    : records;

  const f = useTableFilters(filtered, PERMISSION_FILTERS);

  const columns: Column<Permission>[] = [
    { key: 'module', label: 'Module', sortable: true, className: 'font-medium' },
    { key: 'submodule', label: 'Submodule', render: (row) => row.submodule ?? '—' },
    { key: 'page', label: 'Page', render: (row) => row.page ?? '—' },
    { key: 'action', label: 'Action' },
    { key: 'code', label: 'Code', className: 'font-mono text-xs' },
    { key: 'description', label: 'Description', render: (row) => row.description ?? '—' },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Admin"
        title="Permissions"
        description="The permission catalog is defined by the seed script and cannot be edited here. Assign permissions to roles from the Roles page."
      />

      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        filters={f.controls}
        loading={loading}
        searchValue={search}
        searchPlaceholder="Search permissions..."
        onSearchChange={setSearch}
        emptyMessage="No permissions found."
      />
    </div>
  );
}
