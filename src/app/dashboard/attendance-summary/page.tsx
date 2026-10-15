/**
 * Dashboard — Attendance Summary
 *
 * Reads GET /api/reports/attendance-summary, which aggregates
 * MonthlyAttendanceSummary for the chosen period. That table is written when a
 * month is processed, so a month that has not been run yet legitimately has no
 * rows — the page says so rather than showing zeroes that look like real ones.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Clock, TimerOff, UserX } from 'lucide-react';
import { Alert, EmptyState, PageHeader, SearchableSelect, SectionCard, Spinner } from '@/components/ui';
import {
  ReportAreaChart,
  ReportBarChart,
  ReportChartCard,
  ReportDonutChart,
} from '@/components/ui/ReportCharts';
import { ModuleKpiRow } from '@/components/ui/ModuleKpiRow';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';

interface AttendanceSummaryReport {
  period: { year: number; month: number; calendarDays?: number; daysElapsed?: number };
  headcount: number;
  statusCounts?: Record<string, number>;
  totals: {
    absentDays?: number;
    payableToDate?: number;
    personDaysToDate?: number;
    headcount?: number;
    totalWorkingDays: number;
    payableDays: number;
    lopDays: number;
    otMinutesTotal: number;
    lateMinutesTotal: number;
    earlyOutMinutesTotal: number;
    permissionHours: number;
    permissionExcessHours: number;
    holidayWorkedDays: number;
  };
  byDepartment: Array<{
    department: string;
    count: number;
    lopDays: number;
    otMinutes: number;
    lateMinutes: number;
  }>;
  employees: Array<{
    employeeCode: string;
    name: string;
    totalWorkingDays: number;
    payableDays: number;
    lopDays: number;
    absentDays?: number;
    payableToDate?: number;
    otMinutes: number;
    lateMinutes: number;
    earlyOutMinutes: number;
    status: string;
  }>;
}

type EmployeeSummary = AttendanceSummaryReport['employees'][number];

const EMPLOYEE_EXTRA_FILTERS: FilterDef<EmployeeSummary>[] = [
  { key: 'status', label: 'Statuses', width: 'w-44', get: (e) => e.status },
  {
    key: 'exceptions',
    label: 'Exceptions',
    width: 'w-44',
    options: [
      { value: 'absent', label: 'Absent', test: (e) => (e.absentDays ?? 0) > 0 },
      { value: 'lop', label: 'LOP', test: (e) => e.lopDays > 0 },
      { value: 'ot', label: 'OT', test: (e) => e.otMinutes > 0 },
      { value: 'late', label: 'Late', test: (e) => e.lateMinutes > 0 },
      { value: 'earlyOut', label: 'Early Out', test: (e) => e.earlyOutMinutes > 0 },
    ],
  },
];

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const PAYABLE = '#10b981';
const LOP = '#f43f5e';
const OT = '#6d4aff';
const ABSENT = '#f59e0b';

/** Minutes read as hours once they run to hundreds, which they do monthly. */
function hrs(minutes: number) {
  if (minutes <= 0) return '0h';
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default function AttendanceSummaryDashboardPage() {
  const now = useMemo(() => new Date(), []);
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [data, setData] = useState<AttendanceSummaryReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Employee rows carry the employee code (new or old); org dimensions resolve through the directory by code.
  const dir = useEmployeeDirectory();
  const employeeRows = useMemo(() => data?.employees ?? [], [data]);
  const filterDefs = useMemo(
    () => [...orgFilterDefs<EmployeeSummary>(dir, (e) => dir.byCode.get(e.employeeCode)), ...EMPLOYEE_EXTRA_FILTERS],
    [dir],
  );
  const f = useTableFilters(employeeRows, filterDefs);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/attendance-summary?year=${year}&month=${month}`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Request failed (${res.status})`);
      }
      setData(await res.json());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load attendance summary');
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

  const t = data?.totals;
  const hasRows = (data?.headcount ?? 0) > 0;

  // Payable is shown to date: the stored payableDays counts every remaining
  // day of the current month as payable (calendar − absent − LOP).
  const daysElapsed = data?.period.daysElapsed ?? data?.period.calendarDays ?? 0;
  const headcount = data?.headcount ?? 0;
  const payableToDate = t?.payableToDate ?? t?.payableDays ?? 0;
  const absentDays = t?.absentDays ?? 0;
  const personDaysToDate = t?.personDaysToDate ?? t?.totalWorkingDays ?? 0;
  const isPartialMonth = !!data?.period.calendarDays && daysElapsed < data.period.calendarDays;
  const notFinalized = Object.entries(data?.statusCounts ?? {})
    .filter(([status]) => status === 'OPEN')
    .reduce((n, [, c]) => n + c, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Attendance Summary"
        description={
          `${MONTHS[month - 1]} ${year} · from processed monthly attendance`
          + (isPartialMonth ? ` · to date (${daysElapsed} of ${data?.period.calendarDays} days)` : '')
          + (notFinalized > 0 ? ` · ${notFinalized} of ${headcount} not finalized` : '')
        }
        eyebrow="Dashboard"
        actions={periodPicker}
      />

      {loading ? (
        <div className="flex min-h-[40vh] items-center justify-center"><Spinner /></div>
      ) : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : !hasRows || !t || !data ? (
        <SectionCard>
          <EmptyState
            title={`No monthly attendance processed for ${MONTHS[month - 1]} ${year}`}
            description="This page reads the monthly attendance summary, which is written when the month is processed under Workforce › Attendance. Pick another month, or process this one first."
          />
        </SectionCard>
      ) : (
        <>
          <ModuleKpiRow
            className="mb-0"
            items={[
              {
                id: 'payable',
                label: isPartialMonth ? 'Payable Days to Date' : 'Payable Days',
                value: Number(payableToDate.toFixed(1)),
                icon: CalendarCheck,
                subtext: `of ${Number(personDaysToDate.toFixed(1))} person-days to date (${headcount} employee${headcount === 1 ? '' : 's'} × ${daysElapsed} days)`,
              },
              {
                id: 'lop',
                label: 'Absent · LOP Days',
                value: `${Number(absentDays.toFixed(1))} · ${Number(t.lopDays.toFixed(1))}`,
                icon: UserX,
                subtext: 'Absent (incl. ½ of half days) · loss of pay',
                badge: t.lopDays + absentDays > 0 ? { label: 'Unpaid', type: 'danger' } : undefined,
              },
              {
                id: 'ot',
                label: 'Calculated OT (before approval)',
                value: hrs(t.otMinutesTotal),
                icon: Clock,
                subtext: 'System-calculated OT; payroll applies approval and caps',
              },
              {
                id: 'late',
                label: 'Late + Early Out',
                value: hrs(t.lateMinutesTotal + t.earlyOutMinutesTotal),
                icon: TimerOff,
                subtext: `${hrs(t.lateMinutesTotal)} late · ${hrs(t.earlyOutMinutesTotal)} early`,
              },
            ]}
          />

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
            <ReportChartCard
              title="LOP Days by Department"
              subtitle={`${data.headcount} employee${data.headcount === 1 ? '' : 's'} processed`}
              className="mb-0"
              height={300}
            >
              <ReportBarChart
                data={data.byDepartment}
                xKey="department"
                yKey="lopDays"
                horizontal
                categoryWidth={150}
                color={LOP}
                seriesName="LOP days"
              />
            </ReportChartCard>

            <ReportChartCard
              title="Person-days Split"
              subtitle={isPartialMonth ? 'Payable, absent and loss of pay — to date' : 'Payable, absent and loss of pay'}
              className="mb-0"
              height={300}
            >
              <ReportDonutChart
                data={[
                  { name: 'Payable', value: Number(payableToDate.toFixed(1)), color: PAYABLE },
                  { name: 'Absent', value: Number(absentDays.toFixed(1)), color: ABSENT },
                  { name: 'LOP', value: Number(t.lopDays.toFixed(1)), color: LOP },
                ]}
                centerLabel={Number(personDaysToDate.toFixed(1))}
                centerSubtext="person-days"
                showBadges={false}
              />
            </ReportChartCard>
          </div>

          <ReportChartCard
            title="Calculated OT by Department"
            subtitle="System-calculated OT (before approval) against each department — hover a point for minutes"
            className="mb-0"
            height={300}
          >
            <ReportAreaChart
              // Hours keep the value-axis ticks neat; the tooltip converts
              // back to minutes so the precise figure stays visible.
              data={data.byDepartment.map((d) => ({
                department: d.department,
                otHours: Math.round((d.otMinutes / 60) * 10) / 10,
                otMinutes: d.otMinutes,
              }))}
              xKey="department"
              yKey="otHours"
              color={OT}
              seriesName="Calculated OT"
              axisFormatter={(v) => `${v}h`}
              valueFormatter={(v) => hrs(Math.round(v * 60))}
              xTickAngle={-25}
              xTickHeight={60}
              xTickFontSize={10}
            />
          </ReportChartCard>

          <SectionCard
            title="Employee Breakdown"
            actions={
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {f.activeCount > 0 ? `${f.filtered.length} of ${data.employees.length}` : data.employees.length} employees
              </span>
            }
            flush
          >
            <div className="flex flex-wrap items-center gap-2 px-3 py-2">{f.controls}</div>
            <div className="overflow-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                    {['Emp Code', 'Employee', 'Days', isPartialMonth ? 'Payable to date' : 'Payable', 'Absent', 'LOP', 'Calc. OT', 'Late', 'Early Out', 'Status'].map((h, i) => (
                      <th
                        key={h}
                        className={`px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider ${i >= 2 && i <= 8 ? 'text-right' : 'text-left'}`}
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-main)]">
                  {f.filtered.map((e) => (
                    <tr key={e.employeeCode} className="transition-colors hover:bg-[var(--bg-hover)]">
                      <td className="px-3 py-2.5 font-mono text-xs" style={{ color: 'var(--text-secondary)' }}>{e.employeeCode}</td>
                      <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-primary)' }}>{e.name}</td>
                      <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{e.totalWorkingDays}</td>
                      <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{(e.payableToDate ?? e.payableDays).toFixed(1)}</td>
                      <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: (e.absentDays ?? 0) > 0 ? ABSENT : 'var(--text-secondary)' }}>{(e.absentDays ?? 0).toFixed(1)}</td>
                      <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: e.lopDays > 0 ? LOP : 'var(--text-secondary)' }}>
                        {e.lopDays.toFixed(1)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{hrs(e.otMinutes)}</td>
                      <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{hrs(e.lateMinutes)}</td>
                      <td className="px-3 py-2.5 text-right text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{hrs(e.earlyOutMinutes)}</td>
                      <td className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-secondary)' }}>{e.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}
    </div>
  );
}
