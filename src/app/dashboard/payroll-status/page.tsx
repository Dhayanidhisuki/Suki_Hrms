/**
 * Dashboard — Payroll Status
 *
 * Overview of the latest payroll run status with quick KPIs.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { KPIGrid, KPICard, Spinner, PageHeader, SectionCard, StatusBadge, statusTone, EmptyState } from '@/components/ui';

interface RunData {
  id: number; year: number; month: number; status: string;
  _count: { lines: number };
}

export default function PayrollStatusPage() {
  const [runs, setRuns] = useState<RunData[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/payroll/runs?limit=12');
      if (!res.ok) return;
      const json = await res.json();
      setRuns(json.data ?? []);
    } catch {} finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const latest = runs[0];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Dashboard"
        title="Payroll Status"
        description="Latest payroll run status and recent runs."
      />
      {loading ? (
        <div className="flex items-center justify-center py-16"><Spinner /></div>
      ) : latest ? (
        <>
          <KPIGrid>
            <KPICard label="Latest Period" value={`${latest.month}/${latest.year}`} tone="info" />
            <KPICard label="Status" value={latest.status} tone="info" />
            <KPICard label="Employees" value={latest._count.lines} tone="info" />
            <KPICard label="Total Runs" value={runs.length} tone="success" />
          </KPIGrid>
          <SectionCard title="Recent Runs">
            <div className="space-y-2">
              {runs.slice(0, 6).map((r) => (
                <Link key={r.id} href={`/payroll/processing/salary?runId=${r.id}`}
                  className="flex items-center justify-between rounded-lg border p-3 text-sm transition-colors hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                  <span>{new Date(2000, r.month - 1, 1).toLocaleString('default', { month: 'long' })} {r.year}</span>
                  <StatusBadge tone={statusTone(r.status)}>{r.status}</StatusBadge>
                  <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{r._count.lines} emp</span>
                </Link>
              ))}
            </div>
          </SectionCard>
        </>
      ) : (
        <SectionCard>
          <EmptyState title="No payroll runs found." />
        </SectionCard>
      )}
    </div>
  );
}
