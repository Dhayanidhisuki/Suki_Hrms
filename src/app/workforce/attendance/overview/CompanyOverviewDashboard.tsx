'use client';

/**
 * Company-wide landing view for Attendance Overview — shown when no
 * employee is selected yet, in place of the old "Pick an employee" empty
 * state. Three sections: this month's status breakdown across everyone,
 * a trailing-12-month trend, and the same 12 months rolled into totals.
 * Purely a summary — the employee SearchableSelect in the page above this
 * component remains the only way to open one person's day-by-day view.
 */

import { useEffect, useState } from 'react';
import { Users, CircleCheck, CircleX, Clock, Briefcase, CalendarDays, AlertTriangle } from 'lucide-react';
import { KPICard, KPIGrid, ReportChartCard, ReportLineChart, ReportStackedBarChart } from '@/components/ui';
import type { DayStatusBucket } from '@/lib/attendanceDayStatus';

interface MonthPoint {
  year: number;
  month: number;
  label: string;
  counts: Record<DayStatusBucket, number>;
  /** Worked days with overlapping OT / early-out sub-counts (absent on older responses). */
  worked?: { presentDays: number; otDays: number; earlyOutDays: number };
}

/** Every worked day — the present, overtime and early-out buckets together. */
function workedDays(p: MonthPoint): number {
  return p.worked?.presentDays ?? p.counts.present + p.counts.overtime + p.counts['early-out'];
}

interface CompanyOverviewResponse {
  year: number;
  month: number;
  totalActiveEmployees: number;
  selectedMonth: MonthPoint;
  trend: MonthPoint[];
}

/**
 * Share of "attendance opportunities" (every day minus weekly-off/holiday)
 * that came in worked-like — present, overtime, early-out, or half-day.
 * Same exclusion convention the main company Dashboard's own attendance
 * trend uses, for a consistent app-wide reading of "rate".
 */
function attendanceRate(counts: Record<DayStatusBucket, number>): number {
  const workedLike = counts.present + counts.overtime + counts['early-out'] + counts['half-day'];
  const total = Object.values(counts).reduce((sum, v) => sum + v, 0);
  const opportunities = total - counts['weekly-off'] - counts.holiday - counts.none;
  return opportunities > 0 ? Math.round((workedLike / opportunities) * 1000) / 10 : 0;
}

export default function CompanyOverviewDashboard({ year, month }: { year: number; month: number }) {
  const [data, setData] = useState<CompanyOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    setLoading(true);
    setError(null);
    fetch(`/api/workforce/attendance/overview/company?year=${year}&month=${month}`)
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error ?? 'Failed to load company overview');
        return json as CompanyOverviewResponse;
      })
      .then((json) => {
        if (!ignore) setData(json);
      })
      .catch((err) => {
        if (!ignore) setError(err instanceof Error ? err.message : 'Unknown error');
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [year, month]);

  if (loading && !data) {
    return (
      <div className="py-12 text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
        Loading company overview…
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-lg border p-4 text-sm" style={{ borderColor: 'var(--color-danger)', backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>
        {error}
      </div>
    );
  }
  if (!data) return null;

  const { selectedMonth, trend, totalActiveEmployees } = data;
  const c = selectedMonth.counts;
  const monthLabel = new Date(Date.UTC(year, month - 1, 1)).toLocaleString('default', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  const rateSeries = trend.map((p) => ({ label: p.label, value: attendanceRate(p.counts) }));
  const statusSeries = trend.map((p) => ({
    label: p.label,
    present: workedDays(p),
    absent: p.counts.absent,
    lop: p.counts.lop,
    leave: p.counts.leave,
  }));
  const overall = trend.reduce(
    (acc, p) => ({
      present: acc.present + workedDays(p),
      lop: acc.lop + p.counts.lop,
      leave: acc.leave + p.counts.leave,
      absent: acc.absent + p.counts.absent,
    }),
    { present: 0, lop: 0, leave: 0, absent: 0 }
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="mb-3 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          {monthLabel} — company-wide
        </h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-7">
          <KPICard label="Total Employees" value={totalActiveEmployees} tone="info" icon={<Users />} />
          <KPICard label="Present days" value={workedDays(selectedMonth)} tone="success" icon={<CircleCheck />} />
          <KPICard label="Absent days" value={c.absent} tone="danger" icon={<CircleX />} />
          <KPICard label="LOP days" value={c.lop} tone="danger" icon={<AlertTriangle />} />
          <KPICard label="Early-out days (of present)" value={selectedMonth.worked?.earlyOutDays ?? c['early-out']} tone="warning" icon={<Clock />} />
          <KPICard label="OT days (of present)" value={selectedMonth.worked?.otDays ?? c.overtime} tone="info" icon={<Briefcase />} />
          <KPICard label="Leave days" value={c.leave} tone="accent" icon={<CalendarDays />} />
        </div>
        <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          Employee-days this month. OT and early-out days are part of present days and can overlap each other, so the cards do not add up to a total.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ReportChartCard title="Attendance rate" subtitle={`Trailing 12 months, ending ${selectedMonth.label}`} bodyClassName="h-56 min-h-[14rem]">
          <ReportLineChart data={rateSeries} xKey="label" yKey="value" seriesName="Attendance rate" valueFormatter={(v) => `${v}%`} />
        </ReportChartCard>
        <ReportChartCard title="Present / Absent / LOP / Leave" subtitle={`Trailing 12 months, ending ${selectedMonth.label}`} bodyClassName="h-56 min-h-[14rem]">
          <ReportStackedBarChart
            data={statusSeries}
            xKey="label"
            // Absent and LOP share the same "danger" badge tone everywhere
            // else in the app (attendanceStatusTone) — fine for a single
            // badge, but two stacked segments need to be tellable apart, so
            // this chart alone trades 1:1 tone-matching for legibility.
            series={[
              { key: 'present', name: 'Present', color: 'var(--color-success)' },
              { key: 'absent', name: 'Absent', color: 'var(--color-danger)' },
              { key: 'lop', name: 'LOP', color: 'var(--color-warning)' },
              { key: 'leave', name: 'Leave', color: 'var(--color-info)' },
            ]}
          />
        </ReportChartCard>
      </div>

      <div>
        <h2 className="mb-3 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          Last 12 months, overall
        </h2>
        <KPIGrid columns={4}>
          <KPICard label="Present days" value={overall.present} tone="success" icon={<CircleCheck />} />
          <KPICard label="LOP days" value={overall.lop} tone="danger" icon={<AlertTriangle />} />
          <KPICard label="Leave days" value={overall.leave} tone="accent" icon={<CalendarDays />} />
          <KPICard label="Absent days" value={overall.absent} tone="danger" icon={<CircleX />} />
        </KPIGrid>
      </div>
    </div>
  );
}
