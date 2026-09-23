/**
 * Attendance Regularization Summary — shows counts of all pending and
 * resolved regularization requests (mispunch, permission, OT) for a month.
 * HR uses this to track what needs action before payroll.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Clock, Fingerprint, Timer, ListChecks } from 'lucide-react';
import { PageHeader, SectionCard, KPICard, KPIGrid, SummaryList, useToast } from '@/components/ui';

interface SummaryData {
  period: { year: number; month: number };
  counts: {
    mispunch: Record<string, number>;
    permission: Record<string, number>;
    ot: Record<string, number>;
  };
  employees: Array<{
    employeeId: number;
    employeeCode: string;
    name: string;
    mispunch: { pending: number; approved: number; rejected: number };
    permission: { pending: number; approved: number; rejected: number; excessHours: number };
    ot: { pending: number; approved: number; rejected: number; otMinutes: number };
  }>;
}

export default function RegularizationSummaryPage() {
  const toast = useToast();
  const [data, setData] = useState<SummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [year, setYear] = useState(new Date().getUTCFullYear());
  const [month, setMonth] = useState(new Date().getUTCMonth() + 1);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/regularization-summary?year=${year}&month=${month}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const json = await res.json();
      setData(json);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const totalPending = data
    ? data.counts.mispunch.pending_manager + data.counts.mispunch.pending_hr +
      data.counts.permission.pending_manager + data.counts.permission.pending_hr +
      data.counts.ot.pending_manager + data.counts.ot.pending_hr
    : 0;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Attendance"
        title="Regularization Summary"
        description="All attendance regularization requests for the month — track what needs action before payroll."
        actions={
          <div className="flex flex-wrap items-center gap-2 rounded-lg border p-1.5" style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)' }}>
            <select
              value={month}
              onChange={(e) => setMonth(parseInt(e.target.value))}
              className="rounded-lg border px-3 py-1.5 text-sm"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--foreground)' }}
            >
              {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
            </select>
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(parseInt(e.target.value))}
              className="w-20 rounded-lg border px-3 py-1.5 text-sm"
              style={{ borderColor: 'var(--border)', backgroundColor: 'var(--surface)', color: 'var(--foreground)' }}
            />
          </div>
        }
      />

      {loading && <div className="text-sm" style={{ color: 'var(--foreground-muted)' }}>Loading…</div>}

      {data && !loading && (
        <div className="space-y-4">
          <KPIGrid columns={4}>
            <KPICard label="Total Pending" value={totalPending} tone={totalPending > 0 ? 'warning' : 'success'} icon={<ListChecks />} />
            <KPICard label="Mispunch" value={data.counts.mispunch.pending_manager + data.counts.mispunch.pending_hr} subtitle="pending" tone="info" icon={<Fingerprint />} />
            <KPICard label="Permission" value={data.counts.permission.pending_manager + data.counts.permission.pending_hr} subtitle="pending" tone="info" icon={<Clock />} />
            <KPICard label="OT Approvals" value={data.counts.ot.pending_manager + data.counts.ot.pending_hr} subtitle="pending" tone="info" icon={<Timer />} />
          </KPIGrid>

          {/* Counts by type */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <SummaryList
                title="Mispunch"
                rows={[
                  ['Pending (Manager)', data.counts.mispunch.pending_manager],
                  ['Pending (HR)', data.counts.mispunch.pending_hr],
                  { label: 'Approved', value: data.counts.mispunch.approved, tone: 'success' },
                  { label: 'Rejected', value: data.counts.mispunch.rejected, tone: 'danger' },
                ]}
              />
              <Link href="/workforce/mispunch" className="inline-block text-xs underline" style={{ color: 'var(--primary)' }}>Go to Mispunch →</Link>
            </div>

            <div className="space-y-2">
              <SummaryList
                title="Permission"
                rows={[
                  ['Pending (Manager)', data.counts.permission.pending_manager],
                  ['Pending (HR)', data.counts.permission.pending_hr],
                  { label: 'Approved', value: data.counts.permission.approved, tone: 'success' },
                  { label: 'Rejected', value: data.counts.permission.rejected, tone: 'danger' },
                  { label: 'Excess → LOP', value: data.counts.permission.excess, tone: 'warning' },
                ]}
              />
              <Link href="/workforce/permission" className="inline-block text-xs underline" style={{ color: 'var(--primary)' }}>Go to Permission →</Link>
            </div>

            <SummaryList
              title="Overtime"
              rows={[
                ['Pending (Manager)', data.counts.ot.pending_manager],
                ['Pending (HR)', data.counts.ot.pending_hr],
                { label: 'Approved (OT)', value: data.counts.ot.approved - data.counts.ot.comp_off, tone: 'success' },
                { label: 'Approved (Comp-Off)', value: data.counts.ot.comp_off, tone: 'success' },
                { label: 'Rejected', value: data.counts.ot.rejected, tone: 'danger' },
              ]}
            />
          </div>

          {/* Per-employee breakdown */}
          {data.employees.length > 0 && (
            <SectionCard title="Per-Employee Breakdown" count={data.employees.length} flush>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr style={{ backgroundColor: 'var(--surface-hover)' }}>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--foreground-muted)' }}>Code</th>
                      <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--foreground-muted)' }}>Name</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--foreground-muted)' }}>Mispunch (P/A/R)</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--foreground-muted)' }}>Permission (P/A/R)</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--foreground-muted)' }}>Perm Excess (hrs)</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--foreground-muted)' }}>OT (P/A/R)</th>
                      <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--foreground-muted)' }}>OT Minutes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.employees.map((e, i) => (
                      <tr key={e.employeeId} style={{ borderTop: '1px solid var(--border)', backgroundColor: i % 2 === 1 ? 'var(--surface-muted)' : 'transparent' }}>
                        <td className="px-3 py-2" style={{ color: 'var(--foreground)' }}>{e.employeeCode}</td>
                        <td className="px-3 py-2" style={{ color: 'var(--foreground)' }}>{e.name}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--foreground)' }}>{e.mispunch.pending}/{e.mispunch.approved}/{e.mispunch.rejected}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--foreground)' }}>{e.permission.pending}/{e.permission.approved}/{e.permission.rejected}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: e.permission.excessHours > 0 ? 'var(--warning)' : 'var(--foreground-muted)' }}>{e.permission.excessHours}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: 'var(--foreground)' }}>{e.ot.pending}/{e.ot.approved}/{e.ot.rejected}</td>
                        <td className="px-3 py-2 text-right tabular-nums" style={{ color: e.ot.otMinutes > 0 ? 'var(--foreground)' : 'var(--foreground-muted)' }}>{e.ot.otMinutes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}
        </div>
      )}
    </div>
  );
}
