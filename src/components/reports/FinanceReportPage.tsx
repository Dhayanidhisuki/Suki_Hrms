/**
 * Shared finance report — Reports > Finance > {Cost Centre, General Ledger,
 * Salary Overhead}. Payroll-run picker + grouped table + CSV export, all
 * over /api/reports/finance/[type].
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { MonthlyRunPeriod, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, useToast, type Column, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { exportMatch } from '@/lib/reportXlsx';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { inr } from '@/lib/payrollSummaryTypes';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import RunStatusNotice from '@/components/payroll/RunStatusNotice';

export type FinanceReportType = 'cost-centre' | 'general-ledger' | 'salary-overhead' | 'salary-to-bank' | 'unpaid-salary-ot';

interface Run {
  id: number;
  year: number;
  month: number;
  status: string;
}

type Row = GroupRow | GlRow | BankRow | UnpaidRow;

interface GroupRow {
  id: number;
  group: string;
  headcount: number;
  gross: number;
  otherEarnings: number;
  net: number;
  pfEmployer: number;
  esiEmployer: number;
  lwf: number;
  totalCost: number;
}

interface BankRow {
  id: number;
  employeeCode: string;
  employeeName: string;
  bankName: string | null;
  accountNumber: string | null;
  ifscCode: string | null;
  net: number;
  missingBank: boolean;
}

interface UnpaidRow {
  id: number;
  employeeCode: string;
  employeeName: string;
  department: string | null;
  status: string;
  holdReason: string | null;
  gross: number;
  otAmount: number;
  incentive: number;
  net: number;
}

interface GlRow {
  id: number;
  code: string;
  name: string;
  side: string;
  total: number;
  lineCount: number;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const TITLES: Record<FinanceReportType, { title: string; description: string }> = {
  'cost-centre': {
    title: 'Cost Centre Report',
    description: 'Payroll headcount and gross/net grouped by the cost centre each employee was in for that month.',
  },
  'general-ledger': {
    title: 'Payroll General Ledger',
    description: 'The payroll journal extract — earning and deduction totals per salary component.',
  },
  'salary-overhead': {
    title: 'Department-wise Salary Details',
    description: 'Department-wise true salary cost: gross and other earnings plus employer PF (EPF + EPS) and ESI.',
  },
  'salary-to-bank': {
    title: 'Salary to Bank Report',
    description: 'Per-employee net-payable disbursal list for the run, with bank account / IFSC for reconciliation.',
  },
  'unpaid-salary-ot': {
    title: 'Unpaid Salary & OT List',
    description: 'Payroll lines withheld from payment (HOLD) — the reason column shows why each was withheld.',
  },
};

export default function FinanceReportPage({ type }: { type: FinanceReportType }) {
  const cfg = TITLES[type];
  const toast = useToast();
  // The CSV follows the table as the user arranged it (Columns menu / header
  // drag) — except Salary to Bank, a bank file whose layout is fixed.
  const arrangeExport = useReportExportOrder();
  const csvUrl = (href: string) => (type === 'salary-to-bank' ? href : arrangeExport.url(href));
  const [runs, setRuns] = useState<Run[]>([]);
  const [runId, setRunId] = useState<number | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [summary, setSummary] = useState<{ earnings: number; deductions: number; net: number } | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch('/api/payroll/runs')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => {
        const list: Run[] = (j.data ?? j ?? []).filter((r: Run) => ['CALCULATED', 'APPROVED', 'LOCKED', 'POSTED'].includes(r.status));
        setRuns(list);
        if (list.length) setRunId(list[0].id);
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async (id: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/finance/${type}?runId=${id}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load report');
      setRows(j.rows ?? []);
      setSummary(j.summary ?? null);
      setRun(j.run ?? null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load report');
      setRows([]);
      setSummary(null);
      setRun(null);
    } finally {
      setLoading(false);
    }
  }, [type, toast]);

  useEffect(() => {
    if (runId) void load(runId);
  }, [runId, load]);

  // Dropdown slicing of the loaded run. Cost-centre / department-wise reports are
  // already one row per group, so they get none. The employee-level reports use
  // the employee directory (rows carry only a code) for the org dimensions.
  const directory = useEmployeeDirectory();
  const filterDefs = useMemo<FilterDef<Row>[]>(() => {
    const org = (r: Row) => directory.byCode.get((r as BankRow).employeeCode ?? '');
    const hasDirectory = directory.byCode.size > 0;
    const orgDefs: FilterDef<Row>[] = hasDirectory
      ? [
          { key: 'department', label: 'Departments', get: (r) => org(r)?.department },
          { key: 'designation', label: 'Designations', get: (r) => org(r)?.designation },
          { key: 'employeeType', label: 'Employee Types', get: (r) => org(r)?.employeeType },
        ]
      : [];
    if (type === 'general-ledger') {
      return [{ key: 'side', label: 'Sides', get: (r) => (r as GlRow).side, format: (v) => (v === 'earning' ? 'Earning' : v === 'deduction' ? 'Deduction' : 'Employer Contribution') }];
    }
    if (type === 'salary-to-bank') {
      return [
        { key: 'bank', label: 'Banks', get: (r) => (r as BankRow).bankName },
        ...orgDefs,
        {
          key: 'bankDetails',
          label: 'Bank Details',
          options: [
            { value: 'missing', label: 'Missing bank details', test: (r) => !!(r as BankRow).missingBank },
            { value: 'complete', label: 'Complete', test: (r) => !(r as BankRow).missingBank },
          ],
        },
      ];
    }
    if (type === 'unpaid-salary-ot') {
      return [
        { key: 'department', label: 'Departments', get: (r) => (r as UnpaidRow).department },
        ...orgDefs.filter((d) => d.key !== 'department'),
        { key: 'holdReason', label: 'Hold Reasons', get: (r) => (r as UnpaidRow).holdReason },
      ];
    }
    return [];
  }, [type, directory]);
  const tableFilters = useTableFilters(rows, filterDefs);

  const bankColumns = useMemo<Column<BankRow>[]>(() => [
    { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, render: (r) => <span className="font-mono text-xs">{r.employeeCode}</span> },
    { key: 'employeeName', label: 'Employee' },
    { key: 'bankName', label: 'Bank', render: (r) => r.bankName ?? '—' },
    { key: 'accountNumber', label: 'Account', render: (r) => <span className="font-mono text-xs">{r.accountNumber ?? '—'}</span> },
    { key: 'ifscCode', label: 'IFSC', render: (r) => <span className="font-mono text-xs">{r.ifscCode ?? '—'}</span> },
    { key: 'net', label: 'Net Payable', numeric: true, numericValue: (r) => r.net, render: (r) => inr(r.net) },
    { key: 'flag', label: '', render: (r) => (r.missingBank ? <span className="text-xs font-semibold" style={{ color: 'var(--color-danger-text)' }}>Missing bank details</span> : null) },
  ], []);

  const unpaidColumns = useMemo<Column<UnpaidRow>[]>(() => [
    { key: 'employeeCode', label: EMP_ID_LABEL, sortable: true, render: (r) => <span className="font-mono text-xs">{r.employeeCode}</span> },
    { key: 'employeeName', label: 'Employee' },
    { key: 'department', label: 'Department', render: (r) => r.department ?? '—' },
    { key: 'status', label: 'Status' },
    { key: 'holdReason', label: 'Hold Reason', render: (r) => r.holdReason ?? '—' },
    { key: 'gross', label: 'Gross', numeric: true, numericValue: (r) => r.gross, render: (r) => inr(r.gross) },
    { key: 'otAmount', label: 'OT', numeric: true, numericValue: (r) => r.otAmount, render: (r) => inr(r.otAmount) },
    { key: 'incentive', label: 'Incentive', numeric: true, numericValue: (r) => r.incentive, render: (r) => inr(r.incentive) },
    { key: 'net', label: 'Net', numeric: true, numericValue: (r) => r.net, render: (r) => inr(r.net) },
  ], []);

  const glColumns = useMemo<Column<GlRow>[]>(() => [
    { key: 'code', label: 'Component', render: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { key: 'name', label: 'Name' },
    { key: 'side', label: 'Side', render: (r) => (r.side === 'earning' ? 'Earning' : r.side === 'deduction' ? 'Deduction' : 'Employer Contribution') },
    { key: 'lineCount', label: 'Lines', numeric: true, numericValue: (r) => r.lineCount },
    { key: 'total', label: 'Total', numeric: true, numericValue: (r) => r.total, render: (r) => inr(r.total) },
  ], []);

  const groupColumns = useMemo<Column<GroupRow>[]>(() => {
    if (type === 'salary-to-bank' || type === 'unpaid-salary-ot' || type === 'general-ledger') return [];
    const cols: Column<GroupRow>[] = [
      { key: 'group', label: type === 'cost-centre' ? 'Cost Centre' : 'Department' },
      { key: 'headcount', label: 'Headcount', numeric: true, numericValue: (r) => r.headcount },
      { key: 'gross', label: 'Gross', numeric: true, numericValue: (r) => r.gross, render: (r) => inr(r.gross) },
    ];
    if (type === 'cost-centre') {
      cols.push({ key: 'net', label: 'Net', numeric: true, numericValue: (r) => r.net, render: (r) => inr(r.net) });
    } else {
      cols.push(
        { key: 'otherEarnings', label: 'Other Earnings', numeric: true, numericValue: (r) => r.otherEarnings, render: (r) => inr(r.otherEarnings) },
        { key: 'pfEmployer', label: 'PF (Employer)', numeric: true, numericValue: (r) => r.pfEmployer, render: (r) => inr(r.pfEmployer) },
        { key: 'esiEmployer', label: 'ESI (Employer)', numeric: true, numericValue: (r) => r.esiEmployer, render: (r) => inr(r.esiEmployer) },
        { key: 'lwf', label: 'LWF (Employee)', numeric: true, numericValue: (r) => r.lwf, render: (r) => inr(r.lwf) },
        { key: 'totalCost', label: 'Total Cost', numeric: true, numericValue: (r) => r.totalCost, render: (r) => inr(r.totalCost) },
      );
    }
    return cols;
  }, [type]);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Reports · Finance" title={cfg.title} description={cfg.description} />

      <SectionCard title="Payroll Run">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-64">
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Run</div>
            <SearchableSelect
              options={runs.map((r) => ({ label: `${MONTHS[r.month - 1]} ${r.year} — ${r.status}`, value: r.id }))}
              value={runId ?? ''}
              onChange={(v) => setRunId(v === '' ? null : Number(v))}
              placeholder="Select a run…"
            />
          </div>
          <MonthlyRunPeriod run={runs.find((r) => r.id === Number(runId))} />
          {run && (
            <>
              <PreviewButton source={xlsxPreviewSource(csvUrl(`/api/reports/finance/${type}?runId=${run.id}&format=csv`), { title: `${cfg.title} — ${MONTHS[run.month - 1]} ${run.year}`, fileName: `${type}-${run.year}-${run.month}.xlsx` , filters: tableFilters.active, match: exportMatch(rows, tableFilters.filtered) })} title={`${cfg.title} — ${MONTHS[run.month - 1]} ${run.year}`} fileName={`${type}-${run.year}-${run.month}.xlsx`} />
              <ExportExcelButton source={csvUrl(`/api/reports/finance/${type}?runId=${run.id}&format=csv`)} title={`${cfg.title} — ${MONTHS[run.month - 1]} ${run.year}`} fileName={`${type}-${run.year}-${run.month}.xlsx`} variant="secondary" size="sm" filters={tableFilters.active} match={exportMatch(rows, tableFilters.filtered)} />
            </>
          )}
        </div>
      </SectionCard>

      <RunStatusNotice status={run?.status} />
      <SectionCard title={run ? `${cfg.title} — ${MONTHS[run.month - 1]} ${run.year}` : cfg.title}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : !run ? (
          <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Pick a payroll run to see the report.</p>
        ) : (
          <>
            <DataTable
              columns={(type === 'general-ledger' ? glColumns : type === 'salary-to-bank' ? bankColumns : type === 'unpaid-salary-ot' ? unpaidColumns : groupColumns) as Column<Row>[]}
              data={tableFilters.filtered}
              filters={filterDefs.length > 0 ? tableFilters.controls : undefined}
              emptyMessage="No payroll lines in this run."
            />
            {type === 'general-ledger' && summary && (
              <div className="mt-3 flex flex-wrap justify-end gap-6 border-t pt-3 text-sm font-semibold" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                <span>Earnings: {inr(summary.earnings)}</span>
                <span>Deductions + Employer: {inr(summary.deductions)}</span>
                <span>Net: {inr(summary.net)}</span>
              </div>
            )}
          </>
        )}
      </SectionCard>
    </div>
  );
}
