/**
 * HR Overview → Leave (was /dashboard/leave-summary)
 *
 * Visual read of GET /api/reports/leave for a chosen month: the same
 * aggregation the Leave report exports to CSV and PDF, so the dashboard and
 * the report can never show different numbers for the same period. The org
 * filters are passed to the report, so counts and balances both follow them.
 */

'use client';

import { chartDrill } from '@/components/dashboard/drill/DrillDialog';
import { HideableChartCard, HideableKpiRow } from '@/components/dashboard/hide/Hideable';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarCheck, CalendarClock, CalendarDays, CalendarX } from 'lucide-react';
import { Alert, SectionCard, Spinner } from '@/components/ui';
import { FilterScopeNote } from '@/components/dashboard/filters/DashboardFilterBar';
import { ALL_FILTERS, orgQuery, singleMonth } from '@/components/dashboard/filters/useDashboardFilters';
import type { DashboardSectionProps } from '@/components/dashboard/filters/DashboardSectionsPage';
import {
  ReportBarChart,
  ReportDonutChart,
} from '@/components/ui/ReportCharts';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';

interface LeaveReport {
  period: { year: number; month: number };
  totalApplications: number;
  approved: number;
  pending: number;
  rejected: number;
  cancelled?: number;
  activeApplications?: number;
  byLeaveType: Array<{ leaveType: string; count: number; days: number }>;
  balances: Array<{
    employeeCode: string;
    oldEmployeeCode?: string | null;
    name: string;
    leaveType: string;
    opening: number;
    accrued: number;
    availed: number;
    closing: number;
  }>;
}

type BalanceRow = LeaveReport['balances'][number];
const LEAVE_TYPE_DEF: FilterDef<BalanceRow> = { key: 'leaveType', label: 'Leave Types', get: (b) => b.leaveType };

const APPROVED = '#10b981';
const PENDING = '#f59e0b';
const REJECTED = '#f43f5e';

export function LeaveSection({ filters }: DashboardSectionProps) {
  const year = filters.year;
  const month = singleMonth(filters);
  const [data, setData] = useState<LeaveReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Balance rows carry the employee code (new or old); org dimensions resolve through the directory by code.
  const dir = useEmployeeDirectory();
  const oq = orgQuery(filters);
  const balanceRows = useMemo(() => data?.balances ?? [], [data]);
  const filterDefs = useMemo(
    () => [...orgFilterDefs<BalanceRow>(dir, (b) => dir.byCode.get(b.employeeCode)), LEAVE_TYPE_DEF],
    [dir],
  );
  const f = useTableFilters(balanceRows, filterDefs);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // The global range (the report's ?from=&to= mode); balances are for the range end's year.
      const res = await fetch(`/api/reports/leave?year=${year}&month=${month}&from=${filters.from}&to=${filters.to}${oq ? `&${oq}` : ''}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
      setData(await res.json());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load leave summary');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [year, month, oq, filters.from, filters.to]);

  useEffect(() => {
    // The fetch flips `loading` on entry, which is the point: that state is
    // what drives the spinner.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData();
  }, [fetchData]);

  // Closing balance left across the company — what is still owed as leave.
  const closingTotal = balanceRows.reduce((sum, b) => sum + b.closing, 0);
  const approvedDays = Number((data?.byLeaveType.reduce((sum, t) => sum + t.days, 0) ?? 0).toFixed(1));
  const cancelled = data?.cancelled ?? 0;
  const activeApplications = data?.activeApplications ?? (data ? data.totalApplications - cancelled : 0);

  return (
    <div className="space-y-6">
      <FilterScopeNote filters={filters} applies={ALL_FILTERS} />
      <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>{`${filters.from} → ${filters.to}`}</p>

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <Spinner />
        </div>
      ) : error || !data ? (
        <Alert tone="danger">{error ?? 'No data returned.'}</Alert>
      ) : (
        <>
          <HideableKpiRow
            drill={chartDrill('', balanceRows.map((b) => ({ ...b, empId: empId(b) })), [{ key: 'empId', label: EMP_ID_LABEL }, { key: 'name', label: 'Employee' }, { key: 'leaveType', label: 'Leave Type' }, { key: 'opening', label: 'Opening', align: 'right' }, { key: 'accrued', label: 'Accrued', align: 'right' }, { key: 'availed', label: 'Availed', align: 'right' }, { key: 'closing', label: 'Closing', align: 'right' }])}
            className="mb-0"
            items={[
              {
                id: 'applications',
                label: 'Applications',
                value: activeApplications,
                icon: CalendarDays,
                subtext: cancelled > 0
                  ? `Overlapping this month · ${cancelled} cancelled not counted`
                  : 'Overlapping this month',
              },
              {
                id: 'approved',
                label: 'Approved',
                value: data.approved,
                icon: CalendarCheck,
                subtext: `${approvedDays} day${approvedDays === 1 ? '' : 's'} granted in the range`,
                badge: data.approved > 0 ? { label: 'Approved', type: 'success' } : undefined,
              },
              {
                id: 'pending',
                label: 'Pending',
                value: data.pending,
                icon: CalendarClock,
                subtext: 'Awaiting manager or HR',
                badge: data.pending > 0 ? { label: 'Action needed', type: 'warning' } : undefined,
              },
              {
                id: 'rejected',
                label: 'Rejected',
                value: data.rejected,
                icon: CalendarX,
                subtext: 'Declined leave with dates in this month',
              },
            ]}
          />

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <HideableChartCard
              title="Applications by Status"
              subtitle={`${activeApplications} in the range${cancelled > 0 ? ` · ${cancelled} cancelled excluded` : ''}`}
              className="mb-0"
              height={300}
            >
              <ReportDonutChart
                data={[
                  { name: 'Approved', value: data.approved, color: APPROVED },
                  { name: 'Pending', value: data.pending, color: PENDING },
                  { name: 'Rejected', value: data.rejected, color: REJECTED },
                ]}
                centerSubtext="applications"
              />
            </HideableChartCard>

            <HideableChartCard
              title="Approved Days by Leave Type"
              subtitle="Approved days falling inside this month (spanning leave clipped)"
              className="mb-0"
              height={300}
            >
              <ReportBarChart
                data={data.byLeaveType}
                xKey="leaveType"
                yKey="days"
                horizontal
                categoryWidth={150}
                seriesName="Days"
              />
            </HideableChartCard>
          </div>

          <SectionCard
            title={`Leave Balances · ${year}`}
            actions={
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {f.activeCount > 0 ? `${f.filtered.length} of ${data.balances.length}` : data.balances.length} row{data.balances.length === 1 ? '' : 's'} · {closingTotal.toFixed(2)} days closing
              </span>
            }
            flush
          >
            <div className="flex flex-wrap items-center gap-2 px-3 py-2">{f.controls}</div>
            <div className="overflow-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                    {[EMP_ID_LABEL, 'Employee', 'Leave Type', 'Opening', 'Accrued', 'Availed', 'Closing'].map((h, i) => (
                      <th
                        key={h}
                        className={`px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider ${i >= 3 ? 'text-right' : 'text-left'}`}
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-main)]">
                  {f.filtered.map((b, i) => (
                    <tr key={`${b.employeeCode}-${b.leaveType}-${i}`} className="transition-colors hover:bg-[var(--bg-hover)]">
                      <td className="px-3 py-2.5 font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>{empId(b)}</td>
                      <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-primary)' }}>{b.name}</td>
                      <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>{b.leaveType}</td>
                      <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{b.opening.toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{b.accrued.toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{b.availed.toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right text-xs font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{b.closing.toFixed(2)}</td>
                    </tr>
                  ))}
                  {f.filtered.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
                        {data.balances.length === 0 ? `No leave balances for ${year}.` : 'No leave balances match these filters.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}
    </div>
  );
}
