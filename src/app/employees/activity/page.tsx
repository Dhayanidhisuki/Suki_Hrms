/**
 * Employee Activity — read-only chronological timeline across all employees.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { usePageSize } from '@/hooks/usePageSize';
import Link from 'next/link';
import { DataTable, PageHeader, SearchableSelect, SectionCard, useToast, type Column } from '@/components/ui';
import { displayName } from '@/lib/displayName';
import { empId } from '@/lib/employeeId';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';

interface ActivityItem {
  id: number;
  activityType: string;
  activityAt: string;
  module: string;
  oldValue: string | null;
  newValue: string | null;
  remarks: string | null;
  source: string | null;
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string };
}

interface ApiResponse {
  data: ActivityItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
  filterOptions: { modules: string[]; activityTypes: string[] };
}

export default function EmployeeActivityPage() {
  const toast = useToast();
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = usePersistedState('search', '');
  const [page, setPage] = useState(1);
  const pager = usePageSize(20);
  const [pagination, setPagination] = useState({ page: 1, limit: pager.limit, total: 0, totalPages: 0 });
  const [moduleFilter, setModuleFilter] = usePersistedState('moduleFilter', '');
  const [activityTypeFilter, setActivityTypeFilter] = usePersistedState('activityTypeFilter', '');
  const [filterOptions, setFilterOptions] = useState<{ modules: string[]; activityTypes: string[] }>({ modules: [], activityTypes: [] });

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pager.limit),
        ...(search ? { search } : {}),
        ...(moduleFilter ? { module: moduleFilter } : {}),
        ...(activityTypeFilter ? { activityType: activityTypeFilter } : {}),
      });
      const res = await fetch(`/api/employees/activity?${params}`);
      if (!res.ok) throw new Error('Failed to fetch activity');
      const json: ApiResponse = await res.json();
      setItems(json.data);
      setPagination(json.pagination);
      setFilterOptions(json.filterOptions);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [page, pager.limit, search, moduleFilter, activityTypeFilter, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const columns: Column<ActivityItem>[] = [
    {
      key: 'activityAt',
      label: 'Date/Time',
      className: 'whitespace-nowrap',
      render: (row) => new Date(row.activityAt).toLocaleString(),
    },
    {
      key: 'employee',
      label: 'Employee',
      render: (row) => (
        <Link href={`/employees/${row.employee.id}`} className="font-medium hover:underline" style={{ color: 'var(--primary)' }}>
          {displayName(row.employee)} ({empId(row.employee)})
        </Link>
      ),
    },
    { key: 'module', label: 'Module' },
    { key: 'activityType', label: 'Activity Type' },
    { key: 'remarks', label: 'Remarks', render: (row) => row.remarks ?? '—' },
    { key: 'source', label: 'Source', render: (row) => row.source ?? '—' },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Employees · Profile"
        title="Employee Activity"
        description="Read-only chronological timeline of changes across all employees."
      />

      <SectionCard title="Activity" count={loading ? undefined : pagination.total} flush>
        <DataTable
          variant="card"
          columns={columns}
          data={items}
          pagination={pagination}
          loading={loading}
          searchValue={search}
          searchPlaceholder="Search by employee code or name..."
          onSearchChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          filters={
            <>
              <div className="min-w-[160px]">
                <SearchableSelect
                  value={moduleFilter}
                  options={filterOptions.modules.map((m) => ({ label: m, value: m }))}
                  placeholder="Module"
                  onChange={(v) => {
                    setModuleFilter(String(v));
                    setPage(1);
                  }}
                />
              </div>
              <div className="min-w-[160px]">
                <SearchableSelect
                  value={activityTypeFilter}
                  options={filterOptions.activityTypes.map((t) => ({ label: t, value: t }))}
                  placeholder="Activity Type"
                  onChange={(v) => {
                    setActivityTypeFilter(String(v));
                    setPage(1);
                  }}
                />
              </div>
              {(search !== '' || moduleFilter !== '' || activityTypeFilter !== '') && (
                <ResetFiltersButton count={[(search !== ''), (moduleFilter !== ''), (activityTypeFilter !== '')].filter(Boolean).length} onClick={() => { setSearch(''); setModuleFilter(''); setActivityTypeFilter(''); setPage(1); }} />
              )}
            </>
          }
          onPageChange={setPage}
          pageSize={pager.pageSize}
          onPageSizeChange={(n) => {
            pager.setPageSize(n);
            setPage(1);
          }}
          emptyMessage="No activity recorded yet."
        />
      </SectionCard>
    </div>
  );
}
