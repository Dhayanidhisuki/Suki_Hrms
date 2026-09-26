/**
 * Dashboard — Leave Summary
 *
 * Shows leave application KPIs for the current month.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { KPIGrid, KPICard, Spinner, PageHeader, SectionCard, EmptyState } from '@/components/ui';

interface LeaveData {
  totalApplications: number;
  approved: number;
  pending: number;
  rejected: number;
  byLeaveType: Array<{ leaveType: string; count: number; days: number }>;
}

export default function LeaveSummaryDashboardPage() {
  const [data, setData] = useState<LeaveData | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const now = new Date();
      const res = await fetch(`/api/reports/leave?year=${now.getFullYear()}&month=${now.getMonth() + 1}`);
      if (!res.ok) return;
      setData(await res.json());
    } catch {} finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Dashboard"
        title="Leave Summary"
        description="Leave application KPIs for the current month."
      />
      {loading ? (
        <div className="flex items-center justify-center py-16"><Spinner /></div>
      ) : data ? (
        <>
          <KPIGrid>
            <KPICard label="Total Applications" value={data.totalApplications} tone="info" />
            <KPICard label="Approved" value={data.approved} tone="success" />
            <KPICard label="Pending" value={data.pending} tone="warning" />
            <KPICard label="Rejected" value={data.rejected} tone="danger" />
          </KPIGrid>
          {data.byLeaveType.length > 0 && (
            <SectionCard title="By Leave Type" flush>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs font-semibold uppercase tracking-wider" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)', backgroundColor: 'var(--bg-subtle)' }}>
                      <th className="px-4 py-3">Leave Type</th>
                      <th className="px-4 py-3 text-right">Count</th>
                      <th className="px-4 py-3 text-right">Days</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.byLeaveType.map((t, i) => (
                      <tr key={i} className="border-b transition-colors hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border-main)' }}>
                        <td className="px-4 py-2.5" style={{ color: 'var(--text-primary)' }}>{t.leaveType}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{t.count}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{t.days}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SectionCard>
          )}
        </>
      ) : (
        <SectionCard>
          <EmptyState title="No leave data for the current month." />
        </SectionCard>
      )}
    </div>
  );
}
