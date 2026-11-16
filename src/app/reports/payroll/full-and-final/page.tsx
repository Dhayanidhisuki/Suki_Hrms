/**
 * F&F Settlement Register.
 *
 * One row per settlement in a last-working-day range, with the component
 * breakdown behind the net. Figures are the stored settlement columns, never
 * recalculated, so the register always agrees with what was approved and paid.
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, DataTable, ExportExcelButton, PageHeader, PreviewButton, SearchableSelect, SectionCard, StatusBadge, Spinner, xlsxPreviewSource,
  type BadgeTone, type Column,
} from '@/components/ui';
import type { Cell } from '@/lib/reportXlsx';
import { FNF_STATUS_TONE } from '@/lib/fnf/workflow';
import { ReportChartCard, ReportDonutChart } from '@/components/ui/ReportCharts';
import { ReportShareBar } from '@/components/ui/ReportRanked';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import DateInput from '@/components/ui/DateInput';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';

interface Row {
  // DataTable keys rows by `id`; the register's identity is the settlement.
  id: number;
  settlementId: number;
  employeeCode: string;
  employeeName: string;
  designation: string | null;
  department: string | null;
  exitType: string | null;
  lastWorkingDay: string;
  status: string;
  unpaidSalary: number;
  leaveEncashment: number;
  gratuity: number;
  bonusProportion: number;
  arrearsAmount: number;
  incentiveAmount: number;
  otherPayments: number;
  noticePay: number;
  loanRecovery: number;
  assetRecovery: number;
  tdsDeduction: number;
  pfDeduction: number;
  esiDeduction: number;
  ptDeduction: number;
  otherDeductions: number;
  totalPayable: number;
  totalRecovery: number;
  netPayable: number;
  paymentDate: string | null;
}

interface Totals { count: number; totalPayable: number; totalRecovery: number; netPayable: number }

const STATUSES = [
  'pending', 'calculated', 'pending_manager', 'submitted', 'approved',
  'finance_verified', 'paid', 'completed', 'rejected', 'cancelled', 'on_hold',
];

const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const titleCase = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** Excel register header → on-screen column, where the names differ (for the export order). */
const FNF_EXPORT_ALIASES: Record<string, string> = {
  'Employee Name': 'Employee',
  'Exit Type': 'Exit',
  'Last Working Day': 'LWD',
  'Total Payable': 'Payable',
  'Total Recovery': 'Recovery',
  'Net Payable': 'Net',
};

export default function FullAndFinalRegisterPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [totals, setTotals] = useState<Totals>({ count: 0, totalPayable: 0, totalRecovery: 0, netPayable: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Last working day in the month, week or day picked (sent as ?from=&to=).
  const [from, setFrom] = usePersistedState('from', '');
  const [to, setTo] = usePersistedState('to', '');
  const [status, setStatus] = usePersistedState('status', '');

  // Discards a stale response rather than letting it clobber a later one —
  // React dev-mode's StrictMode double-invoke otherwise fires two real
  // requests on mount. Same fetchSeqRef pattern as Daily Attendance.
  const fetchSeqRef = useRef(0);
  const fetchData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        ...(status ? { status } : {}),
      });
      const res = await fetch(`/api/reports/payroll/full-and-final?${params}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Failed to load the register');
      const body = await res.json();
      if (seq !== fetchSeqRef.current) return;
      setRows(((body.data ?? []) as Omit<Row, 'id'>[]).map((r) => ({ ...r, id: r.settlementId })));
      setTotals(body.totals ?? { count: 0, totalPayable: 0, totalRecovery: 0, netPayable: 0 });
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, [from, to, status]);

  // Same fetch-in-effect shape every list screen in this app uses.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void fetchData(); }, [fetchData]);

  // Department / designation / exit type come from the row; employee type from
  // the employee directory. The date range and status above still refetch.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Row>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    ...(directory.byCode.size > 0
      ? ([{ key: 'employeeType', label: 'Employee Types', get: (r) => directory.byCode.get(r.employeeCode)?.employeeType }] as FilterDef<Row>[])
      : []),
    { key: 'exitType', label: 'Exit Types', get: (r) => r.exitType, format: titleCase },
  ], [directory]);
  const tableFilters = useTableFilters(rows, filterDefs);
  const shownRows = tableFilters.filtered;
  // Footer totals follow the dropdowns; unfiltered they are the API's own totals.
  const shownTotals = useMemo<Totals>(
    () => tableFilters.activeCount === 0
      ? totals
      : shownRows.reduce(
          (t, r) => ({ count: t.count + 1, totalPayable: t.totalPayable + r.totalPayable, totalRecovery: t.totalRecovery + r.totalRecovery, netPayable: t.netPayable + r.netPayable }),
          { count: 0, totalPayable: 0, totalRecovery: 0, netPayable: 0 },
        ),
    [tableFilters.activeCount, totals, shownRows],
  );

  // Export follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  // Headers + rows for both Export Excel and its Preview (the shared formatted workbook).
  const buildSheet = useCallback((): readonly [string[], Cell[][]] => {
    const headers = [
      'Settlement ID', EMP_ID_LABEL, 'Employee Name', 'Designation', 'Department', 'Exit Type',
      'Last Working Day', 'Status', 'Unpaid Salary', 'Leave Encashment', 'Gratuity', 'Bonus',
      'Arrears', 'Incentive', 'Other Payments', 'Notice Pay', 'Loan Recovery', 'Asset Recovery',
      'TDS', 'PF', 'ESI', 'PT', 'Other Deductions', 'Total Payable', 'Total Recovery', 'Net Payable',
      'Payment Date',
    ];
    const sheetRows: Cell[][] = shownRows.map((r) => [
      r.settlementId,
      r.employeeCode,
      r.employeeName,
      r.designation ?? '',
      r.department ?? '',
      r.exitType ? titleCase(r.exitType) : '',
      r.lastWorkingDay?.slice(0, 10) ?? '',
      titleCase(r.status),
      r.unpaidSalary,
      r.leaveEncashment,
      r.gratuity,
      r.bonusProportion,
      r.arrearsAmount,
      r.incentiveAmount,
      r.otherPayments,
      r.noticePay,
      r.loanRecovery,
      r.assetRecovery,
      r.tdsDeduction,
      r.pfDeduction,
      r.esiDeduction,
      r.ptDeduction,
      r.otherDeductions,
      r.totalPayable,
      r.totalRecovery,
      r.netPayable,
      r.paymentDate?.slice(0, 10) ?? '',
    ]);
    const { headers: arranged, rows: arrangedRows } = arrangeExport.table(headers, sheetRows, { aliases: FNF_EXPORT_ALIASES });
    return [arranged, arrangedRows] as const;
  }, [shownRows, arrangeExport]);
  const excelName = `fnf-register-${[from, to].filter(Boolean).join('_to_') || 'all'}.xlsx`;
  const excelTitle = 'F&F Settlement Register';

  const compositionChartData = useMemo(
    () => [
      { name: 'Recovery', value: totals.totalRecovery },
      { name: 'Net Payable', value: totals.netPayable },
    ],
    [totals]
  );
  const byStatusChartData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(titleCase(r.status), (counts.get(titleCase(r.status)) ?? 0) + 1);
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [rows]);

  const columns: Column<Row>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <div className="leading-tight">
          <div className="font-medium">{r.employeeCode ? `${r.employeeCode} — ${r.employeeName}` : r.employeeName}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {[r.designation, r.department].filter(Boolean).join(' · ') || '—'}
          </div>
        </div>
      ),
    },
    { key: 'exitType', label: 'Exit', render: (r) => <span className="text-xs">{r.exitType ? titleCase(r.exitType) : '—'}</span> },
    { key: 'lastWorkingDay', label: 'LWD', render: (r) => <span className="text-xs tabular-nums">{r.lastWorkingDay?.slice(0, 10) ?? '—'}</span> },
    { key: 'totalPayable', label: 'Payable', render: (r) => <span className="tabular-nums">{money(r.totalPayable)}</span> },
    { key: 'totalRecovery', label: 'Recovery', render: (r) => <span className="tabular-nums">{money(r.totalRecovery)}</span> },
    { key: 'netPayable', label: 'Net', render: (r) => <span className="font-medium tabular-nums">{money(r.netPayable)}</span> },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={(FNF_STATUS_TONE[r.status] ?? 'neutral') as BadgeTone} dot>
          {titleCase(r.status)}
        </StatusBadge>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Payroll Reports"
        title="F&F Settlement Register"
        description="Settlements by last working day, with the component breakdown behind each net. Figures are as stored — never recalculated."
        actions={
          <>
            <PreviewButton
              size="md"
              disabled={rows.length === 0}
              source={xlsxPreviewSource(buildSheet, { title: excelTitle, fileName: excelName, filters: tableFilters.active })}
              title={excelTitle}
              fileName={excelName}
            />
            <ExportExcelButton source={buildSheet} title={excelTitle} fileName={excelName} filters={tableFilters.active} variant="primary" size="md" disabled={rows.length === 0} />
          </>
        }
      />

      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      <SectionCard title="Filters">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Last working day from</label>
            <DateInput className="form-control" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>To</label>
            <DateInput className="form-control" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div className="flex w-52 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Status</label>
            <SearchableSelect
              value={status}
              options={STATUSES.map((s) => ({ value: s, label: titleCase(s) }))}
              onChange={(v) => setStatus(String(v))}
              placeholder="All statuses"
            />
          </div>
        {(from !== '' || to !== '' || status !== '') && (
        <div className="flex items-end">
          <ResetFiltersButton count={[(from !== ''), (to !== ''), (status !== '')].filter(Boolean).length} onClick={() => { setFrom(''); setTo(''); setStatus(''); }} />
        </div>
        )}
        </div>
      </SectionCard>

      {!loading && rows.length > 0 && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <ReportChartCard title="Payable Composition">
            <ReportDonutChart data={compositionChartData} centerLabel={money(totals.totalPayable)} centerSubtext="total payable" />
          </ReportChartCard>
          <ReportChartCard title="Settlements by Status">
            <ReportShareBar data={byStatusChartData} labelKey="name" valueKey="count" />
          </ReportChartCard>
        </div>
      )}

      <SectionCard title="Settlements" count={loading ? undefined : shownTotals.count} flush>
        {loading ? (
          <div className="flex justify-center p-8"><Spinner /></div>
        ) : (
          <>
            <DataTable
              variant="card"
              columns={columns}
              data={shownRows}
              filters={tableFilters.controls}
              loading={loading}
              emptyMessage="No settlements match these filters."
            />
            {shownRows.length > 0 && (
              <div
                className="flex flex-wrap justify-end gap-6 border-t px-4 py-3 text-sm"
                style={{ borderColor: 'var(--border-main)' }}
              >
                <span style={{ color: 'var(--text-muted)' }}>
                  Payable <span className="font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(shownTotals.totalPayable)}</span>
                </span>
                <span style={{ color: 'var(--text-muted)' }}>
                  Recovery <span className="font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(shownTotals.totalRecovery)}</span>
                </span>
                <span style={{ color: 'var(--text-muted)' }}>
                  Net <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{money(shownTotals.netPayable)}</span>
                </span>
              </div>
            )}
          </>
        )}
      </SectionCard>
    </div>
  );
}
