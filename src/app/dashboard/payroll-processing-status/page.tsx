/**
 * Dashboard — Payroll Processing Status
 *
 * Shows the status of all payroll runs for the current company, with
 * KPI summary and a table of runs by period.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { KPIGrid, KPICard, DataTable, Spinner, PageHeader, StatusBadge, StatusFilterTabs, statusTone, useToast } from '@/components/ui';
import type { Column } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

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
  { key: 'year', label: 'Years', width: 'w-36', get: (r) => r.year, sort: 'desc' },
  { key: 'month', label: 'Months', width: 'w-40', get: (r) => r.month, format: (v) => new Date(2000, Number(v) - 1, 1).toLocaleString('default', { month: 'long' }) },
];
const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

export default function PayrollProcessingStatusPage() {
  const toast = useToast();
  const [runs, setRuns] = useState<PayrollRunRow[]>([]);
  const [loading, setLoading] = useState(true);

  const tabs = useStatusTabs(runs, getRunStatus, { statuses: STATUS_ORDER });
  const f = useTableFilters(tabs.filtered, RUN_FILTERS);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // Every run, so the status tiles below add up to the table.
      const res = await fetch('/api/payroll/runs');
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setRuns(json.data ?? []);
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Error'); }
    finally { setLoading(false); }
  }, [toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // One tile per run status that actually occurs, in workflow order (any
  // unexpected status is appended), so the tiles always sum to Total Runs.
  const counts = new Map<string, number>();
  for (const r of runs) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
  const statusTiles = [
    ...STATUS_ORDER.filter((s) => counts.has(s)),
    ...Array.from(counts.keys()).filter((s) => !STATUS_ORDER.includes(s)).sort(),
  ].map((s) => ({ status: s, count: counts.get(s) ?? 0 }));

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

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Dashboard"
        title="Payroll Processing Status"
        description="Status of all payroll runs for the current company, by period."
      />
      {loading ? (
        <div className="flex items-center justify-center py-16"><Spinner /></div>
      ) : (
        <>
          <KPIGrid>
            <KPICard label="Total Runs" value={runs.length} tone="info" />
            {statusTiles.map((t) => (
              <KPICard
                key={t.status}
                label={titleCase(t.status)}
                value={t.count}
                tone={t.status === 'APPROVED' || t.status === 'POSTED' || t.status === 'LOCKED' ? 'success' : 'info'}
              />
            ))}
          </KPIGrid>
          <StatusFilterTabs tabs={tabs} className="" />
          <DataTable variant="card" columns={columns} data={f.filtered} filters={f.controls} loading={loading} emptyMessage={tabs.value ? `No ${tabs.value} payroll runs found.` : 'No payroll runs found.'} />
        </>
      )}
    </div>
  );
}
