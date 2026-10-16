/**
 * Dashboard — Headcount (Department-wise)
 *
 * Every figure here comes from GET /api/reports/headcount, which is the same
 * aggregation the Headcount report exports. The dashboard is the visual read of
 * that report, so the two can never disagree about what the headcount is.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, IdCard, Users, VenetianMask } from 'lucide-react';
import { Alert, PageHeader, SearchableSelect, Spinner } from '@/components/ui';
import { ReportChartCard, ReportDonutChart } from '@/components/ui/ReportCharts';
import { ReportRankedList, ReportShareBar, ReportTreemap } from '@/components/ui/ReportRanked';
import { ModuleKpiRow } from '@/components/ui/ModuleKpiRow';

interface HeadcountReport {
  asOfDate: string;
  totalHeadcount: number;
  byDepartment: Array<{ department: string; count: number }>;
  byEmployeeType: Array<{ employeeType: string; count: number }>;
  byDesignation: Array<{ designation: string; count: number }>;
  byGender: Array<{ gender: string; count: number }>;
}

/** Gender is a fixed set, so it gets fixed colours rather than the accent — each slice and legend dot must be tellable apart. */
const GENDER_COLORS: Record<string, string> = { female: '#ec4899', male: '#3b82f6', other: '#8b5cf6', unknown: '#94a3b8' };
const genderColor = (g: string, i: number) => GENDER_COLORS[g.trim().toLowerCase()] ?? ['#14b8a6', '#f59e0b', '#64748b'][i % 3];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export default function HeadcountDashboardPage() {
  const now = useMemo(() => new Date(), []);
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [data, setData] = useState<HeadcountReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Snapshot date = end of the selected month, but never in the future —
  // picking the current month still means "as of today".
  const asOfDate = useMemo(() => {
    const monthEnd = new Date(Date.UTC(year, month, 0));
    const effective = monthEnd.getTime() > now.getTime() ? now : monthEnd;
    return effective.toISOString().split('T')[0];
  }, [year, month, now]);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/headcount?asOfDate=${asOfDate}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
      setData(await res.json());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load headcount');
    } finally {
      setLoading(false);
    }
  }, [asOfDate]);

  useEffect(() => {
    // The fetch flips `loading` on entry, which is the point: that state is
    // what drives the spinner.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData();
  }, [fetchData]);

  const periodPicker = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-36">
        <SearchableSelect
          value={month}
          options={MONTH_NAMES.map((m, i) => ({ value: i + 1, label: m }))}
          onChange={(v) => { if (v !== '') setMonth(Number(v)); }}
          placeholder="Month"
        />
      </div>
      <div className="w-28">
        <SearchableSelect
          value={year}
          options={[0, 1, 2, 3].map((back) => {
            const y = now.getFullYear() - back;
            return { value: y, label: String(y) };
          })}
          onChange={(v) => { if (v !== '') setYear(Number(v)); }}
          placeholder="Year"
        />
      </div>
    </div>
  );

  const { byDepartment, byEmployeeType, byDesignation, byGender } = data ?? {
    byDepartment: [], byEmployeeType: [], byDesignation: [], byGender: [],
  };
  // Long tail of designations is noise on a dashboard; the report has them all.
  const topDesignations = [...byDesignation].sort((a, b) => b.count - a.count).slice(0, 8);
  const largestDept = [...byDepartment].sort((a, b) => b.count - a.count)[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Headcount"
        description={`Active employees as on ${data?.asOfDate ?? asOfDate}`}
        eyebrow="Dashboard"
        actions={periodPicker}
      />

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center"><Spinner /></div>
      ) : error || !data ? (
        <Alert tone="danger">{error ?? 'No data returned.'}</Alert>
      ) : (
        <>

      <ModuleKpiRow
        className="mb-0"
        items={[
          {
            id: 'total',
            label: 'Total Headcount',
            value: data.totalHeadcount,
            icon: Users,
            subtext: `${byDepartment.length} department${byDepartment.length === 1 ? '' : 's'}`,
          },
          {
            id: 'largest',
            label: 'Largest Department',
            value: largestDept?.count ?? 0,
            icon: Building2,
            subtext: largestDept?.department ?? '—',
          },
          {
            id: 'types',
            label: 'Employee Types',
            value: byEmployeeType.length,
            icon: IdCard,
            subtext: byEmployeeType.map((t) => t.employeeType).slice(0, 3).join(' · ') || '—',
          },
          {
            id: 'designations',
            label: 'Designations',
            value: byDesignation.length,
            icon: VenetianMask,
            subtext: 'Distinct designations, active employees',
          },
        ]}
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <ReportChartCard
          title="Headcount by Department"
          subtitle={`${data.totalHeadcount} active employees`}
          className="mb-0"
          height={300}
        >
          <ReportRankedList data={byDepartment} labelKey="department" valueKey="count" unit="employee" />
        </ReportChartCard>

        <ReportChartCard
          title="Gender Split"
          subtitle="Across active employees"
          className="mb-0"
          height={300}
        >
          <ReportDonutChart
            data={[...byGender].sort((a, b) => b.count - a.count).map((g, i) => ({
              name: g.gender,
              value: g.count,
              color: genderColor(g.gender, i),
            }))}
            centerSubtext="employees"
          />
        </ReportChartCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ReportChartCard title="By Employee Type" subtitle="Permanent, contract, trainee …" className="mb-0">
          <ReportShareBar data={byEmployeeType} labelKey="employeeType" valueKey="count" shades />
        </ReportChartCard>

        <ReportChartCard
          title="By Designation"
          subtitle={
            byDesignation.length > topDesignations.length
              ? `Top ${topDesignations.length} of ${byDesignation.length}`
              : 'All designations'
          }
          className="mb-0"
        >
          <ReportTreemap data={topDesignations} labelKey="designation" valueKey="count" />
        </ReportChartCard>
      </div>
        </>
      )}
    </div>
  );
}
