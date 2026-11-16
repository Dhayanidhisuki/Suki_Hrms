/**
 * Reports > Payroll > Payslip Report — every active employee for the
 * selected month, with a PDF download icon per row producing that
 * employee's "Time Card / Salary Slip (FORM-25B)" payslip, matching the
 * company's paper format exactly. Sourced from an already-calculated
 * PayrollLine — never recomputes payroll.
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PeriodBadge, Alert, Button, DataTable, PageHeader, PreviewButton, SectionCard, StatusBadge, useToast, type Column } from '@/components/ui';
import { ReportDonutCard, BREAKDOWN_GOOD, BREAKDOWN_MUTED, BREAKDOWN_WARN } from '@/components/ui/ReportBreakdown';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { useTableFilters, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';
import { DateRangePicker, Slot } from '@/components/dashboard/filters/DashboardFilterBar';
import { datePresets, isoDate, monthsInRange } from '@/components/dashboard/filters/useDashboardFilters';
import { CalendarDays, Search } from 'lucide-react';

interface PayslipSummaryRow {
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  department: string | null;
  designation: string | null;
  netPay: number | null;
  hasPayslip: boolean;
  /** Why there's no payroll line this month — null when processed. */
  noPayrollReason: string | null;
  onHold: boolean;
  holdReason: string | null;
  /** 'YYYY-MM' — the month this row was fetched for (the report can span several). */
  period: string;
}

const MAX_RANGE_MONTHS = 12;

/** Groups the dated reason text into a few filterable buckets. */
function reasonGroup(reason: string | null): string | null {
  if (!reason) return null;
  if (reason.startsWith('No payroll run')) return 'No payroll run yet';
  if (reason.startsWith('Joins')) return 'Joins after the month';
  if (reason.includes('before this month')) return 'Left before the month';
  if (reason.includes('Full & Final')) return 'Left during the month';
  if (reason.startsWith('No salary')) return 'No salary structure';
  if (reason.startsWith('No attendance')) return 'No attendance';
  if (reason.startsWith('Attendance')) return 'Attendance not finalised / verified';
  return 'Not in the payroll run';
}

// One employee's FORM-25B payslip PDF for a 'YYYY-MM' period — the Download and the Preview use the same URL.
const payslipUrl = (employeeId: number, period: string) => {
  const [py, pm] = period.split('-');
  const qs = new URLSearchParams({ year: py, month: String(Number(pm)), employeeId: String(employeeId), format: 'pdf' });
  return `/api/reports/payroll/payslip?${qs.toString()}`;
};
const downloadPdf = (employeeId: number, period: string) => downloadUrl(payslipUrl(employeeId, period));

export default function PayslipReportPage() {
  // Same Date control as the Dashboard (quick picks + From / To). The payslip
  // API is monthly, so every calendar month the range touches is fetched.
  const now = new Date();
  const [from, setFrom] = usePersistedState('from', isoDate(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = usePersistedState('to', isoDate(now));
  const [search, setSearch] = usePersistedState('search', '');
  const [rows, setRows] = useState<PayslipSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const presets = datePresets();
  const presetKey = presets.find((p) => p.from === from && p.to === to)?.key ?? 'custom';
  const thisMonth = presets.find((p) => p.key === 'month')!;
  const dateActive = presetKey !== 'month';
  const periods = useMemo(() => monthsInRange(from, to).slice(0, MAX_RANGE_MONTHS), [from, to]);

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const loadData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const results = await Promise.all(
        periods.map(async ({ year: y, month: m }) => {
          const qs = new URLSearchParams({ year: String(y), month: String(m) });
          const res = await fetch(`/api/reports/payroll/payslip?${qs.toString()}`);
          const json = await res.json().catch(() => null);
          if (!res.ok) throw new Error(json?.error ?? 'Failed to load');
          const period = `${y}-${String(m).padStart(2, '0')}`;
          return ((json?.data ?? []) as Omit<PayslipSummaryRow, 'period'>[]).map((r) => ({ ...r, period }));
        }),
      );
      if (seq !== fetchSeqRef.current) return;
      setRows(results.flat());
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const message = err instanceof Error ? err.message : 'Failed to load';
      setError(message);
      toast.error(message);
      setRows([]);
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [periods, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const searchedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.employeeCode.toLowerCase().includes(q) || r.employeeName.toLowerCase().includes(q));
  }, [rows, search]);

  // Department / designation come from the row; employee type from the employee directory.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<PayslipSummaryRow>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    ...(directory.byId.size > 0
      ? ([
          { key: 'employeeType', label: 'Employee Types', get: (r) => directory.byId.get(r.employeeId)?.employeeType },
          { key: 'unit', label: 'Units', get: (r) => directory.byId.get(r.employeeId)?.unit },
        ] as FilterDef<PayslipSummaryRow>[])
      : []),
    { key: 'month', label: 'Months', get: (r) => r.period, format: formatMonthKey, sort: 'desc' },
    {
      key: 'netBand',
      label: 'Net Pay',
      options: [
        { value: 'zero', label: 'Zero / no pay', test: (r) => !r.netPay },
        { value: 'lt25', label: 'Under ₹25,000', test: (r) => !!r.netPay && r.netPay < 25000 },
        { value: '25to50', label: '₹25,000 – ₹50,000', test: (r) => !!r.netPay && r.netPay >= 25000 && r.netPay < 50000 },
        { value: 'gt50', label: 'Above ₹50,000', test: (r) => !!r.netPay && r.netPay >= 50000 },
      ],
    },
    {
      key: 'payslip',
      label: 'Payslip Status',
      options: [
        { value: 'processed', label: 'Processed', test: (r) => r.hasPayslip && !r.onHold },
        { value: 'hold', label: 'On Hold', test: (r) => r.onHold },
        { value: 'none', label: 'No Payroll', test: (r) => !r.hasPayslip },
      ],
    },
    { key: 'reason', label: 'Reasons', get: (r) => (r.onHold ? 'On hold' : reasonGroup(r.noPayrollReason)) },
  ], [directory]);
  const tableFilters = useTableFilters(searchedRows, filterDefs);
  const displayRows = tableFilters.filtered;

  const chartData = useMemo(() => {
    const count = (get: (r: PayslipSummaryRow) => string | null | undefined) => {
      const m = new Map<string, number>();
      for (const r of displayRows) {
        const k = (get(r) ?? '').trim() || 'Unassigned';
        m.set(k, (m.get(k) ?? 0) + 1);
      }
      return [...m.entries()].map(([name, value]) => ({ name, value }));
    };
    const withPayslip = displayRows.filter((r) => r.hasPayslip).length;
    const held = displayRows.filter((r) => r.onHold).length;
    return {
      status: [
        { name: 'Processed', value: withPayslip - held, color: BREAKDOWN_GOOD },
        { name: 'On Hold', value: held, color: BREAKDOWN_WARN },
        { name: 'No Payroll', value: displayRows.length - withPayslip, color: BREAKDOWN_MUTED },
      ],
      department: count((r) => r.department),
      designation: count((r) => r.designation),
      unit: directory.byId.size > 0 ? count((r) => directory.byId.get(r.employeeId)?.unit) : [],
    };
  }, [displayRows, directory]);

  const rangeCount = periods.length;

  const columns = useMemo<Column<PayslipSummaryRow>[]>(() => [
    { key: 'period', label: 'Month', sortable: true, render: (r) => formatMonthKey(r.period) },
    { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true },
    { key: 'employeeName', label: 'Employee', sortable: true },
    { key: 'department', label: 'Department', sortable: true, render: (r) => r.department ?? '' },
    { key: 'designation', label: 'Designation', sortable: true, render: (r) => r.designation ?? '' },
    { key: 'netPay', label: 'Net Pay', numeric: true, sortable: true, numericValue: (r) => r.netPay ?? 0, render: (r) => (r.netPay !== null ? r.netPay.toFixed(2) : '—') },
    {
      key: 'hasPayslip',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={r.onHold ? 'warning' : r.hasPayslip ? 'success' : 'neutral'}>
          {r.onHold ? 'On Hold' : r.hasPayslip ? 'Processed' : 'No Payroll'}
        </StatusBadge>
      ),
    },
    {
      key: 'noPayrollReason',
      label: 'Reason',
      sortable: true,
      render: (r) => {
        const why = r.noPayrollReason ?? (r.onHold ? `Pay on hold — ${r.holdReason}` : null);
        return why
          ? <span className="text-xs" style={{ color: r.onHold ? 'var(--color-warning)' : 'var(--text-secondary)' }}>{why}</span>
          : <span style={{ color: 'var(--text-muted)' }}>—</span>;
      },
    },
    {
      key: 'download',
      label: '',
      icon: false,
      render: (r) => (
        <div className="flex items-center justify-end gap-1">
          <PreviewButton
            variant="secondary"
            size="xs"
            iconOnly
            label={r.hasPayslip ? 'Preview payslip PDF' : 'No processed payroll for this month'}
            source={payslipUrl(r.employeeId, r.period)}
            disabled={!r.hasPayslip}
            title={`Payslip — ${r.employeeName} · ${formatMonthKey(r.period)}`}
            fileName={`payslip-${r.employeeCode}-${r.period}.pdf`}
          />
          <Button
            variant="secondary"
            size="xs"
            onClick={() => downloadPdf(r.employeeId, r.period)}
            disabled={!r.hasPayslip}
            title={r.hasPayslip ? 'Download payslip PDF' : 'No processed payroll for this month'}
            aria-label={r.hasPayslip ? 'Download payslip PDF' : 'No processed payroll for this month'}
            leftIcon={<Icon name="download" size={13} />}
          />
        </div>
      ),
    },
  ], []);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Payslip Report"
        description="Every active employee for the selected month — download each FORM-25B payslip as a PDF."
        actions={<PeriodBadge kind="monthly" label="Monthly · each month in the range" title="Payslips are monthly — every calendar month the Date range touches is listed. There are no weekly or daily payslips." />}
      />

      {/* z-20: the Date popover must open over the cards below, as on the Dashboard's sticky filter bar. */}
      <SectionCard className="relative z-20">
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(22rem,1.7fr)_minmax(0,1fr)]">
          <Slot icon={CalendarDays} label="Date" active={dateActive} onClear={() => { setFrom(thisMonth.from); setTo(thisMonth.to); }}>
            <DateRangePicker
              from={from}
              to={to}
              presetKey={presetKey}
              presets={presets}
              maxDate={null}
              onChange={(f, t) => { setFrom(f); setTo(t); }}
            />
          </Slot>
          <Slot icon={Search} label="Search">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`${EMP_ID_LABEL} / Name`}
              className="form-control h-9"
            />
          </Slot>
        </div>
        <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          Payslips are monthly — showing {rangeCount} month{rangeCount === 1 ? '' : 's'} the range touches (up to {MAX_RANGE_MONTHS}).
        </p>
      </SectionCard>

      {!loading && !error && displayRows.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <ReportDonutCard title="Payslip Status" subtitle="Processed vs no payroll" data={chartData.status} centerSubtext="payslips" />
          <ReportDonutCard title="By Department" subtitle="Payslips per department" data={chartData.department} centerSubtext="payslips" />
          <ReportDonutCard title="By Designation" subtitle="Payslips per designation" data={chartData.designation} centerSubtext="payslips" />
          <ReportDonutCard title="By Unit" subtitle="Payslips per branch / unit" data={chartData.unit} centerSubtext="payslips" />
        </div>
      )}

      <SectionCard title="Employees" count={displayRows.length} flush>
        {error ? (
          <div className="px-4 py-8">
            <Alert tone="danger" className="justify-center">{error}</Alert>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={displayRows}
            rowKey={(r) => `${r.employeeId}-${r.period}`}
            loading={loading}
            filters={tableFilters.controls}
            clientPaging
            zebra
            emptyMessage="No employees found."
          />
        )}
      </SectionCard>
    </div>
  );
}
