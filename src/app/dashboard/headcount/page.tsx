/**
 * Dashboard — Headcount (Department-wise)
 *
 * Shows headcount breakdown by department.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { KPIGrid, KPICard, Spinner, PageHeader, SectionCard, EmptyState } from '@/components/ui';

interface HeadcountData {
  totalHeadcount: number;
  byDepartment: Array<{ department: string; count: number }>;
}

export default function HeadcountDashboardPage() {
  const [data, setData] = useState<HeadcountData | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/reports/headcount');
      if (!res.ok) return;
      setData(await res.json());
    } catch {} finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const maxCount = data ? Math.max(...data.byDepartment.map((d) => d.count), 1) : 1;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Dashboard"
        title="Headcount (Department-wise)"
        description="Headcount breakdown by department."
      />
      {loading ? (
        <div className="flex items-center justify-center py-16"><Spinner /></div>
      ) : data ? (
        <>
          <KPIGrid>
            <KPICard label="Total Headcount" value={data.totalHeadcount} tone="info" />
            <KPICard label="Departments" value={data.byDepartment.length} tone="info" />
          </KPIGrid>
          <SectionCard title="By Department">
            <div className="space-y-2">
              {data.byDepartment.map((d) => (
                <div key={d.department} className="flex items-center gap-3">
                  <span className="w-40 truncate text-sm" style={{ color: 'var(--text-primary)' }}>{d.department}</span>
                  <div className="flex-1 rounded-full" style={{ backgroundColor: 'var(--bg-subtle)', height: 24 }}>
                    <div className="h-full rounded-full" style={{ width: `${(d.count / maxCount) * 100}%`, backgroundColor: 'var(--primary)' }} />
                  </div>
                  <span className="w-10 text-right text-sm font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{d.count}</span>
                </div>
              ))}
            </div>
          </SectionCard>
        </>
      ) : (
        <SectionCard>
          <EmptyState title="No data available." />
        </SectionCard>
      )}
    </div>
  );
}
