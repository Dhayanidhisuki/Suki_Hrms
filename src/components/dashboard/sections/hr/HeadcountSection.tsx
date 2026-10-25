/**
 * HR Overview → Headcount (was /dashboard/headcount)
 *
 * Every figure here comes from GET /api/reports/headcount, which is the same
 * aggregation the Headcount report exports. The dashboard is the visual read of
 * that report, so the two can never disagree about what the headcount is.
 * The org filters are passed to the report, so every figure covers only the
 * matching employees.
 */

'use client';

import { chartDrill } from '@/components/dashboard/drill/DrillDialog';
import { HideableChartCard, HideableKpiRow } from '@/components/dashboard/hide/Hideable';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, IdCard, Users, VenetianMask } from 'lucide-react';
import { Alert, Spinner } from '@/components/ui';
import { FilterScopeNote } from '@/components/dashboard/filters/DashboardFilterBar';
import { ALL_FILTERS, orgQuery, singleMonth } from '@/components/dashboard/filters/useDashboardFilters';
import type { DashboardSectionProps } from '@/components/dashboard/filters/DashboardSectionsPage';
import { ReportDonutChart } from '@/components/ui/ReportCharts';
import { ReportRankedList, ReportShareBar, ReportTreemap } from '@/components/ui/ReportRanked';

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
export function HeadcountSection({ filters }: DashboardSectionProps) {
  const now = useMemo(() => new Date(), []);
  const year = filters.year;
  const month = singleMonth(filters);
  const oq = orgQuery(filters);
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
      const res = await fetch(`/api/reports/headcount?asOfDate=${asOfDate}${oq ? `&${oq}` : ''}`);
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
  }, [asOfDate, oq]);

  useEffect(() => {
    // The fetch flips `loading` on entry, which is the point: that state is
    // what drives the spinner.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData();
  }, [fetchData]);

  const { byDepartment, byEmployeeType, byDesignation, byGender } = data ?? {
    byDepartment: [], byEmployeeType: [], byDesignation: [], byGender: [],
  };
  // Long tail of designations is noise on a dashboard; the report has them all.
  const topDesignations = [...byDesignation].sort((a, b) => b.count - a.count).slice(0, 8);
  const largestDept = [...byDepartment].sort((a, b) => b.count - a.count)[0];

  return (
    <div className="space-y-6">
      <FilterScopeNote filters={filters} applies={ALL_FILTERS} monthly />
      <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
        Active employees as on {data?.asOfDate ?? asOfDate}
      </p>

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center"><Spinner /></div>
      ) : error || !data ? (
        <Alert tone="danger">{error ?? 'No data returned.'}</Alert>
      ) : (
        <>

      <HideableKpiRow
        drill={chartDrill('', [...byDepartment].sort((a, b) => b.count - a.count), [{ key: 'department', label: 'Department' }, { key: 'count', label: 'Employees', align: 'right' }])}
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
        <HideableChartCard
          title="Headcount by Department"
          subtitle={`${data.totalHeadcount} active employees`}
          className="mb-0"
          height={300}
        >
          <ReportRankedList data={byDepartment} labelKey="department" valueKey="count" unit="employee" />
        </HideableChartCard>

        <HideableChartCard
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
        </HideableChartCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <HideableChartCard title="By Employee Type" subtitle="Permanent, contract, trainee …" className="mb-0">
          <ReportShareBar data={byEmployeeType} labelKey="employeeType" valueKey="count" shades />
        </HideableChartCard>

        <HideableChartCard
          title="By Designation"
          subtitle={
            byDesignation.length > topDesignations.length
              ? `Top ${topDesignations.length} of ${byDesignation.length}`
              : 'All designations'
          }
          className="mb-0"
        >
          <ReportTreemap data={topDesignations} labelKey="designation" valueKey="count" />
        </HideableChartCard>
      </div>
        </>
      )}
    </div>
  );
}
