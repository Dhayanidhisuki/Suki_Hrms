/**
 * Dashboard — Payroll Processing Status
 *
 * Shows the status of all payroll runs for the current company, with
 * KPI summary and a table of runs by period.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { KPIGrid, KPICard, DataTable, Spinner, PageHeader, StatusBadge, statusTone, useToast } from '@/components/ui';
import type { Column } from '@/components/ui';

interface PayrollRunRow {
  id: number;
  year: number;
  month: number;
  status: string;
  _count: { lines: number };
}

export default function PayrollProcessingStatusPage() {
  const toast = useToast();
  const [runs, setRuns] = useState<PayrollRunRow[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/payroll/runs?limit=50');
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setRuns(json.data ?? []);
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Error'); }
    finally { setLoading(false); }
  }, [toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const counts = {
    draft: runs.filter((r) => r.status === 'DRAFT').length,
    calculated: runs.filter((r) => r.status === 'CALCULATED').length,
    approved: runs.filter((r) => r.status === 'APPROVED').length,
    posted: runs.filter((r) => r.status === 'POSTED').length,
  };

  const columns: Column<PayrollRunRow>[] = [
    { key: 'year', label: 'Year', sortable: true },
    { key: 'month', label: 'Month', render: (r) => new Date(2000, r.month - 1, 1).toLocaleString('default', { month: 'long' }) },
    { key: 'status', label: 'Status', render: (r) => (
      <StatusBadge tone={statusTone(r.status)}>{r.status}</StatusBadge>
    )},
    { key: '_count', label: 'Employees', render: (r) => r._count.lines },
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
            <KPICard label="Draft" value={counts.draft} tone="info" />
            <KPICard label="Calculated" value={counts.calculated} tone="info" />
            <KPICard label="Approved" value={counts.approved} tone="success" />
            <KPICard label="Posted" value={counts.posted} tone="info" />
          </KPIGrid>
          <DataTable variant="card" columns={columns} data={runs} loading={loading} emptyMessage="No payroll runs found." />
        </>
      )}
    </div>
  );
}
