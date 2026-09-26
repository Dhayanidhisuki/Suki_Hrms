/**
 * HR/Manager Attendance Dashboard — team attendance overview with charts and trends
 */

'use client';

import { useState, useEffect } from 'react';
import { EmptyState, KPICard, PageHeader, SearchableSelect, SectionCard } from '@/components/ui';

export default function AttendanceDashboardPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [loading, setLoading] = useState(true);

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  useEffect(() => {
    setLoading(false);
  }, [year, month]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Dashboard"
        title="Attendance Summary"
        description="Team attendance overview and trends"
        actions={
          <>
            <div className="w-32">
              <SearchableSelect
                value={month}
                options={monthNames.map((m, i) => ({ value: i + 1, label: m }))}
                onChange={(v) => { if (v !== '') setMonth(Number(v)); }}
                placeholder="Month"
              />
            </div>
            <input
              type="number"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="form-control w-24"
              aria-label="Year"
            />
          </>
        }
      />

      {/* Stats Cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        <KPICard label="Present" value="—" tone="info" />
        <KPICard label="Absent" value="—" tone="danger" />
        <KPICard label="Late" value="—" tone="warning" />
        <KPICard label="Half Day" value="—" tone="accent" />
        <KPICard label="Working Days" value="—" tone="success" />
      </div>

      {/* Charts Placeholder */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <SectionCard title="Daily Attendance Trend">
          <div className="flex items-center justify-center text-sm" style={{ height: '300px', color: 'var(--text-muted)' }}>
            Chart will load here
          </div>
        </SectionCard>

        <SectionCard title="Attendance Distribution">
          <div className="flex items-center justify-center text-sm" style={{ height: '300px', color: 'var(--text-muted)' }}>
            Chart will load here
          </div>
        </SectionCard>
      </div>

      {/* Detailed Table */}
      <SectionCard title="Day-by-Day Breakdown" flush>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs font-semibold uppercase tracking-wider" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)', backgroundColor: 'var(--bg-subtle)' }}>
                <th className="px-6 py-3">Date</th>
                <th className="px-6 py-3">Present</th>
                <th className="px-6 py-3">Absent</th>
                <th className="px-6 py-3">Late</th>
                <th className="px-6 py-3">Early Out</th>
                <th className="px-6 py-3">Half Day</th>
                <th className="px-6 py-3">Leave</th>
                <th className="px-6 py-3">Sch Days</th>
                <th className="px-6 py-3">Missing</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={9}>
                  <EmptyState title="No data available for this period" compact />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
