'use client';

/**
 * HR Overview — one page. The essentials of the six former HR child pages
 * for the global range and org filters: a KPI strip and the key charts, every
 * card and chart drillable. The full former pages open from "Full details".
 *
 * Data: /api/dashboard/overview (range totals, exits, runs) and
 * /api/reports/headcount (as on the range end), both filtered server-side.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Activity, CalendarCheck, CalendarDays, ClipboardCheck, Footprints, Landmark, TrendingUp, UserMinus, UserPlus, Users, UserX } from 'lucide-react';
import { Alert, Spinner } from '@/components/ui';
import { ReportAreaChart, ReportBarChart, ReportDonutChart, ReportStackedBarChart } from '@/components/ui/ReportCharts';
import { DashSection, HideableChartCard, HideableKpiRow } from '@/components/dashboard/hide/Hideable';
import { chartDrill, inrCol, type DrillState } from '@/components/dashboard/drill/DrillDialog';
import { orgQuery, rangeQuery, type DashboardFilters } from '@/components/dashboard/filters/useDashboardFilters';
import { inr, inrShort } from '@/lib/payrollSummaryTypes';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { monthShare } from '@/lib/dashboardProRate';

interface PersonRef { employeeId: number; employeeCode: string; oldEmployeeCode?: string | null; name: string; department: string }

interface OverviewSlice {
  headcount: {
    total: number;
    byDepartment: Array<{ department: string; count: number }>;
    members?: Array<PersonRef & { designation: string; unit: string }>;
  };
  punchedInRange?: {
    total: number; days: number; avgPerDay: number; byDay: Array<{ date: string; count: number }>;
    rows?: Array<PersonRef & { date: string; inTime: string | null; outTime: string | null }>;
  } | null;
  absentInRange?: Array<PersonRef & { date: string; status: string }> | null;
  pendingApprovals?: { leave: number; overtime: number; compOff: number; total: number };
  joinersInRange?: Array<PersonRef & { designation: string; joinDate: string }>;
  attendanceRange: {
    present: number; absent: number; leave: number; off: number; other: number; marked: number; counted: number; rate: number | null;
    byDepartment: Array<{ department: string; present: number; absent: number; leave: number; off: number; other: number; marked: number }>;
  } | null;
  leaveRange: {
    total: number; approved: number; pending: number; rejected: number; cancelled: number;
    byType: Array<{ leaveType: string; applications: number; approved: number; days: number }>;
  } | null;
  attrition: {
    months: Array<{ label: string; exits: number }>;
    totalExits12m: number;
    rate: number;
    exits?: Array<{ employeeCode: string; oldEmployeeCode?: string | null; name: string; department: string; exitDate: string }>;
  };
  salaryCost: Array<{ label: string; year?: number; month?: number; gross: number; totalEarnings?: number; net: number; ot: number }>;
  payrollRun: { id: number; label: string; status: string; totalLines: number; holdLines: number; clearedLines: number } | null;
}

interface HeadcountReport {
  byGender: Array<{ gender: string; count: number }>;
  byEmployeeType: Array<{ employeeType: string; count: number }>;
}

const GENDER_COLORS: Record<string, string> = { female: '#ec4899', male: '#3b82f6', other: '#8b5cf6', unknown: '#94a3b8' };

export function HrOnePage({ filters }: { filters: DashboardFilters }) {
  const [data, setData] = useState<OverviewSlice | null>(null);
  const [hc, setHc] = useState<HeadcountReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const oq = orgQuery(filters);
  const rq = rangeQuery(filters);

  useEffect(() => {
    let cancelled = false;
    const amp = oq ? `&${oq}` : '';
    // Drop the previous filter's numbers so they never sit under the new filter bar.
    setData(null);
    Promise.all([
      fetch(`/api/dashboard/overview?${rq}${amp}`).then((r) => (r.ok ? r.json() : r.json().then((b) => Promise.reject(new Error(b.error ?? `HTTP ${r.status}`))))),
      fetch(`/api/reports/headcount?asOfDate=${filters.to}${amp}`).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([o, h]) => {
        if (cancelled) return;
        setData(o);
        setHc(h);
        setError(null);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load HR Overview'));
    return () => {
      cancelled = true;
    };
  }, [rq, oq, filters.to]);

  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!data) return <div className="flex min-h-[30vh] items-center justify-center"><Spinner /></div>;

  const att = data.attendanceRange;
  const lv = data.leaveRange;
  const run = data.payrollRun;
  const exits = (data.attrition.exits ?? []).map((e) => ({ ...e, empId: empId(e) }));
  const deptRows = [...data.headcount.byDepartment].sort((a, b) => b.count - a.count);
  const attDept = (att?.byDepartment ?? []).map((d) => {
    const counted = d.marked - d.off;
    return { ...d, rate: counted > 0 ? Number(((d.present / counted) * 100).toFixed(1)) : 0 };
  });
  const attDrill = chartDrill('', attDept, [
    { key: 'department', label: 'Department' },
    { key: 'present', label: 'Present', align: 'right' },
    { key: 'absent', label: 'Absent', align: 'right' },
    { key: 'leave', label: 'Leave', align: 'right' },
    { key: 'off', label: 'Week-off / Holiday', align: 'right' },
    { key: 'rate', label: 'Present %', align: 'right' },
  ]);
  // A run covers a whole month: a range taking only part of it shows that run pro-rata (as Payroll Overview does).
  const runs = [...data.salaryCost].reverse().map((r) => {
    const f = r.year && r.month ? monthShare(r.year, r.month, filters.from, filters.to).factor : 1;
    return f === 1 ? r : { ...r, gross: r.gross * f, totalEarnings: r.totalEarnings != null ? r.totalEarnings * f : undefined, net: r.net * f, ot: r.ot * f };
  });
  const rangeLabel = `${filters.from} → ${filters.to}`;

  // Not punched in = absent (display only): employees with no record on a marked day count as absent.
  const absentRows = data.absentInRange ?? null;
  const noPunchDays = absentRows ? absentRows.filter((r) => r.status === 'NoRecord').length : 0;
  const absentDays = absentRows ? absentRows.filter((r) => ['Absent', 'LOP', 'NoRecord'].includes(r.status)).length : 0;
  const leaveDays = absentRows ? absentRows.length - absentDays : 0;
  const absentPeople = absentRows ? new Set(absentRows.map((r) => r.employeeId)).size : 0;
  const adjCounted = (att?.counted ?? 0) + noPunchDays;
  const adjRate = att && adjCounted > 0 ? Number(((att.present / adjCounted) * 100).toFixed(1)) : att?.rate ?? null;
  const joiners = data.joinersInRange ?? [];

  const statusText = (s: string) => (s === 'LOP' ? 'Loss of pay' : s === 'Leave' ? 'On leave' : s === 'NoRecord' ? 'Absent (no punch)' : s);
  const people = <T extends PersonRef>(cols: Array<{ label: string; value: (r: T) => string | number }>) => [
    { label: EMP_ID_LABEL, value: (r: T) => empId(r) },
    { label: 'Employee', value: (r: T) => r.name },
    ...cols,
  ];
  const headcountDrill: DrillState<NonNullable<OverviewSlice['headcount']['members']>[number]> | null = data.headcount.members
    ? {
        title: '',
        subtitle: `Active employees by department · as on ${filters.to}`,
        rows: [...data.headcount.members].sort((a, b) => a.department.localeCompare(b.department) || empId(a).localeCompare(empId(b))),
        groupBy: (m) => m.department,
        groupLabel: (k, n) => `${k} · ${n} employee${n === 1 ? '' : 's'}`,
        columns: people([{ label: 'Designation', value: (m) => m.designation }, { label: 'Unit', value: (m) => m.unit }]),
        fullPageHref: '/employees',
        fullPageLabel: 'Open Employees',
      }
    : null;
  /** "Open Daily Attendance": the range's last day, the same org filters, and the KPI's own filter. */
  const dailyHref = (status: string) => {
    const q = new URLSearchParams(orgQuery(filters).replace('employeeId=', 'onlyEmployeeId='));
    q.set('date', filters.to);
    q.set('status', status);
    return `/workforce/attendance/daily?${q}`;
  };
  const punchRows = data.punchedInRange?.rows ?? null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the per-person list and the per-day fallback have different row shapes
  const punchedDrill: DrillState<any> | null = punchRows
    ? {
        title: '',
        subtitle: `Who punched in each day · ${rangeLabel}`,
        rows: [...punchRows].sort((a, b) => a.date.localeCompare(b.date) || empId(a).localeCompare(empId(b))),
        groupBy: (r) => r.date,
        groupLabel: (k, n) => `${k} · ${n} punched in`,
        columns: people([{ label: 'Department', value: (r) => r.department }, { label: 'In', value: (r) => r.inTime ?? '—' }, { label: 'Out', value: (r) => r.outTime ?? '—' }]),
        emptyMessage: 'Nobody matching the filters punched in during these dates.',
        fullPageHref: dailyHref('__punchedIn'),
        fullPageLabel: 'Open Daily Attendance',
      }
    : data.punchedInRange
      ? chartDrill('', data.punchedInRange.byDay, [{ key: 'date', label: 'Date' }, { key: 'count', label: 'Punched In', align: 'right' }])
      : null;
  const absentDrill: DrillState<NonNullable<typeof absentRows>[number]> | null = absentRows
    ? {
        title: '',
        subtitle: `Employees who did not punch in each day · ${rangeLabel}`,
        rows: [...absentRows].sort((a, b) => a.date.localeCompare(b.date) || empId(a).localeCompare(empId(b))),
        groupBy: (r) => r.date,
        groupLabel: (k, n) => `${k} · ${n} absent / on leave`,
        columns: people([{ label: 'Department', value: (r) => r.department }, { label: 'Status', value: (r) => statusText(r.status) }]),
        emptyMessage: 'Nobody matching the filters was absent or on leave in these dates.',
        fullPageHref: dailyHref('__absentLeave'),
        fullPageLabel: 'Open Daily Attendance',
      }
    : null;
  const pa = data.pendingApprovals;
  const approvalRows = pa
    ? [
        { queue: 'Leave', count: pa.leave, href: '/approvals/workforce/leave' },
        { queue: 'Overtime', count: pa.overtime, href: '/approvals/workforce/overtime' },
        { queue: 'Comp-off', count: pa.compOff, href: '/approvals/workforce/overtime' },
      ]
    : [];
  const approvalsDrill: DrillState<(typeof approvalRows)[number]> | null = pa
    ? {
        title: '',
        subtitle: 'Requests from employees matching the dashboard filters',
        rows: approvalRows,
        columns: [
          { label: 'Queue', value: (r) => r.queue },
          { label: 'Pending', value: (r) => r.count, align: 'right' },
          { label: 'Open', value: (r) => <Link href={r.href} className="font-semibold hover:underline" style={{ color: 'var(--primary)' }}>Open queue →</Link>, align: 'right' },
        ],
        fullPageHref: '/approvals/workforce/leave',
        fullPageLabel: 'Open Leave Approvals',
      }
    : null;
  const joinersDrill: DrillState<(typeof joiners)[number]> = {
    title: '',
    subtitle: `Joined in ${rangeLabel}`,
    rows: joiners,
    columns: people([{ label: 'Department', value: (r) => r.department }, { label: 'Designation', value: (r) => r.designation }, { label: 'Joined', value: (r) => r.joinDate }]),
    emptyMessage: 'Nobody joined in this range.',
    fullPageHref: '/employees',
    fullPageLabel: 'Open Employees',
  };

  return (
    <div className="space-y-5">
      <p className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
        {rangeLabel} · headcount as on {filters.to}
      </p>

      <HideableKpiRow
        className="mb-0"
        columns={4}
        wrapSubtext
        drill={(item) => {
          switch (item.id) {
            case 'headcount':
              return headcountDrill;
            case 'punched':
              return punchedDrill;
            case 'absentpeople':
              return absentDrill;
            case 'approvals':
              return approvalsDrill;
            case 'joiners':
              return joinersDrill;
            case 'attendance':
              return attDrill;
            case 'leave':
              return chartDrill('', lv?.byType ?? [], [{ key: 'leaveType', label: 'Leave Type' }, { key: 'applications', label: 'Applications', align: 'right' }, { key: 'approved', label: 'Approved', align: 'right' }, { key: 'days', label: 'Approved Days', align: 'right' }]);
            case 'exits':
              return chartDrill('', exits, [{ key: 'empId', label: EMP_ID_LABEL }, { key: 'name', label: 'Employee' }, { key: 'department', label: 'Department' }, { key: 'exitDate', label: 'Exit Date' }], { emptyMessage: 'No exits in this range.' });
            case 'payroll':
              return chartDrill('', runs, [{ key: 'label', label: 'Run' }, { key: 'gross', label: 'Gross', format: inrCol, align: 'right' }, { key: 'net', label: 'Net', format: inrCol, align: 'right' }, { key: 'ot', label: 'OT', format: inrCol, align: 'right' }]);
            default:
              return null;
          }
        }}
        items={[
          { id: 'headcount', label: 'Headcount', value: data.headcount.total, icon: Users, subtext: `${deptRows.length} department${deptRows.length === 1 ? '' : 's'} · as on ${filters.to}` },
          {
            id: 'punched',
            label: 'Total Punched In',
            value: data.punchedInRange ? data.punchedInRange.avgPerDay : '—',
            icon: Footprints,
            subtext: data.punchedInRange
              ? `avg a day over ${data.punchedInRange.days} day${data.punchedInRange.days === 1 ? '' : 's'} · ${data.punchedInRange.total.toLocaleString('en-IN')} punch-ins`
              : 'Punch data unavailable',
          },
          {
            id: 'absentpeople',
            label: 'Absent / On Leave',
            value: absentRows ? absentPeople : '—',
            icon: UserX,
            subtext: absentRows ? `${absentDays} absent day${absentDays === 1 ? '' : 's'} · ${leaveDays} on leave` : 'Range too long for a day-by-day list',
            badge: absentRows && absentDays > 0 ? { label: 'Unpaid risk', type: 'warning' } : undefined,
          },
          {
            id: 'attendance',
            label: 'Attendance Rate',
            value: adjRate != null ? `${adjRate}%` : '—',
            icon: CalendarCheck,
            subtext: att ? `${att.present} present of ${adjCounted} working person-days` : 'No attendance in range',
          },
          {
            id: 'approvals',
            label: 'Pending Approvals',
            value: data.pendingApprovals?.total ?? 0,
            icon: ClipboardCheck,
            subtext: data.pendingApprovals ? `${data.pendingApprovals.leave} leave · ${data.pendingApprovals.overtime} OT · ${data.pendingApprovals.compOff} comp-off` : '—',
          },
          {
            id: 'leave',
            label: 'Leave Applications',
            value: lv?.total ?? 0,
            icon: CalendarDays,
            subtext: lv ? `${lv.approved} approved · ${lv.pending} pending · ${lv.rejected} rejected` : '—',
          },
          {
            id: 'exits',
            label: 'Exits',
            value: data.attrition.totalExits12m,
            icon: UserMinus,
            subtext: data.attrition.totalExits12m ? `${data.attrition.rate}% of average headcount` : 'No exits in the range',
          },
          {
            id: 'joiners',
            label: 'New Joiners',
            value: joiners.length,
            icon: UserPlus,
            subtext: joiners.length ? `Joined in the range` : 'Nobody joined in the range',
          },
        ]}
      />

      <DashSection title="Workforce" hint={`Who is on the rolls as on ${filters.to}`} icon={Users}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <HideableChartCard title="Headcount by Department" subtitle={`${data.headcount.total} active employees · as on ${filters.to}`} className="mb-0" height={300}>
          <ReportBarChart data={deptRows} xKey="department" yKey="count" horizontal categoryWidth={150} seriesName="Employees" />
        </HideableChartCard>
        <HideableChartCard title="Gender Split" subtitle="Active employees" className="mb-0" height={300}>
          <ReportDonutChart
            data={(hc?.byGender ?? []).map((g, i) => ({ name: g.gender, value: g.count, color: GENDER_COLORS[g.gender.trim().toLowerCase()] ?? ['#14b8a6', '#f59e0b'][i % 2] }))}
            centerLabel={String(data.headcount.total)}
            centerSubtext="employees"
            showBadges={false}
          />
        </HideableChartCard>
      </div>
      </DashSection>

      <DashSection title="Attendance & Leave" hint={`Person-days and leave applications · ${rangeLabel}`} icon={Activity}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <HideableChartCard title="Attendance by Department" subtitle={`Person-days · ${rangeLabel}`} className="mb-0" height={300} drill={attDrill}>
          <ReportStackedBarChart
            data={attDept}
            xKey="department"
            series={[
              { key: 'present', name: 'Present', color: '#10b981' },
              { key: 'absent', name: 'Absent', color: '#f43f5e' },
              { key: 'leave', name: 'Leave', color: '#f59e0b' },
            ]}
          />
        </HideableChartCard>
        <HideableChartCard title="Leave by Type" subtitle={`Applications overlapping ${rangeLabel}`} className="mb-0" height={300}>
          <ReportBarChart data={lv?.byType ?? []} xKey="leaveType" yKey="applications" horizontal categoryWidth={130} seriesName="Applications" />
        </HideableChartCard>
      </div>
      </DashSection>

      <DashSection title="Movement & Cost" hint="Exits and what the payroll runs cost" icon={TrendingUp}>
      <div className="grid gap-5 lg:grid-cols-2">
        <HideableChartCard
          title="Exits by Month"
          subtitle={`${data.attrition.totalExits12m} exit${data.attrition.totalExits12m === 1 ? '' : 's'} in the range`}
          className="mb-0"
          drill={chartDrill('Exits in the range', exits, [{ key: 'empId', label: EMP_ID_LABEL }, { key: 'name', label: 'Employee' }, { key: 'department', label: 'Department' }, { key: 'exitDate', label: 'Exit Date' }], { emptyMessage: 'No exits in this range.' })}
        >
          <ReportAreaChart data={data.attrition.months} xKey="label" yKey="exits" seriesName="Exits" color="#f43f5e" />
        </HideableChartCard>
        <HideableChartCard
          title="Salary Cost Trend"
          subtitle={run ? `Total earnings per payroll run · latest ${run.label} (${run.status}, ${run.totalLines} employees, ${run.holdLines} on hold)` : 'No payroll run in the range'}
          className="mb-0"
          action={<Landmark size={14} aria-hidden="true" style={{ color: 'var(--text-muted)' }} />}
        >
          <ReportAreaChart
            data={runs.map((r) => ({ label: r.label, earnings: r.totalEarnings ?? r.gross, net: r.net }))}
            xKey="label"
            yKey="earnings"
            seriesName="Earnings"
            valueFormatter={inr}
            axisFormatter={inrShort}
          />
        </HideableChartCard>
      </div>
      </DashSection>
    </div>
  );
}
