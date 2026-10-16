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
  holdCount?: number;
}

const RUN_LIMIT = 12;

export default function PayrollStatusPage() {
  const [runs, setRuns] = useState<RunData[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/payroll/runs?limit=${RUN_LIMIT}`);
      if (!res.ok) return;
      const json = await res.json();
      setRuns(json.data ?? []);
    } catch {} finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Latest Period = newest run whose period has started — a DRAFT created
  // ahead for a future month is not "latest". Falls back to the newest run.
  const now = new Date();
  const currentKey = now.getFullYear() * 12 + now.getMonth() + 1;
  const latest = runs.find((r) => r.year * 12 + r.month <= currentKey) ?? runs[0];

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
            <KPICard
              label="Employees"
              value={latest._count.lines}
              tone="info"
              subtitle={(latest.holdCount ?? 0) > 0 ? `incl. ${latest.holdCount} on hold` : 'In the latest run'}
            />
            <KPICard
              label={runs.length >= RUN_LIMIT ? `Runs (last ${RUN_LIMIT})` : 'Total Runs'}
              value={runs.length}
              tone="success"
              subtitle={runs.length >= RUN_LIMIT ? `Most recent ${RUN_LIMIT} periods` : 'All payroll runs'}
            />
          </KPIGrid>
          <SectionCard title="Recent Runs">
            <div className="space-y-2">
              {runs.slice(0, 6).map((r) => (
                <Link key={r.id} href={`/payroll/processing/salary?runId=${r.id}`}
                  className="grid grid-cols-[1fr_8rem_4.5rem] items-center gap-3 rounded-lg border p-3 text-sm transition-colors hover:bg-[var(--bg-hover)]"
                  style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                  <span>{new Date(2000, r.month - 1, 1).toLocaleString('default', { month: 'long' })} {r.year}</span>
                  <span className="flex justify-start"><StatusBadge tone={statusTone(r.status)} className="min-w-[7rem] justify-center">{r.status}</StatusBadge></span>
                  <span className="text-right text-xs" style={{ color: 'var(--text-muted)' }}>{r._count.lines} emp</span>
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
