/**
 * Payroll Overview → Processing Status (was /dashboard/payroll-processing-status)
 *
 * Status of every payroll run in the selected year, with KPI summary and a
 * table of runs by period.
 */

'use client';

import { chartDrill } from '@/components/dashboard/drill/DrillDialog';
import { HideableKpiCard } from '@/components/dashboard/hide/Hideable';
import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { KPIGrid, DataTable, Spinner, StatusBadge, StatusFilterTabs, statusTone, useToast } from '@/components/ui';
import type { Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { FilterScopeNote } from '@/components/dashboard/filters/DashboardFilterBar';
import { ALL_FILTERS, orgQuery } from '@/components/dashboard/filters/useDashboardFilters';
import type { DashboardSectionProps } from '@/components/dashboard/filters/DashboardSectionsPage';

interface PayrollRunRow {
  id: number;
  year: number;
  month: number;
  status: string;
  _count: { lines: number };
  holdCount?: number;
}

const STATUS_ORDER = ['DRAFT', 'CALCULATED', 'VALIDATED', 'SUBMITTED', 'APPROVED', 'LOCKED', 'POSTED'];
const getRunStatus = (r: PayrollRunRow) => r.status;
const RUN_FILTERS: FilterDef<PayrollRunRow>[] = [
  { key: 'month', label: 'Months', width: 'w-40', get: (r) => r.month, format: (v) => new Date(2000, Number(v) - 1, 1).toLocaleString('default', { month: 'long' }) },
];
const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

export function ProcessingStatusSection({ filters }: DashboardSectionProps) {
  const toast = useToast();
  const [allRuns, setAllRuns] = useState<PayrollRunRow[]>([]);
  const [loading, setLoading] = useState(true);
  const oq = orgQuery(filters);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Every run, so the status tiles below add up to the table.
      // Org filters narrow each run's employee / hold counts server-side.
      const res = await fetch(`/api/payroll/runs${oq ? `?${oq}` : ''}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setAllRuns(json.data ?? []);
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Error'); }
    finally { setLoading(false); }
  }, [toast, oq]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Global Date: the year always scopes the runs; a picked month narrows to it.
  const runs = useMemo(
    () => allRuns.filter((r) => r.year === filters.year && (filters.month === null || r.month === filters.month)),
    [allRuns, filters.year, filters.month],
  );
  const tabs = useStatusTabs(runs, getRunStatus, { statuses: STATUS_ORDER });
  const f = useTableFilters(tabs.filtered, RUN_FILTERS);

  // One tile per run status that actually occurs, in workflow order (any
  // unexpected status is appended), so the tiles always sum to Total Runs.
  const counts = new Map<string, number>();
  for (const r of runs) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
  const statusTiles = [
    ...STATUS_ORDER.filter((s) => counts.has(s)),
    ...Array.from(counts.keys()).filter((s) => !STATUS_ORDER.includes(s)).sort(),
  ].map((s) => ({ status: s, count: counts.get(s) ?? 0 }));

  const runDrill = chartDrill('', tabs.filtered.map((r) => ({ period: `${new Date(2000, r.month - 1, 1).toLocaleString('default', { month: 'long' })} ${r.year}`, status: r.status, employees: r._count.lines, onHold: r.holdCount ?? 0 })), [{ key: 'period', label: 'Period' }, { key: 'status', label: 'Status' }, { key: 'employees', label: 'Employees', align: 'right' }, { key: 'onHold', label: 'On Hold', align: 'right' }], { fullPageHref: '/payroll/processing/salary', fullPageLabel: 'Open Payroll Processing' });

  const columns: Column<PayrollRunRow>[] = [
    { key: 'year', label: 'Year', sortable: true },
    { key: 'month', label: 'Month', render: (r) => new Date(2000, r.month - 1, 1).toLocaleString('default', { month: 'long' }) },
    { key: 'status', label: 'Status', render: (r) => (
      <StatusBadge tone={statusTone(r.status)}>{r.status}</StatusBadge>
    )},
    { key: '_count', label: 'Employees', render: (r) => (
      (r.holdCount ?? 0) > 0 ? `${r._count.lines} (${r.holdCount} on hold)` : r._count.lines
    )},
    { key: 'id', label: 'Action', render: (r) => (
      <Link href={`/payroll/processing/salary?runId=${r.id}`} className="text-xs font-medium hover:underline" style={{ color: 'var(--primary)' }}>
        Open →
      </Link>
    )},
  ];

  const period = filters.month ? `${new Date(2000, filters.month - 1, 1).toLocaleString('default', { month: 'long' })} ${filters.year}` : String(filters.year);

  return (
    <div className="space-y-5">
      <FilterScopeNote filters={filters} applies={ALL_FILTERS} monthly />
      {loading ? (
        <div className="flex items-center justify-center py-16"><Spinner /></div>
      ) : (
        <>
          <KPIGrid>
            <HideableKpiCard drill={runDrill} label="Total Runs" value={runs.length} tone="info" subtitle={period} />
            {statusTiles.map((t) => (
              <HideableKpiCard
                drill={runDrill}
                key={t.status}
                label={titleCase(t.status)}
                value={t.count}
                tone={t.status === 'APPROVED' || t.status === 'POSTED' || t.status === 'LOCKED' ? 'success' : 'info'}
              />
            ))}
          </KPIGrid>
          <StatusFilterTabs tabs={tabs} className="" />
          <DataTable variant="card" columns={columns} data={f.filtered} filters={f.controls} loading={loading} emptyMessage={tabs.value ? `No ${tabs.value} payroll runs in ${period}.` : `No payroll runs in ${period}.`} />
        </>
      )}
    </div>
  );
}
