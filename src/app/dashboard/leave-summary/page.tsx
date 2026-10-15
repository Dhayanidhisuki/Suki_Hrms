/**
 * Dashboard — Leave Summary
 *
 * Visual read of GET /api/reports/leave for a chosen month: the same
 * aggregation the Leave report exports to CSV and PDF, so the dashboard and
 * the report can never show different numbers for the same period.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarCheck, CalendarClock, CalendarDays, CalendarX } from 'lucide-react';
import { Alert, PageHeader, SearchableSelect, SectionCard, Spinner } from '@/components/ui';
import {
  ReportBarChart,
  ReportChartCard,
  ReportDonutChart,
} from '@/components/ui/ReportCharts';
import { ModuleKpiRow } from '@/components/ui/ModuleKpiRow';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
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

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export default function LeaveSummaryDashboardPage() {
  const now = useMemo(() => new Date(), []);
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [data, setData] = useState<LeaveReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Balance rows carry the employee code (new or old); org dimensions resolve through the directory by code.
  const dir = useEmployeeDirectory();
  const balanceRows = useMemo(() => data?.balances ?? [], [data]);
  const filterDefs = useMemo(
    () => [...orgFilterDefs<BalanceRow>(dir, (b) => dir.byCode.get(b.employeeCode)), LEAVE_TYPE_DEF],
    [dir],
  );
  const f = useTableFilters(balanceRows, filterDefs);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/leave?year=${year}&month=${month}`);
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
  }, [year, month]);

  useEffect(() => {
    // The fetch flips `loading` on entry, which is the point: that state is
    // what drives the spinner.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchData();
  }, [fetchData]);

  // Closing balance left across the company — what is still owed as leave.
  const closingTotal = data?.balances.reduce((sum, b) => sum + b.closing, 0) ?? 0;
  const approvedDays = Number((data?.byLeaveType.reduce((sum, t) => sum + t.days, 0) ?? 0).toFixed(1));
  const cancelled = data?.cancelled ?? 0;
  const activeApplications = data?.activeApplications ?? (data ? data.totalApplications - cancelled : 0);

  const periodPicker = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="w-36">
        <SearchableSelect
          value={month}
          options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))}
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leave Summary"
        description={`${MONTHS[month - 1]} ${year}`}
        eyebrow="Dashboard"
        actions={periodPicker}
      />

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center">
          <Spinner />
        </div>
      ) : error || !data ? (
        <Alert tone="danger">{error ?? 'No data returned.'}</Alert>
      ) : (
        <>
          <ModuleKpiRow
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
                subtext: `${approvedDays} day${approvedDays === 1 ? '' : 's'} granted in ${MONTHS[month - 1]}`,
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
            <ReportChartCard
              title="Applications by Status"
              subtitle={`${activeApplications} in ${MONTHS[month - 1]}${cancelled > 0 ? ` · ${cancelled} cancelled excluded` : ''}`}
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
            </ReportChartCard>

            <ReportChartCard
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
            </ReportChartCard>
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
                    {['Emp Code', 'Employee', 'Leave Type', 'Opening', 'Accrued', 'Availed', 'Closing'].map((h, i) => (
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
                      <td className="px-3 py-2.5 font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>{b.employeeCode}</td>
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
