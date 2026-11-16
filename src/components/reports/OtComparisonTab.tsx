/**
 * OT Comparison tab of Reports > Attendance > OT Justification — the KUN
 * "Overall Comparison Data" sheet: department-wise attendance, OT hours and
 * manpower requirement vs availability, with the analysis block below it,
 * compared against the previous month.
 * Data: GET /api/reports/attendance/ot-comparison for the selected month and
 * the month before (departments come from the Department master; Required
 * Manpower is each department's sanctioned headcount).
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { DataTable, KPICard, KPIGrid, PreviewButton, SectionCard, Spinner, Tabs, useToast, type Column, type KPITrend, ExportExcelButton, xlsxPreviewSource } from '@/components/ui';
import { ReportChartCard, ReportGroupedBarChart } from '@/components/ui/ReportCharts';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { monthPeriod, periodLabel, periodQuery, shiftPeriod, type ReportPeriod } from '@/lib/reportPeriod';

interface CompRow {
  id: number;
  slNo: number;
  department: string;
  present: number; ood: number; co: number; cl: number; el: number; wo: number; ho: number; lop: number; mp: number; paid: number;
  overallOtHrs: number; onrollOtHrs: number; contractOtHrs: number;
  mandaysWorked: number; availableManpower: number; requiredManpower: number;
  requiredMandaysPerMonth: number; totalMandaysRequired: number; shortageManpower: number; shortageMandays: number;
}
type Totals = Omit<CompRow, 'id' | 'slNo' | 'department'>;
type NumKey = keyof Totals;

interface Analysis {
  workingDays: number;
  totalMandaysRequired: number;
  totalManpowerShortage: number;
  mandaysShortageFromManpower: number;
  otForManpowerShortage: number;
  mandaysLossCl: number; mandaysLossEl: number; mandaysLossLop: number; mandaysLoss: number;
  otForLeaveLoss: number;
  totalOtRequired: number;
  otDoneOnroll: number; otDoneContract: number; otDoneOverall: number;
  otSaved: number; otExceedOnroll: number;
}

interface MonthData { rows: CompRow[]; totals: Totals | null; analysis: Analysis | null }
const EMPTY: MonthData = { rows: [], totals: null, analysis: null };

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = (m: number) => MONTH_NAMES[m - 1].slice(0, 3);

// Same colours as the attendance codes on the OT Justification tab.
const COL_COLOR: Partial<Record<NumKey, string>> = {
  present: '#16a34a', ood: '#2563eb', co: '#0891b2', cl: '#ea580c', el: '#4f46e5', wo: '#64748b', ho: '#9333ea', lop: '#dc2626', mp: '#d97706',
};

/** Whether a rise in the metric is good news, bad news, or neither — colours the month-on-month change. */
const POLARITY: Partial<Record<NumKey, 1 | -1>> = {
  present: 1, ood: 1, co: 1, paid: 1, mandaysWorked: 1, availableManpower: 1,
  lop: -1, mp: -1, cl: -1, el: -1, shortageManpower: -1, shortageMandays: -1,
};

const fmt = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmt(Math.abs(n))}`;

function changeColor(key: NumKey | null, delta: number, polarity?: 1 | -1) {
  const pol = polarity ?? (key ? POLARITY[key] : undefined);
  if (!delta || !pol) return 'var(--text-muted)';
  return delta * pol > 0 ? 'var(--color-success-text)' : 'var(--color-danger-text)';
}

/** Small "▲ +12" chip under a figure. */
function Delta({ delta, color }: { delta: number; color: string }) {
  if (!delta) return <span className="block text-[10px] leading-tight" style={{ color: 'var(--text-muted)' }}>—</span>;
  return (
    <span className="block text-[10px] font-semibold leading-tight" style={{ color }}>
      {delta > 0 ? '▲' : '▼'} {signed(delta)}
    </span>
  );
}

async function fetchPeriod(p: ReportPeriod): Promise<MonthData> {
  const res = await fetch(`/api/reports/attendance/ot-comparison?${periodQuery(p)}`);
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? 'Failed to load OT comparison');
  return { rows: j.rows ?? [], totals: j.totals ?? null, analysis: j.analysis ?? null };
}

/**
 * `period` is the page's Monthly / Weekly / Day choice; the comparison is with
 * the period before it (last month, last week or the previous day).
 * `year` / `month` still work for a plain monthly caller.
 */
export default function OtComparisonTab({ period: periodProp, year, month }: { period?: ReportPeriod; year?: number; month?: number }) {
  const period = periodProp ?? monthPeriod(year ?? new Date().getFullYear(), month ?? new Date().getMonth() + 1);
  const qs = periodQuery(period);
  const prevPeriod = shiftPeriod(period, -1);
  const prevQs = periodQuery(prevPeriod);
  const toast = useToast();
  // The file follows the table as the user arranged it (Columns menu / header drag).
  const arrangeExport = useReportExportOrder();
  const csvUrl = arrangeExport.url(`/api/reports/attendance/ot-comparison?${qs}&format=csv`);
  const [cur, setCur] = useState<MonthData>(EMPTY);
  const [prev, setPrev] = useState<MonthData>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<'month' | 'compare'>('compare');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, p] = await Promise.all([fetchPeriod(period), fetchPeriod(prevPeriod).catch(() => EMPTY)]);
      setCur(c);
      setPrev(p);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setCur(EMPTY);
      setPrev(EMPTY);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qs, prevQs, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const monthLabel = periodLabel(period);
  const prevLabel = periodLabel(prevPeriod);
  // Short column / legend names: "Oct 2026" for a month, the full label for a week or day.
  const shortOf = (p: ReportPeriod) => (p.mode === 'month' ? `${SHORT(p.month)} ${p.year}` : periodLabel(p));
  const curShort = shortOf(period);
  const prevShort = shortOf(prevPeriod);
  const unitWord = period.mode === 'month' ? 'month' : period.mode === 'week' ? 'week' : 'day';
  const vsLabel = `vs ${prevShort}`;
  const compare = view === 'compare' && !!prev.totals;

  const prevByDept = useMemo(() => new Map(prev.rows.map((r) => [r.department, r])), [prev.rows]);

  // Grand Total rides along as the last row so it lines up under each column.
  const tableRows = useMemo<CompRow[]>(
    () => (cur.totals ? [...cur.rows, { ...cur.totals, id: -1, slNo: 0, department: 'Grand Total' }] : cur.rows),
    [cur],
  );

  const columns = useMemo<Column<CompRow>[]>(() => {
    const num = (key: NumKey, label: string): Column<CompRow> => ({
      key,
      label,
      numeric: true,
      numericValue: (r) => r[key],
      render: (r) => {
        const v = r[key];
        const c = COL_COLOR[key];
        const total = r.id === -1;
        const before = total ? prev.totals?.[key] : prevByDept.get(r.department)?.[key];
        const color = key === 'shortageManpower' || key === 'shortageMandays' ? (v > 0 ? 'var(--color-danger-text)' : undefined) : c && v > 0 ? c : undefined;
        return (
          <span className="inline-flex flex-col items-end">
            <span className={total || (color && v > 0) ? 'font-semibold' : undefined} style={{ color }}>{fmt(v)}</span>
            {compare && before !== undefined && <Delta delta={Math.round((v - before) * 100) / 100} color={changeColor(key, v - before)} />}
          </span>
        );
      },
    });
    return [
      { key: 'slNo', label: 'Sl.No', numeric: true, numericValue: (r) => r.slNo, render: (r) => (r.id === -1 ? '' : r.slNo) },
      {
        key: 'department',
        label: 'Department',
        render: (r) => (r.id === -1 ? <span className="font-bold" style={{ color: 'var(--text-primary)' }}>Grand Total</span> : r.department),
      },
      num('present', 'Present'), num('ood', 'OOD'), num('co', 'CO'), num('cl', 'CL'), num('el', 'EL'), num('wo', 'WO'), num('ho', 'HO'),
      num('lop', 'LOP'), num('mp', 'Missing Punch'), num('paid', 'Paid'),
      num('overallOtHrs', 'Overall OT Hrs'), num('onrollOtHrs', 'Onroll OT Hrs'), num('contractOtHrs', 'Contract OT Hrs'),
      num('mandaysWorked', 'Mandays Worked'), num('availableManpower', 'Available Manpower'), num('requiredManpower', 'Required Manpower'),
      num('requiredMandaysPerMonth', 'Required Mandays / Month'), num('totalMandaysRequired', 'Total Mandays Required'),
      num('shortageManpower', 'Shortage of Manpower'), num('shortageMandays', 'Shortage of Mandays'),
    ];
  }, [compare, prev.totals, prevByDept]);

  // KPI cards: this month's figure with the change from last month.
  const trend = (key: NumKey, unit: string): KPITrend | undefined => {
    if (!cur.totals || !prev.totals) return undefined;
    const d = Math.round((cur.totals[key] - prev.totals[key]) * 100) / 100;
    const pol = POLARITY[key];
    return { direction: !d || !pol ? 'neutral' : d * pol > 0 ? 'up' : 'down', value: `${signed(d)} ${unit}`, label: vsLabel };
  };

  // Month-on-month summary of the grand totals.
  const SUMMARY: Array<{ key: NumKey; label: string }> = [
    { key: 'present', label: 'Present days' }, { key: 'ood', label: 'On duty (OOD)' }, { key: 'co', label: 'Comp-off (CO)' },
    { key: 'cl', label: 'Casual leave (CL)' }, { key: 'el', label: 'Earned leave (EL)' }, { key: 'wo', label: 'Weekly off (WO)' },
    { key: 'ho', label: 'Holiday (HO)' }, { key: 'lop', label: 'Loss of pay (LOP)' }, { key: 'mp', label: 'Missing punch' },
    { key: 'paid', label: 'Paid days' }, { key: 'mandaysWorked', label: 'Mandays worked' }, { key: 'overallOtHrs', label: 'OT hours (overall)' },
    { key: 'onrollOtHrs', label: 'OT hours (onroll)' }, { key: 'contractOtHrs', label: 'OT hours (contract)' },
    { key: 'availableManpower', label: 'Available manpower' }, { key: 'requiredManpower', label: 'Required manpower' },
    { key: 'shortageManpower', label: 'Manpower shortage' }, { key: 'shortageMandays', label: 'Mandays shortage' },
  ];

  const deptLabels = cur.rows.filter((r) => r.mandaysWorked > 0 || r.lop > 0 || (prevByDept.get(r.department)?.mandaysWorked ?? 0) > 0).map((r) => r.department);
  const series = (key: NumKey) => [
    { name: prevShort, values: deptLabels.map((d) => prevByDept.get(d)?.[key] ?? 0), color: '#94a3b8' },
    { name: curShort, values: deptLabels.map((d) => cur.rows.find((r) => r.department === d)?.[key] ?? 0), color: COL_COLOR[key] },
  ];

  const a = cur.analysis;
  const pa = prev.analysis;
  const line = (label: string, k: keyof Analysis, strong = false, polarity?: 1 | -1) => {
    const v = a?.[k] ?? 0;
    const before = pa?.[k];
    return (
      <div className="grid grid-cols-[1fr_5.5rem_5.5rem] items-center gap-3 border-b py-2 text-sm last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
        <span style={{ color: strong ? 'var(--text-primary)' : 'var(--text-secondary)', fontWeight: strong ? 600 : 400 }}>{label}</span>
        <span className="text-right tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>{before !== undefined ? fmt(before) : '—'}</span>
        <span className="text-right tabular-nums" style={{ color: 'var(--text-primary)', fontWeight: strong ? 700 : 500 }}>
          {fmt(v)}
          {before !== undefined && <Delta delta={Math.round((v - before) * 100) / 100} color={changeColor(null, v - before, polarity)} />}
        </span>
      </div>
    );
  };
  const analysisHead = (
    <div className="grid grid-cols-[1fr_5.5rem_5.5rem] gap-3 pb-1 text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
      <span />
      <span className="text-right">{prevShort}</span>
      <span className="text-right">{curShort}</span>
    </div>
  );

  if (loading && !cur.totals) {
    return <div className="flex justify-center py-16"><Spinner /></div>;
  }

  return (
    <div className="space-y-6">
      {cur.totals && a && (
        <KPIGrid columns={4}>
          <KPICard label="Mandays Worked" value={fmt(cur.totals.mandaysWorked)} tone="success" trend={trend('mandaysWorked', 'days')} />
          <KPICard label="Loss of Pay (LOP)" value={fmt(cur.totals.lop)} tone="danger" trend={trend('lop', 'days')} />
          <KPICard label="OT Hours Done" value={fmt(a.otDoneOverall)} tone="accent" subtitle={`Required ${fmt(a.totalOtRequired)} h`} />
          <KPICard label="Manpower Shortage" value={fmt(cur.totals.shortageManpower)} tone="info" trend={trend('shortageManpower', 'people')} />
        </KPIGrid>
      )}

      <SectionCard
        title={`${monthLabel} — Overall Comparison Data`}
        description={
          compare
            ? `Each figure shows its change from ${prevLabel} underneath — green is an improvement, red a decline.`
            : 'Department-wise attendance, OT hours and manpower requirement vs availability (Required Manpower = sanctioned headcount).'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Tabs
              variant="segmented"
              tabs={[{ key: 'month', label: `This ${unitWord}` }, { key: 'compare', label: `Compare ${vsLabel}` }]}
              active={view}
              onChange={setView}
            />
            <PreviewButton source={xlsxPreviewSource(csvUrl, { title: `OT Comparison — ${month}/${year}`, fileName: `ot-comparison-${year}-${month}.xlsx` })} title={`OT Comparison — ${month}/${year}`} fileName={`ot-comparison-${year}-${month}.xlsx`} />
            <ExportExcelButton source={csvUrl} title={`OT Comparison — ${month}/${year}`} fileName={`ot-comparison-${year}-${month}.xlsx`} variant="secondary" size="sm" />
          </div>
        }
        flush
      >
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <DataTable columns={columns} data={tableRows} emptyMessage="No departments found." />
        )}
      </SectionCard>

      {!loading && cur.totals && prev.totals && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <SectionCard title={`${unitWord[0].toUpperCase()}${unitWord.slice(1)}-on-${unitWord} summary`} description={`${prevLabel} → ${monthLabel}, all departments`} flush>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-[11px] uppercase" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                  <th className="px-4 py-2">Metric</th>
                  <th className="px-3 py-2 text-right">{prevShort}</th>
                  <th className="px-3 py-2 text-right">{curShort}</th>
                  <th className="px-4 py-2 text-right">Change</th>
                </tr>
              </thead>
              <tbody>
                {SUMMARY.map(({ key, label }) => {
                  const now = cur.totals![key];
                  const before = prev.totals![key];
                  const d = Math.round((now - before) * 100) / 100;
                  const pct = before ? Math.round((d / Math.abs(before)) * 1000) / 10 : null;
                  return (
                    <tr key={key} className="border-b last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                      <td className="px-4 py-1.5">
                        <span className="inline-flex items-center gap-2">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: COL_COLOR[key] ?? 'var(--border-strong, #cbd5e1)' }} />
                          {label}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-muted)' }}>{fmt(before)}</td>
                      <td className="px-3 py-1.5 text-right font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmt(now)}</td>
                      <td className="px-4 py-1.5 text-right text-xs font-semibold tabular-nums" style={{ color: changeColor(key, d) }}>
                        {d ? `${d > 0 ? '▲' : '▼'} ${signed(d)}${pct !== null ? ` (${pct > 0 ? '+' : ''}${pct}%)` : ''}` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </SectionCard>

          <div className="space-y-6">
            <ReportChartCard title="Mandays worked by department" subtitle={`${prevLabel} vs ${monthLabel}`} className="mb-0" height={260}>
              <ReportGroupedBarChart columns={deptLabels} series={series('mandaysWorked')} />
            </ReportChartCard>
            <ReportChartCard title="Loss of pay by department" subtitle={`${prevLabel} vs ${monthLabel}`} className="mb-0" height={260}>
              <ReportGroupedBarChart columns={deptLabels} series={series('lop')} />
            </ReportChartCard>
          </div>
        </div>
      )}

      {a && !loading && (
        <div className="grid gap-6 lg:grid-cols-2">
          <SectionCard title="Analysis based on Manpower Requirement vs Available">
            {analysisHead}
            {line('Total Mandays required', 'totalMandaysRequired')}
            {line('Total Manpower shortage', 'totalManpowerShortage', false, -1)}
            {line(`Mandays shortage due to Manpower shortage (shortage × ${a.workingDays} days)`, 'mandaysShortageFromManpower', false, -1)}
            {line('OT hours required due to Manpower shortage (Mandays shortage × 8 h)', 'otForManpowerShortage', true, -1)}
          </SectionCard>

          <SectionCard title="Analysis based on Existing Available Manpower">
            {analysisHead}
            {line('Mandays loss due to CL', 'mandaysLossCl', false, -1)}
            {line('Mandays loss due to EL', 'mandaysLossEl', false, -1)}
            {line('Mandays loss due to LOP', 'mandaysLossLop', false, -1)}
            {line('Total Mandays loss due to CL, EL & LOP', 'mandaysLoss', false, -1)}
            {line('OT hours required due to CL, EL & LOP (Mandays loss × 8 h)', 'otForLeaveLoss', true, -1)}
          </SectionCard>

          <SectionCard title="OT required vs done">
            {analysisHead}
            {line('Total OT hours required (Manpower shortage + CL, EL & LOP)', 'totalOtRequired', true, -1)}
            {line('Actual OT hours done — Onroll', 'otDoneOnroll')}
            {line('Actual OT hours done — Contract', 'otDoneContract')}
            {line('Overall OT hours done (Onroll + Contract)', 'otDoneOverall')}
            {line('Overall OT hours saved', 'otSaved', true, 1)}
          </SectionCard>

          <SectionCard title="Onroll OT vs leave loss">
            {analysisHead}
            {line('OT hours required due to CL, EL & LOP', 'otForLeaveLoss', false, -1)}
            {line('Actual OT hours done — Onroll', 'otDoneOnroll')}
            {line('OT hours exceeded (Onroll employees)', 'otExceedOnroll', true)}
          </SectionCard>
        </div>
      )}
    </div>
  );
}
