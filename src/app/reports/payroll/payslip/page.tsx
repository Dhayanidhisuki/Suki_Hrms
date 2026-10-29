/**
 * Reports > Payroll > Payslip Report — every active employee for the
 * selected month, with a PDF download icon per row producing that
 * employee's "Time Card / Salary Slip (FORM-25B)" payslip, matching the
 * company's paper format exactly. Sourced from an already-calculated
 * PayrollLine — never recomputes payroll.
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, PageHeader, SearchableSelect, SectionCard, StatusBadge, useToast } from '@/components/ui';
import { ReportDonutCard, BREAKDOWN_GOOD, BREAKDOWN_MUTED } from '@/components/ui/ReportBreakdown';
import Icon from '@/components/layout/NavIcons';
import { downloadUrl } from '@/lib/downloadUrl';
import { useTableFilters, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';

interface PayslipSummaryRow {
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  department: string | null;
  designation: string | null;
  netPay: number | null;
  hasPayslip: boolean;
  /** 'YYYY-MM' — the month this row was fetched for (the report can span several). */
  period: string;
}

const MAX_RANGE_MONTHS = 12;

const MONTH_OPTIONS = [
  { value: 1, label: 'January' }, { value: 2, label: 'February' }, { value: 3, label: 'March' },
  { value: 4, label: 'April' }, { value: 5, label: 'May' }, { value: 6, label: 'June' },
  { value: 7, label: 'July' }, { value: 8, label: 'August' }, { value: 9, label: 'September' },
  { value: 10, label: 'October' }, { value: 11, label: 'November' }, { value: 12, label: 'December' },
];

export default function PayslipReportPage() {
  const now = new Date();
  const [year, setYear] = usePersistedState('year', now.getFullYear());
  const [month, setMonth] = usePersistedState('month', now.getMonth() + 1);
  const [toYear, setToYear] = usePersistedState('toYear', now.getFullYear());
  const [toMonth, setToMonth] = usePersistedState('toMonth', now.getMonth() + 1);
  const [search, setSearch] = usePersistedState('search', '');
  const [rows, setRows] = useState<PayslipSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const yearOptions = (() => {
    const y = now.getFullYear();
    return [y - 2, y - 1, y, y + 1];
  })();

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const loadData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      // From / To month → every month in between (capped), one request each.
      const start = year * 12 + (month - 1);
      const end = Math.max(start, Math.min(toYear * 12 + (toMonth - 1), start + MAX_RANGE_MONTHS - 1));
      const periods = Array.from({ length: end - start + 1 }, (_, i) => {
        const idx = start + i;
        return { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
      });
      const results = await Promise.all(
        periods.map(async ({ y, m }) => {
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
  }, [year, month, toYear, toMonth, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const downloadPdf = (employeeId: number, period: string) => {
    const [py, pm] = period.split('-');
    const qs = new URLSearchParams({ year: py, month: String(Number(pm)), employeeId: String(employeeId), format: 'pdf' });
    downloadUrl(`/api/reports/payroll/payslip?${qs.toString()}`);
  };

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
        { value: 'processed', label: 'Processed', test: (r) => r.hasPayslip },
        { value: 'none', label: 'No Payroll', test: (r) => !r.hasPayslip },
      ],
    },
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
    return {
      status: [
        { name: 'Processed', value: withPayslip, color: BREAKDOWN_GOOD },
        { name: 'No Payroll', value: displayRows.length - withPayslip, color: BREAKDOWN_MUTED },
      ],
      department: count((r) => r.department),
      designation: count((r) => r.designation),
      unit: directory.byId.size > 0 ? count((r) => directory.byId.get(r.employeeId)?.unit) : [],
    };
  }, [displayRows, directory]);

  const rangeCount = (() => {
    const start = year * 12 + (month - 1);
    return Math.min(Math.max(toYear * 12 + (toMonth - 1) - start + 1, 1), MAX_RANGE_MONTHS);
  })();

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Reports"
        title="Payslip Report"
        description="Every active employee for the selected month — download each FORM-25B payslip as a PDF."
      />

      <SectionCard>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>From Month</label>
            <SearchableSelect
              value={month}
              options={MONTH_OPTIONS}
              onChange={(v) => { if (v !== '') setMonth(Number(v)); }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>From Year</label>
            <SearchableSelect
              value={year}
              options={yearOptions.map((y) => ({ value: y, label: String(y) }))}
              onChange={(v) => { if (v !== '') setYear(Number(v)); }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>To Month</label>
            <SearchableSelect
              value={toMonth}
              options={MONTH_OPTIONS}
              onChange={(v) => { if (v !== '') setToMonth(Number(v)); }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>To Year</label>
            <SearchableSelect
              value={toYear}
              options={yearOptions.map((y) => ({ value: y, label: String(y) }))}
              onChange={(v) => { if (v !== '') setToYear(Number(v)); }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Search</label>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`${EMP_ID_LABEL} / Name`}
              className="form-control"
            />
          </div>
        </div>
        <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
          Showing {rangeCount} month{rangeCount === 1 ? '' : 's'} (up to {MAX_RANGE_MONTHS}). Set To equal to From for a single month.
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
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3" style={{ borderColor: 'var(--border-main)' }}>
          {tableFilters.controls}
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                <Th>Month</Th>
                <Th>{EMP_ID_LABEL}</Th>
                <Th>Employee</Th>
                <Th>Department</Th>
                <Th>Designation</Th>
                <ThRight>Net Pay</ThRight>
                <Th>Status</Th>
                <Th>{null}</Th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>Loading...</td></tr>
              ) : error ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8">
                    <Alert tone="danger" className="justify-center">{error}</Alert>
                  </td>
                </tr>
              ) : displayRows.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-8 text-center" style={{ color: 'var(--text-muted)' }}>No employees found.</td></tr>
              ) : (
                displayRows.map((r, i) => (
                  <tr key={`${r.employeeId}-${r.period}`} style={{ borderTop: '1px solid var(--border-main)', backgroundColor: i % 2 === 1 ? 'var(--bg-subtle)' : undefined }}>
                    <Td>{formatMonthKey(r.period)}</Td>
                    <Td>{r.employeeCode}</Td>
                    <Td>{r.employeeName}</Td>
                    <Td>{r.department ?? ''}</Td>
                    <Td>{r.designation ?? ''}</Td>
                    <TdRight>{r.netPay !== null ? r.netPay.toFixed(2) : '—'}</TdRight>
                    <td className="px-4 py-1.5">
                      <StatusBadge tone={r.hasPayslip ? 'success' : 'neutral'}>
                        {r.hasPayslip ? 'Processed' : 'No Payroll'}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-1.5">
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => downloadPdf(r.employeeId, r.period)}
                        disabled={!r.hasPayslip}
                        title={r.hasPayslip ? 'Download payslip PDF' : 'No processed payroll for this month'}
                        aria-label={r.hasPayslip ? 'Download payslip PDF' : 'No processed payroll for this month'}
                        leftIcon={<Icon name="download" size={13} />}
                      />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return <th className="whitespace-nowrap px-4 py-2.5 text-left text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>{children}</th>;
}
function ThRight({ children }: { children: React.ReactNode }) {
  return <th className="whitespace-nowrap px-4 py-2.5 text-right text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>{children}</th>;
}
function Td({ children }: { children: React.ReactNode }) {
  return <td className="whitespace-nowrap px-4 py-2" style={{ color: 'var(--text-primary)' }}>{children}</td>;
}
function TdRight({ children }: { children: React.ReactNode }) {
  return <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums" style={{ color: 'var(--text-primary)' }}>{children}</td>;
}
