'use client';

/**
 * Reports > Payroll — the six reports cut from one payroll run:
 *
 *   overall     everything in one sheet (salary heads, OT, incentives,
 *               statutory, LOM, net) with each employee's status
 *   salary      only the salary heads
 *   benefits    only the benefit heads (Benefit Rates master, incentives, one-offs)
 *   deductions  PF and ESI, employee and employer share
 *   lom / lop   Loss of Minutes amount / Loss of Pay days
 *
 * (OT is the existing OT Report.) All six read /api/reports/payroll/processing-views,
 * so a figure is the same on every one. The Pending / On Hold / Processed
 * buttons filter the table and the Excel file together.
 *
 * Batches (2026-11-18): every "Process" on Salary Processing sends a batch
 * here. On the overall report finance selects employees and marks them
 * Credited, Payment Hold or back to In Progress; Salary Processing shows the
 * same status at once (one column, lines/pay-status). Statuses:
 * src/lib/payroll/payStage.ts.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Button, Checkbox, ConfirmDialog, DataTable, ExportExcelButton, PageHeader, PeriodFilter, PreviewButton, SectionCard,
  Spinner, StatusBadge, StatusPillTabs, useToast, xlsxPreviewSource, type Column,
} from '@/components/ui';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import RunStatusNotice from '@/components/payroll/RunStatusNotice';
import { monthPeriod } from '@/lib/reportPeriod';
import type { Cell } from '@/lib/reportXlsx';
import { PAY_STAGES, PAY_STAGE_LABEL, PAY_STAGE_TONE, type BatchSummary, type PayStage } from '@/lib/payroll/payStage';

export type PayrollReportView = 'overall' | 'salary' | 'benefits' | 'deductions' | 'lom' | 'lop';

interface Row {
  lineId: number;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  department: string | null;
  designation: string | null;
  category: string | null;
  status: string;
  holdReason: string | null;
  stage: PayStage;
  batchNo: number | null;
  payHoldReason: string | null;
  creditedAt: string | null;
  paymentRef: string | null;
  circulatedAt: string | null;
  totalWorkingDays: number;
  payableDays: number;
  lopDays: number;
  grossEarnings: number;
  fixedGross: number;
  additionalGross: number;
  performanceIncentive: number;
  otAmount: number;
  otIncentiveAmount: number;
  otherEarningsTotal: number;
  pfEmployee: number;
  pfEmployer: number;
  epsEmployer: number;
  esiEmployee: number;
  esiEmployer: number;
  professionalTax: number;
  tds: number;
  otherDeductionsTotal: number;
  lomAmount: number;
  lwfAmount: number;
  healthInsurance: number;
  licAmount: number;
  netSalary: number;
  salary: Record<string, number>;
  benefits: Record<string, number>;
  deductions: Record<string, number>;
}

interface Data {
  run: { id: number; year: number; month: number; status: string } | null;
  rows: Row[];
  batches: BatchSummary[];
  heads: { salary: string[]; benefits: string[]; deductions: string[] };
}

/** One table / Excel column. `money` columns are totalled; `days` are plain numbers. */
interface Col {
  key: string;
  label: string;
  kind: 'text' | 'money' | 'days';
  get: (r: Row) => string | number | null;
}

const VIEWS: Record<PayrollReportView, { title: string; description: string; file: string; note?: string }> = {
  overall: {
    title: 'Overall Salary Processing Report',
    description: 'Everything payroll worked out for the month, per employee: salary heads, OT, incentives, deductions, LOM, LOP and net pay.',
    file: 'overall_salary_processing',
    note: 'Gross Earnings is the salary and benefit heads that count toward Gross. Total Other Earnings already includes OT, incentives and one-off benefits. Total Other Deductions already includes LOM and LWF. Net Pay = Gross Earnings + Total Other Earnings − PF − ESI − PT − TDS − Total Other Deductions.',
  },
  salary: {
    title: 'Salary Report',
    description: 'Only the salary heads that make up Gross: Basic, HRA and the other earning components, per employee.',
    file: 'salary_report',
  },
  benefits: {
    title: 'Benefits Report',
    description: 'Only the benefit heads: those set up in Masters > Benefit Rates (canteen, petrol and so on), incentives paid outside Gross and one-off earnings added to the month.',
    file: 'benefits_report',
  },
  deductions: {
    title: 'Deduction Report',
    description: 'PF and ESI for the month, per employee, with the employer share.',
    file: 'pf_esi_deduction_report',
  },
  lom: {
    title: 'LOM Report',
    description: 'Loss of Minutes: the late / early-out deduction taken from each employee for the month.',
    file: 'lom_report',
  },
  lop: {
    title: 'LOP Report',
    description: 'Loss of Pay: working days, paid days and LOP days per employee for the month.',
    file: 'lop_report',
  },
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NOW = new Date();

const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sum = (o: Record<string, number>) => Object.values(o).reduce((t, v) => t + v, 0);
const text = (key: string, label: string, get: (r: Row) => string | null): Col => ({ key, label, kind: 'text', get });
const amt = (key: string, label: string, get: (r: Row) => number): Col => ({ key, label, kind: 'money', get });
const days = (key: string, label: string, get: (r: Row) => number): Col => ({ key, label, kind: 'days', get });

const IDENTITY: Col[] = [
  text('employeeCode', 'Emp ID', (r) => r.employeeCode),
  text('employeeName', 'Employee Name', (r) => r.employeeName),
  text('department', 'Department', (r) => r.department),
  text('designation', 'Designation', (r) => r.designation),
];
const STATUS_COL = text('status', 'Status', (r) => PAY_STAGE_LABEL[r.stage]);
const BATCH_COL = text('batchNo', 'Batch', (r) => (r.batchNo ? `Batch ${r.batchNo}` : null));

function columnsFor(view: PayrollReportView, heads: Data['heads']): Col[] {
  const salaryHeads = heads.salary.map((h) => amt(`salary:${h}`, h, (r) => r.salary[h] ?? 0));
  const benefitHeads = heads.benefits.map((h) => amt(`benefit:${h}`, h, (r) => r.benefits[h] ?? 0));
  switch (view) {
    case 'overall':
      return [
        ...IDENTITY,
        days('payableDays', 'Pay Days', (r) => r.payableDays),
        days('lopDays', 'LOP Days', (r) => r.lopDays),
        ...salaryHeads,
        ...benefitHeads,
        amt('grossEarnings', 'Gross Earnings', (r) => r.grossEarnings),
        amt('otAmount', 'OT Amount', (r) => r.otAmount),
        amt('otIncentiveAmount', 'OT Incentive', (r) => r.otIncentiveAmount),
        amt('performanceIncentive', 'Performance Incentive', (r) => r.performanceIncentive),
        amt('otherEarningsTotal', 'Total Other Earnings', (r) => r.otherEarningsTotal),
        amt('pfEmployee', 'PF', (r) => r.pfEmployee),
        amt('esiEmployee', 'ESI', (r) => r.esiEmployee),
        amt('professionalTax', 'PT', (r) => r.professionalTax),
        amt('tds', 'TDS', (r) => r.tds),
        amt('lomAmount', 'LOM', (r) => r.lomAmount),
        amt('lwfAmount', 'LWF', (r) => r.lwfAmount),
        amt('otherDeductionsTotal', 'Total Other Deductions', (r) => r.otherDeductionsTotal),
        amt('netSalary', 'Net Pay', (r) => r.netSalary),
        BATCH_COL,
        STATUS_COL,
      ];
    case 'salary':
      return [...IDENTITY, days('payableDays', 'Pay Days', (r) => r.payableDays), ...salaryHeads, amt('salaryTotal', 'Salary Total', (r) => sum(r.salary)), STATUS_COL];
    case 'benefits':
      return [...IDENTITY, ...benefitHeads, amt('benefitsTotal', 'Total Benefits', (r) => sum(r.benefits)), STATUS_COL];
    case 'deductions':
      return [
        ...IDENTITY,
        amt('pfEmployee', 'PF (Employee)', (r) => r.pfEmployee),
        amt('pfEmployer', 'PF (Employer)', (r) => r.pfEmployer),
        amt('epsEmployer', 'EPS (Employer)', (r) => r.epsEmployer),
        amt('esiEmployee', 'ESI (Employee)', (r) => r.esiEmployee),
        amt('esiEmployer', 'ESI (Employer)', (r) => r.esiEmployer),
        amt('employeeTotal', 'Employee Total', (r) => r.pfEmployee + r.esiEmployee),
        amt('employerTotal', 'Employer Total', (r) => r.pfEmployer + r.epsEmployer + r.esiEmployer),
        STATUS_COL,
      ];
    case 'lom':
      return [...IDENTITY, days('payableDays', 'Pay Days', (r) => r.payableDays), amt('grossEarnings', 'Gross Earnings', (r) => r.grossEarnings), amt('lomAmount', 'LOM Amount', (r) => r.lomAmount), STATUS_COL];
    case 'lop':
      return [
        ...IDENTITY,
        days('totalWorkingDays', 'Working Days', (r) => r.totalWorkingDays),
        days('payableDays', 'Pay Days', (r) => r.payableDays),
        days('lopDays', 'LOP Days', (r) => r.lopDays),
        amt('grossEarnings', 'Gross Earnings', (r) => r.grossEarnings),
        STATUS_COL,
      ];
  }
}

/** Rows a narrow view is about: LOM lists who lost minutes, LOP who lost days, Benefits who got one. */
const RELEVANT: Partial<Record<PayrollReportView, { label: string; test: (r: Row) => boolean }>> = {
  lom: { label: 'Only employees with a LOM deduction', test: (r) => r.lomAmount > 0 },
  lop: { label: 'Only employees with LOP days', test: (r) => r.lopDays > 0 },
  benefits: { label: 'Only employees with a benefit', test: (r) => sum(r.benefits) > 0 },
};

export default function PayrollProcessingReport({ view }: { view: PayrollReportView }) {
  const meta = VIEWS[view];
  const toast = useToast();
  const arrangeExport = useReportExportOrder();
  const [year, setYear] = usePersistedState('year', NOW.getUTCFullYear());
  const [month, setMonth] = usePersistedState('month', NOW.getUTCMonth() + 1);
  const [status, setStatus] = usePersistedState('status', 'all');
  const [onlyRelevant, setOnlyRelevant] = usePersistedState('onlyRelevant', true);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [batch, setBatch] = usePersistedState('batch', 'all');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [dialog, setDialog] = useState<null | 'CREDITED' | 'HOLD' | 'IN_PROGRESS'>(null);
  const [saving, setSaving] = useState(false);
  const [paymentDate, setPaymentDate] = useState('');
  const [reference, setReference] = useState('');
  const [reason, setReason] = useState('');

  // Opened from Salary Processing > View in Reports: ?year=&month=.
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const y = Number(sp.get('year'));
    const m = Number(sp.get('month'));
    if (Number.isInteger(y) && y > 2000 && Number.isInteger(m) && m >= 1 && m <= 12) {
      setYear(y);
      setMonth(m);
    }
  }, [setYear, setMonth]);

  // Only the latest request may set the data: opening with ?year=&month= starts
  // a load for the remembered month and one for the URL's month, and the older
  // answer must not land last.
  const loadSeq = useRef(0);
  const load = useCallback(async (y: number, m: number) => {
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/payroll/processing-views?year=${y}&month=${m}`);
      const j = await res.json().catch(() => ({}));
      if (seq !== loadSeq.current) return;
      if (!res.ok) throw new Error(j.error ?? 'Failed to load the report');
      setData(j);
    } catch (err) {
      if (seq === loadSeq.current) toast.error(err instanceof Error ? err.message : 'Failed to load the report');
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void Promise.resolve().then(() => load(year, month));
  }, [year, month, load]);

  const relevant = RELEVANT[view];
  // The view's own rows first (who has LOM / LOP / a benefit), then the dropdowns, then the status buttons.
  const batchNos = useMemo(() => (data?.batches ?? []).map((b) => String(b.batchNo)), [data]);
  const activeBatch = batch !== 'all' && batchNos.includes(batch) ? batch : 'all';
  const viewRows = useMemo(
    () => (data?.rows ?? []).filter((r) =>
      (!relevant || !onlyRelevant || relevant.test(r)) && (activeBatch === 'all' || String(r.batchNo) === activeBatch)),
    [data, relevant, onlyRelevant, activeBatch],
  );
  const filterDefs = useMemo<FilterDef<Row>[]>(() => [
    { key: 'department', label: 'Departments', get: (r) => r.department },
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    { key: 'category', label: 'Categories', get: (r) => r.category },
  ], []);
  const tableFilters = useTableFilters(viewRows, filterDefs);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: tableFilters.filtered.length };
    for (const st of PAY_STAGES) c[st] = 0;
    for (const r of tableFilters.filtered) c[r.stage] = (c[r.stage] ?? 0) + 1;
    return c;
  }, [tableFilters.filtered]);
  const activeStatus = status !== 'all' && counts[status] ? status : 'all';
  const shown = useMemo(
    () => (activeStatus === 'all' ? tableFilters.filtered : tableFilters.filtered.filter((r) => r.stage === activeStatus)),
    [tableFilters.filtered, activeStatus],
  );

  const cols = useMemo(() => columnsFor(view, data?.heads ?? { salary: [], benefits: [], deductions: [] }), [view, data]);
  const totals = useMemo(
    () => cols.map((c) => (c.kind === 'money' ? shown.reduce((t, r) => t + Number(c.get(r) ?? 0), 0) : null)),
    [cols, shown],
  );

  const tableColumns = useMemo<Column<Row>[]>(() => cols.map((c) => ({
    key: c.key,
    label: c.label,
    sortable: true,
    ...(c.kind === 'text' ? {} : { numeric: true, numericValue: (r: Row) => Number(c.get(r) ?? 0) }),
    render: (r: Row) => {
      if (c.key === 'status') {
        const tip = r.stage === 'HOLD' ? r.holdReason
          : r.stage === 'PAY_HOLD' ? r.payHoldReason
          : r.stage === 'CREDITED' && r.creditedAt ? `Credited ${new Date(r.creditedAt).toLocaleDateString('en-GB')}${r.paymentRef ? ` · ref ${r.paymentRef}` : ''}${r.circulatedAt ? ' · payslip circulated' : ''}`
          : null;
        return (
          <span title={tip ?? undefined}>
            <StatusBadge tone={PAY_STAGE_TONE[r.stage]} dot>
              {PAY_STAGE_LABEL[r.stage]}
            </StatusBadge>
          </span>
        );
      }
      const v = c.get(r);
      if (v === null || v === undefined || v === '') return '—';
      if (c.kind === 'money') return money(Number(v));
      return String(v);
    },
  })), [cols]);

  // ── Export: the rows and columns on screen, with a TOTAL row ───────────────
  const periodLabel = `${MONTHS[month - 1]} ${year}`;
  const exportTitle = `${meta.title} — ${periodLabel}`;
  const exportFilters = [
    ...(activeBatch !== 'all' ? [{ label: 'Batch', value: `Batch ${activeBatch}` }] : []),
    ...(activeStatus !== 'all' ? [{ label: 'Status', value: PAY_STAGE_LABEL[activeStatus as PayStage] ?? activeStatus }] : []),
    ...tableFilters.active,
  ];
  const exportFile = () => {
    const headers = cols.map((c) => c.label);
    const rows: Cell[][] = shown.map((r) => cols.map((c) => {
      const v = c.get(r);
      if (v === null || v === undefined) return '';
      // As text with two decimals: the workbook builder then formats the
      // column as an amount even when the pay head's name gives no hint.
      return c.kind === 'money' ? Number(v).toFixed(2) : v;
    }));
    if (shown.length > 0) rows.push(cols.map((c, i) => (i === 0 ? 'TOTAL' : totals[i] === null ? '' : (totals[i] as number).toFixed(2))));
    const t = arrangeExport.table(headers, rows);
    return [t.headers, t.rows] as const;
  };
  const fileName = `${meta.file}_${year}_${String(month).padStart(2, '0')}.xlsx`;
  const exportMeta = { title: exportTitle, fileName, filters: exportFilters };

  // ── Finance: per employee in a batch — Credited / Payment Hold / In Progress ──
  // Only on the overall report; the same status shows on Salary Processing.
  const actionable = (r: Row) => view === 'overall' && r.status === 'PROCESSED' && !r.circulatedAt && r.stage !== 'PENDING' && r.stage !== 'HOLD';
  const selRows = useMemo(() => shown.filter((r) => selected.has(r.lineId) && actionable(r)), [shown, selected]); // eslint-disable-line react-hooks/exhaustive-deps
  const forStatus = (st: 'CREDITED' | 'HOLD' | 'IN_PROGRESS') =>
    selRows.filter((r) => (st === 'CREDITED' ? r.stage !== 'CREDITED' : st === 'HOLD' ? r.stage !== 'PAY_HOLD' : r.stage !== 'IN_PROGRESS'));
  const dialogRows = dialog ? forStatus(dialog) : [];
  const dialogNet = dialogRows.reduce((t, r) => t + r.netSalary, 0);

  const applyStatus = async () => {
    if (!data?.run || !dialog || !dialogRows.length) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/payroll/runs/${data.run.id}/lines/pay-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lineIds: dialogRows.map((r) => r.lineId),
          payStatus: dialog,
          from: 'reports',
          ...(dialog === 'CREDITED' && paymentDate ? { paymentDate } : {}),
          ...(dialog === 'CREDITED' && reference.trim() ? { reference: reference.trim() } : {}),
          ...(dialog === 'HOLD' ? { reason: reason.trim() } : {}),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Could not change the status');
      toast.success(j.message ?? 'Status changed');
      setDialog(null);
      setSelected(new Set());
      setPaymentDate('');
      setReference('');
      setReason('');
      await load(year, month);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not change the status');
    } finally {
      setSaving(false);
    }
  };

  const selectable = useMemo(() => shown.filter(actionable), [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.lineId));
  const selectColumn: Column<Row> = {
    key: 'select',
    label: (
      <Checkbox
        checked={allSelected}
        onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.lineId)))}
        aria-label="Select all"
      />
    ) as unknown as string,
    render: (r) => (actionable(r) ? (
      <Checkbox
        checked={selected.has(r.lineId)}
        onChange={() => setSelected((prev) => { const n = new Set(prev); if (n.has(r.lineId)) n.delete(r.lineId); else n.add(r.lineId); return n; })}
        aria-label="Select row"
      />
    ) : null),
    className: 'w-10',
  };
  const columnsShown = view === 'overall' && selectable.length > 0 ? [selectColumn, ...tableColumns] : tableColumns;

  const inputStyle = { background: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-primary)' } as const;
  const pills = [
    { value: 'all', label: 'All', count: counts.all },
    ...PAY_STAGES.map((st) => ({ value: st, label: PAY_STAGE_LABEL[st], count: counts[st] })),
  ];
  const batchPills = [
    { value: 'all', label: 'All employees', count: (data?.rows ?? []).length },
    ...(data?.batches ?? []).map((b) => ({ value: String(b.batchNo), label: `Batch ${b.batchNo}`, count: b.employees })),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reports · Payroll"
        title={meta.title}
        description={meta.description}
        actions={
          <div className="flex flex-wrap gap-2">
            <PreviewButton
              disabled={!shown.length}
              source={shown.length ? xlsxPreviewSource(exportFile, exportMeta) : null}
              title={exportTitle}
              fileName={fileName}
            />
            <ExportExcelButton source={exportFile} {...exportMeta} variant="primary" size="sm" disabled={!shown.length} />
          </div>
        }
      />

      <SectionCard title="Period" description="One payroll run per month. The latest calculated run for the month is used.">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Period</div>
            <PeriodFilter value={monthPeriod(year, month)} onChange={(p) => { setYear(p.year); setMonth(p.month); }} modes={['month']} />
          </div>
          {relevant && (
            <Checkbox label={relevant.label} checked={onlyRelevant} onChange={(v) => setOnlyRelevant(v)} />
          )}
          {data?.run && (
            <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Run #{data.run.id} · {data.run.status} · {data.rows.length} employee{data.rows.length === 1 ? '' : 's'}
            </div>
          )}
        </div>
      </SectionCard>

      <RunStatusNotice status={data?.run?.status} />

      <SectionCard title={`${meta.title} — ${periodLabel}`} description={meta.note}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : !data?.run ? (
          <Alert tone="info">No payroll run exists for this period. Run payroll first.</Alert>
        ) : !data.rows.length ? (
          <Alert tone="info">This payroll run has no employees.</Alert>
        ) : (
          <>
            {(data.batches?.length ?? 0) > 0 && (
              <div className="mb-3 space-y-2">
                <StatusPillTabs items={batchPills} value={activeBatch} onChange={(v) => { setBatch(v); setSelected(new Set()); }} idPrefix={`payroll-${view}-batch`} />
                {activeBatch !== 'all' && (() => {
                  const b = data.batches.find((x) => String(x.batchNo) === activeBatch);
                  if (!b) return null;
                  return (
                    <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      <StatusBadge tone={b.status === 'COMPLETED' ? 'success' : 'warning'} size="sm" dot>Batch {b.batchNo}: {b.status === 'COMPLETED' ? 'Completed' : 'In Progress'}</StatusBadge>
                      <span>sent {new Date(b.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · {b.employees} employees · net {money(b.net)} · {b.counts.CREDITED} credited · {b.counts.PAY_HOLD} on hold · {b.counts.IN_PROGRESS} in progress</span>
                    </div>
                  );
                })()}
              </div>
            )}
            <div className="mb-3">
              <StatusPillTabs items={pills} value={activeStatus} onChange={(v) => { setStatus(v); setSelected(new Set()); }} idPrefix={`payroll-${view}-status`} />
            </div>
            {selRows.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border px-3 py-2" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)' }}>
                <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{selRows.length} selected:</span>
                {forStatus('CREDITED').length > 0 && (
                  <Button size="sm" variant="success" disabled={saving} onClick={() => setDialog('CREDITED')}>Mark Credited ({forStatus('CREDITED').length})</Button>
                )}
                {forStatus('HOLD').length > 0 && (
                  <Button size="sm" variant="danger" disabled={saving} onClick={() => setDialog('HOLD')}>Put On Hold ({forStatus('HOLD').length})</Button>
                )}
                {forStatus('IN_PROGRESS').length > 0 && (
                  <Button size="sm" disabled={saving} onClick={() => setDialog('IN_PROGRESS')}>Back to In Progress ({forStatus('IN_PROGRESS').length})</Button>
                )}
                <button className="text-xs hover:underline" style={{ color: 'var(--text-secondary)' }} onClick={() => setSelected(new Set())}>Clear selection</button>
              </div>
            )}
            <DataTable
              columns={columnsShown}
              data={shown}
              rowKey={(r) => r.lineId}
              filters={tableFilters.controls}
              clientPaging
              zebra
              emptyMessage="No employees match the selected filters."
            />
            {shown.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-md px-3 py-2 text-xs font-semibold tabular-nums" style={{ background: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
                <span>TOTAL ({shown.length} employee{shown.length === 1 ? '' : 's'})</span>
                {cols.map((c, i) => (totals[i] === null ? null : <span key={c.key}>{c.label}: {money(totals[i] as number)}</span>))}
              </div>
            )}
          </>
        )}
      </SectionCard>

      <ConfirmDialog
        isOpen={dialog !== null}
        title={dialog === 'CREDITED' ? 'Mark salary Credited' : dialog === 'HOLD' ? 'Put payment On Hold' : 'Back to In Progress'}
        tone={dialog === 'HOLD' ? 'danger' : dialog === 'CREDITED' ? 'success' : 'primary'}
        confirmLabel={saving ? 'Saving…' : `Apply to ${dialogRows.length}`}
        onClose={() => { if (!saving) setDialog(null); }}
        onConfirm={() => { if (dialog === 'HOLD' && !reason.trim()) { toast.error('Give a reason for the hold'); return; } void applyStatus(); }}
        message={
          <div className="space-y-3 text-sm" style={{ color: 'var(--text-primary)' }}>
            <p>
              {dialogRows.length} employee{dialogRows.length === 1 ? '' : 's'} for {periodLabel}, net pay {money(dialogNet)}, will show{' '}
              <strong>{dialog === 'CREDITED' ? 'Credited' : dialog === 'HOLD' ? 'On Hold' : 'In Progress'}</strong> here and on Salary Processing.
            </p>
            {dialog === 'CREDITED' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Payment date
                  <input type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} className="mt-1 h-9 w-full rounded-md border px-3 text-sm font-normal" style={inputStyle} />
                </label>
                <label className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  Bank reference (UTR)
                  <input value={reference} maxLength={100} onChange={(e) => setReference(e.target.value)} placeholder="Optional" className="mt-1 h-9 w-full rounded-md border px-3 text-sm font-normal" style={inputStyle} />
                </label>
              </div>
            )}
            {dialog === 'HOLD' && (
              <label className="block text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Reason
                <textarea value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Bank account mismatch" className="mt-1 w-full rounded-md border px-3 py-2 text-sm font-normal" style={{ ...inputStyle, minHeight: 70 }} />
              </label>
            )}
          </div>
        }
      />
    </div>
  );
}
