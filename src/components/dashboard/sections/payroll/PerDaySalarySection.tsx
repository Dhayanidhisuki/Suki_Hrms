/**
 * Payroll Overview — Per Day Salary
 *
 * Gross and net salary due per day from attendance, for the dashboard's own
 * Date range and Unit / Department / Shift / Employee filters, narrowed further
 * by Sub-department / Designation / Employee type / Status here.
 * Reads GET /api/dashboard/per-day-salary. View and Excel only — nothing is
 * paid from here, and month-end payroll stays the final figure.
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Banknote, CalendarDays, Download, Users, Wallet } from 'lucide-react';
import { Alert, Button, DataTable, OverlayModal, Spinner, StatusBadge, useToast, type Column } from '@/components/ui';
import { DashSection, HideableChartCard, HideableKpiRow } from '@/components/dashboard/hide/Hideable';
import { datePresets, orgQuery, useDashboardFilters } from '@/components/dashboard/filters/useDashboardFilters';
import type { DashboardSectionProps } from '@/components/dashboard/filters/DashboardSectionsPage';
import { ReportBarChart } from '@/components/ui/ReportCharts';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { exportReportXlsx } from '@/lib/reportXlsx';
import { salaryRangeTitle } from '@/lib/payroll/perDaySalary';
import { inr, inrShort } from '@/lib/payrollSummaryTypes';

interface DayPay {
  /** "YYYY-MM-DD", or the salary month "YYYY-MM" when the range is too long to list days. */
  date: string;
  status: string | null;
  share: number;
  gross: number;
  net: number;
  inProgress?: boolean;
}

interface Row {
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  name: string;
  department: string | null;
  subDepartment: string | null;
  designation: string | null;
  unit: string | null;
  employeeType: string | null;
  wageType: string;
  salary: 'set' | 'zero' | 'none';
  perDay: number;
  paidDays: number;
  noRecord: number;
  inProgress: number;
  gross: number;
  net: number;
  estimated: boolean;
  status: string;
  days: DayPay[];
}

interface CycleInfo {
  year: number;
  month: number;
  from: string;
  to: string;
  days: number;
  label: string;
}

interface Payload {
  from: string;
  to: string;
  cycles: CycleInfo[];
  current: CycleInfo;
  previous: CycleInfo;
  dayWise: boolean;
  data: Row[];
}

// The rows already follow the dashboard's Department, so Sub-departments do too.
const JOB_DEFS: FilterDef<Row>[] = [
  { key: 'pds-sub-department', label: 'Sub-departments', get: (r) => r.subDepartment },
  { key: 'pds-designation', label: 'Designations', get: (r) => r.designation },
  { key: 'pds-employee-type', label: 'Employee types', get: (r) => r.employeeType },
  { key: 'pds-status', label: 'Statuses', get: (r) => r.status },
];

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthLabel = (key: string) => new Date(`${key}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const STATUS_LABEL: Record<string, string> = { WeeklyOff: 'Weekly off', HalfDay: 'Half day', MissingPunch: 'Missing punch', OnDuty: 'On duty', LOP: 'Loss of pay' };
const statusLabel = (status: string | null) => (status ? STATUS_LABEL[status] ?? status : 'No record');
const SALARY_FLAG = { none: 'No salary set', zero: 'Salary is ₹0' } as const;
/** Nothing earned yet only because today is still running. */
const onlyInProgress = (r: Row) => r.inProgress > 0 && r.paidDays === 0 && r.salary === 'set';

export function PerDaySalarySection({ filters }: DashboardSectionProps) {
  const toast = useToast();
  const oq = orgQuery(filters);
  const { setRange } = useDashboardFilters();
  const { from, to } = filters;
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Row | null>(null);
  const [search, setSearch] = useState('');
  const [exporting, setExporting] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/dashboard/per-day-salary?from=${from}&to=${to}${oq ? `&${oq}` : ''}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not load salary');
      if (mine === seq.current) {
        setData(json);
        setError(null);
      }
    } catch (err) {
      if (mine === seq.current) {
        setData(null);
        setError(err instanceof Error ? err.message : 'Could not load salary');
      }
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [from, to, oq]);

  useEffect(() => {
    void load();
  }, [load]);

  const all = useMemo(() => data?.data ?? [], [data]);
  const jobFilter = useTableFilters(all, JOB_DEFS);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return jobFilter.filtered;
    return jobFilter.filtered.filter((r) => r.name.toLowerCase().includes(q) || empId(r).toLowerCase().includes(q));
  }, [jobFilter.filtered, search]);

  const byDate = useMemo(() => {
    const map = new Map<string, { date: string; gross: number; net: number; people: number }>();
    for (const r of rows) {
      for (const d of r.days) {
        const b = map.get(d.date) ?? { date: d.date, gross: 0, net: 0, people: 0 };
        b.gross += d.gross;
        b.net += d.net;
        if (d.share > 0 && r.salary === 'set') b.people += 1;
        map.set(d.date, b);
      }
    }
    return [...map.values()]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((b) => ({ ...b, gross: Math.round(b.gross * 100) / 100, net: Math.round(b.net * 100) / 100, label: data?.dayWise === false ? monthLabel(b.date) : shortDate(b.date) }));
  }, [rows, data]);

  const totals = useMemo(
    () => ({
      gross: rows.reduce((s, r) => s + r.gross, 0),
      net: rows.reduce((s, r) => s + r.net, 0),
      paidDays: rows.reduce((s, r) => s + r.paidDays, 0),
      noRecord: rows.reduce((s, r) => s + r.noRecord, 0),
      inProgress: rows.reduce((s, r) => s + r.inProgress, 0),
      noSalary: rows.filter((r) => r.salary === 'none').length,
      zeroSalary: rows.filter((r) => r.salary === 'zero').length,
      estimated: rows.some((r) => r.estimated),
      daily: rows.some((r) => r.wageType === 'daily'),
    }),
    [rows]
  );

  const columns = useMemo<Column<Row>[]>(
    () => [
      { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, render: (r) => empId(r), sortValue: (r) => empId(r) },
      { key: 'name', label: 'Employee', sortable: true },
      { key: 'department', label: 'Department', sortable: true, render: (r) => r.department ?? '—' },
      { key: 'subDepartment', label: 'Sub-department', sortable: true, render: (r) => r.subDepartment ?? '—' },
      { key: 'designation', label: 'Designation', sortable: true, render: (r) => r.designation ?? '—' },
      { key: 'unit', label: 'Unit', sortable: true, render: (r) => r.unit ?? '—' },
      { key: 'employeeType', label: 'Type', sortable: true, render: (r) => r.employeeType ?? '—' },
      { key: 'perDay', label: 'Per day', numeric: true, sortable: true, render: (r) => (r.salary === 'set' ? inr(r.perDay) : <StatusBadge tone="warning">{SALARY_FLAG[r.salary]}</StatusBadge>) },
      { key: 'paidDays', label: 'Paid days', numeric: true, sortable: true, render: (r) => (onlyInProgress(r) ? <StatusBadge tone="info">In progress</StatusBadge> : r.paidDays) },
      { key: 'gross', label: 'Gross', numeric: true, sortable: true, render: (r) => (onlyInProgress(r) ? '—' : inr(r.gross)), numericValue: (r) => r.gross },
      { key: 'net', label: 'Net', numeric: true, sortable: true, render: (r) => (onlyInProgress(r) ? '—' : `${inr(r.net)}${r.estimated ? ' *' : ''}`), numericValue: (r) => r.net },
      { key: 'status', label: 'Status', sortable: true, render: (r) => <StatusBadge tone={r.status === 'Credited' ? 'success' : /Hold/.test(r.status) ? 'danger' : r.status === 'Not processed' ? 'neutral' : 'info'}>{r.status}</StatusBadge> },
    ],
    []
  );

  // Every label below follows the dates picked — nothing is worded for one day.
  const today = new Date().toLocaleDateString('en-CA');
  const named = [
    ...datePresets(),
    ...(data ? [{ label: 'This cycle', from: data.current.from, to: data.current.to }, { label: 'Last cycle', from: data.previous.from, to: data.previous.to }] : []),
  ];
  const title = salaryRangeTitle(from, to, named, today);
  const dayWise = data?.dayWise !== false;
  const dayCount = data ? Math.round((Date.parse(data.to) - Date.parse(data.from)) / 86_400_000) + 1 : 0;
  const daysText = `${dayCount} day${dayCount === 1 ? '' : 's'}`;
  const rangeLabel = data ? (data.from === data.to ? longDate(data.from) : `${longDate(data.from)} – ${longDate(data.to)}`) : '';
  const exportExcel = async () => {
    if (!rows.length) {
      toast.error('There is nothing to export for this selection.');
      return;
    }
    setExporting(true);
    try {
      const head = [EMP_ID_LABEL, 'Employee', 'Department', 'Sub-department', 'Designation', 'Unit', 'Employee type', 'Per day', 'Paid days', 'Gross', 'Net', 'Net is', 'Status'];
      const body = rows.map((r) => [
        empId(r), r.name, r.department, r.subDepartment, r.designation, r.unit, r.employeeType,
        r.salary === 'set' ? r.perDay : SALARY_FLAG[r.salary], r.paidDays, r.gross, r.net, r.estimated ? 'Estimated' : 'From payroll', r.status,
        ...byDate.map((b) => r.days.find((d) => d.date === b.date)?.gross ?? null),
      ]);
      const total = ['TOTAL', null, null, null, null, null, null, null, totals.paidDays, Math.round(totals.gross * 100) / 100, Math.round(totals.net * 100) / 100, null, null, ...byDate.map((b) => b.gross)];
      await exportReportXlsx([...head, ...byDate.map((b) => `${b.label} gross`)], [...body, total], {
        title: `${title.replace(' · ', ' - ')} (${shortDate(data?.from ?? from)} to ${shortDate(data?.to ?? to)})`,
        subtitle: `${rangeLabel} · Salary cycle: ${data?.cycles.map((c) => c.label).join('; ')} · Estimate from attendance, salary only`,
        filters: [...jobFilter.active, ...(search.trim() ? [{ label: 'Search', value: search.trim() }] : [])],
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not export');
    } finally {
      setExporting(false);
    }
  };

  // The cycle still running is picked up to today, like the dashboard's own presets.
  const pick = (c: CycleInfo) => setRange(c.from, c.to > today ? today : c.to);

  return (
    <DashSection title={title} hint={data && dayCount > 0 ? `Salary due for ${daysText}, from attendance` : 'Salary due from attendance'} icon={CalendarDays}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          {data ? `${rangeLabel} · ${data.cycles.length > 3 ? `${data.cycles.length} salary cycles` : `Salary cycle: ${data.cycles.map((x) => `${x.label} (${x.days} days)`).join(' · ')}`}` : ''}
        </p>
        <div className="flex flex-wrap gap-2" data-export-skip>
          {data && (
            <>
              <Button variant="secondary" size="sm" onClick={() => pick(data.current)}>This cycle</Button>
              <Button variant="secondary" size="sm" onClick={() => pick(data.previous)}>Last cycle</Button>
            </>
          )}
          <Button variant="secondary" size="sm" loading={exporting} disabled={loading || !rows.length} onClick={() => void exportExcel()}>
            <Download size={14} aria-hidden="true" /> Export Excel
          </Button>
        </div>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !data ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : data ? (
        <>
          <HideableKpiRow
            className="mb-0"
            items={[
              { id: 'gross', label: 'Gross Payable', value: inrShort(totals.gross), icon: Wallet, subtext: inr(totals.gross) },
              { id: 'net', label: 'Net Payable', value: inrShort(totals.net), icon: Banknote, subtext: totals.paidDays === 0 ? (totals.inProgress > 0 ? 'Today is still in progress' : 'No paid days') : totals.estimated ? 'Part is estimated (*)' : 'Deductions from payroll' },
              ...(dayCount > 1
                ? [{ id: 'average', label: 'Average per Day', value: inrShort(totals.gross / dayCount), icon: CalendarDays, subtext: `Gross · ${daysText}` }]
                : []),
              {
                id: 'people',
                label: 'Employees',
                value: rows.length,
                icon: Users,
                subtext: totals.noSalary + totals.zeroSalary ? undefined : totals.paidDays === 0 && totals.inProgress > 0 ? `${totals.inProgress} in progress today` : `${totals.paidDays} paid days`,
                badge: totals.noSalary + totals.zeroSalary ? { label: `${totals.noSalary + totals.zeroSalary} without salary`, type: 'warning' } : undefined,
              },
            ]}
          />

          {byDate.length > 1 && <HideableChartCard title={`${dayWise ? 'Day-wise' : 'Month-wise'} Amount · ${daysText}`} subtitle={`Gross · ${rangeLabel}`} className="mb-0" height={260}>
            <ReportBarChart data={byDate} xKey="label" yKey="gross" seriesName="Gross" valueFormatter={inr} axisFormatter={inrShort} />
          </HideableChartCard>}

          <DataTable
            columns={columns}
            data={rows}
            loading={loading}
            rowKey={(r) => r.employeeId}
            searchValue={search}
            searchPlaceholder="Search employee"
            onSearchChange={setSearch}
            filters={jobFilter.controls}
            clientPaging
            onRowClick={setOpen}
          />

          <ul className="list-disc space-y-1 pl-5 text-xs" style={{ color: 'var(--text-muted)' }}>
            <li>Estimate from attendance up to today, salary only: no overtime, late or early cuts, or additions. Month-end payroll is the final figure.</li>
            <li>Net = gross less PF, ESI, PT, TDS and loan EMI. * means the month has no payroll yet, so these are estimated.</li>
            {totals.inProgress > 0 && <li>Today is in progress for {totals.inProgress} employee{totals.inProgress === 1 ? '' : 's'} (no punch-out yet). It is counted once the day is complete.</li>}
            {totals.zeroSalary > 0 && <li>{totals.zeroSalary} employee{totals.zeroSalary === 1 ? ' has' : 's have'} a salary that comes to ₹0 on these dates. Check their salary structure.</li>}
            {totals.noRecord > 0 && <li>{totals.noRecord} working day(s) have no attendance yet and are not counted.</li>}
            {totals.daily && <li>Weekly offs and holidays are not paid to daily-wage staff here; month-end payroll counts them as paid.</li>}
          </ul>
        </>
      ) : null}

      <OverlayModal open={open !== null} onClose={() => setOpen(null)} title={open ? `${open.name} — ${empId(open)}` : ''} subtitle={open ? `${open.paidDays} paid days · Gross ${inr(open.gross)} · Net ${inr(open.net)}${open.estimated ? ' *' : ''}` : undefined} size="lg">
        {open && (
          <div className="pb-4">
            <DataTable
              columns={[
                { key: 'date', label: dayWise ? 'Date' : 'Salary month', render: (d: DayPay) => (dayWise ? longDate(d.date) : monthLabel(d.date)) },
                ...(dayWise ? [{ key: 'status', label: 'Attendance', render: (d: DayPay) => (d.inProgress ? 'In progress' : statusLabel(d.status)) }] : []),
                { key: 'share', label: dayWise ? 'Paid' : 'Paid days', numeric: true },
                { key: 'gross', label: 'Gross', numeric: true, render: (d: DayPay) => inr(d.gross) },
                { key: 'net', label: 'Net', numeric: true, render: (d: DayPay) => inr(d.net) },
              ]}
              data={open.days}
              rowKey={(d) => d.date}
            />
          </div>
        )}
      </OverlayModal>
    </DashSection>
  );
}
