/**
 * Recruitment Reports — BRD §18.
 * Single page with tabs for 8 report types.
 */

'use client';

import { Suspense, useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DataTable, PageHeader, StatusBadge, statusTone, Tabs, useToast, type Column as TableColumn } from '@/components/ui';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { ReportChartCard, ReportBulletChart, ReportDonutChart, ReportGroupedBarChart } from '@/components/ui/ReportCharts';
import { ReportRankedList, ReportShareBar } from '@/components/ui/ReportRanked';
import { ReportLollipopChart, ReportPieChart, ReportRadialChart } from '@/components/ui/ReportVariety';

const REPORT_TABS = [
  { key: 'pipeline', label: 'Applicants by Stage' },
  { key: 'time-to-hire', label: 'Time-to-Hire' },
  { key: 'sla-breach', label: 'SLA Breach' },
  { key: 'offer-acceptance', label: 'Offer Acceptance' },
  { key: 'rejection', label: 'Rejection' },
  { key: 'interviewer-perf', label: 'Interviewer Performance' },
  { key: 'joining', label: 'Joining' },
  { key: 'bgv', label: 'BGV Status' },
] as const;

type ReportKey = (typeof REPORT_TABS)[number]['key'];

interface Column {
  key: string;
  label: string;
}

const COLUMNS: Record<ReportKey, Column[]> = {
  pipeline: [
    { key: 'applicationNo', label: 'App No' },
    { key: 'name', label: 'Name' },
    { key: 'department', label: 'Department' },
    { key: 'designation', label: 'Designation' },
    { key: 'status', label: 'Status' },
    { key: 'source', label: 'Source' },
  ],
  'time-to-hire': [
    { key: 'candidate', label: 'Candidate' },
    { key: 'department', label: 'Department' },
    { key: 'designation', label: 'Designation' },
    { key: 'daysToHire', label: 'Days to Hire' },
  ],
  'sla-breach': [
    { key: 'candidate', label: 'Candidate' },
    { key: 'applicationNo', label: 'App No' },
    { key: 'stage', label: 'Stage' },
    { key: 'daysInStage', label: 'Days in Stage' },
    { key: 'slaDays', label: 'SLA (days)' },
  ],
  'offer-acceptance': [
    { key: 'offerNo', label: 'Offer No' },
    { key: 'candidate', label: 'Candidate' },
    { key: 'status', label: 'Status' },
    { key: 'ctc', label: 'CTC' },
  ],
  rejection: [
    { key: 'candidate', label: 'Candidate' },
    { key: 'applicationNo', label: 'App No' },
    { key: 'department', label: 'Department' },
    { key: 'rejectedAt', label: 'Rejected At' },
    { key: 'reason', label: 'Reason' },
  ],
  'interviewer-perf': [
    { key: 'interviewer', label: 'Interviewer' },
    { key: 'candidate', label: 'Candidate' },
    { key: 'totalScore', label: 'Score' },
    { key: 'result', label: 'Result' },
    { key: 'recommendation', label: 'Recommendation' },
  ],
  joining: [
    { key: 'candidate', label: 'Candidate' },
    { key: 'department', label: 'Department' },
    { key: 'joiningDate', label: 'Joining Date' },
    { key: 'joiningStatus', label: 'Status' },
  ],
  bgv: [
    { key: 'candidate', label: 'Candidate' },
    { key: 'step', label: 'BGV Step' },
    { key: 'status', label: 'Status' },
    { key: 'performedAt', label: 'Performed At' },
  ],
};

/**
 * Some report APIs return the raw records (candidate as an object, status /
 * source / BGV step nested) — the columns read plain keys, so those showed
 * "—" or "[object Object]". Flatten each row once, on load, so the table,
 * filters and charts all see the same plain values.
 */
function flattenRow(report: ReportKey, row: Record<string, unknown>): Record<string, unknown> {
  const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : null);
  const person = (v: unknown) => {
    const o = obj(v);
    return o ? `${o.firstName ?? ''} ${o.lastName ?? ''}`.trim() || null : (v as string | null) ?? null;
  };
  const candidate = obj(row.candidate);
  switch (report) {
    case 'pipeline':
      return {
        ...row,
        name: person(row),
        status: obj(row.currentStatus)?.statusName ?? null,
        source: obj(row.sourceChannel)?.channelName ?? 'Not set',
      };
    case 'offer-acceptance':
      return { ...row, candidate: person(row.candidate), ctc: row.ctc ?? row.proposedSalary ?? null };
    case 'joining':
      return {
        ...row,
        candidate: person(row.candidate),
        department: obj(candidate?.department)?.name ?? null,
        designation: obj(candidate?.designation)?.name ?? null,
        joiningDate: row.actualJoiningDate ?? row.joiningDate ?? null,
      };
    case 'bgv':
      return { ...row, candidate: person(row.candidate), step: obj(row.bgvStep)?.stepName ?? null };
    default:
      return row;
  }
}

/** Status-shaped report columns render as pills; counts/scores/sums right-align. */
const STATUS_KEYS = new Set(['status', 'joiningStatus', 'result']);
const NUMERIC_KEYS = new Set(['daysToHire', 'daysInStage', 'slaDays', 'total', 'joined', 'conversionRate', 'proposedSalary', 'ctc', 'totalScore']);

function groupLabel(row: Record<string, unknown>, key: string): string {
  const v = row[key];
  if (v === null || v === undefined || v === '') return 'Unknown';
  if (typeof v === 'object' && 'name' in (v as Record<string, unknown>)) return String((v as Record<string, unknown>).name);
  return String(v);
}

/** Part-of-whole drawings; each falls back to a ranked list past 6 categories (a pie of 9 slices says nothing). */
type PartKind = 'donut' | 'pie' | 'radial' | 'share';

type ChartConfig =
  | { type: 'ranked'; groupBy: string }
  | { type: 'avgLollipop'; groupBy: string; valueKey: string; unit: string }
  | { type: 'avgBullet'; groupBy: string; valueKey: string }
  | { type: 'part'; groupBy: string; kind: PartKind }
  | { type: 'grouped'; xKey: string; series: { key: string; name: string }[] };

const CHART_CONFIG: Partial<Record<ReportKey, ChartConfig>> = {
  pipeline: { type: 'ranked', groupBy: 'status' },
  'time-to-hire': { type: 'avgLollipop', groupBy: 'department', valueKey: 'daysToHire', unit: 'days' },
  'sla-breach': { type: 'part', groupBy: 'stage', kind: 'radial' },
  'offer-acceptance': { type: 'part', groupBy: 'status', kind: 'donut' },
  rejection: { type: 'part', groupBy: 'reason', kind: 'pie' },
  'interviewer-perf': { type: 'avgBullet', groupBy: 'interviewer', valueKey: 'totalScore' },
  joining: { type: 'part', groupBy: 'joiningStatus', kind: 'donut' },
  bgv: { type: 'part', groupBy: 'status', kind: 'share' },
};

function formatValue(row: Record<string, unknown>, key: string): string {
  const v = row[key];
  if (v === null || v === undefined) return '—';
  if (typeof v === 'object' && 'name' in (v as Record<string, unknown>)) return String((v as Record<string, unknown>).name);
  if (key.includes('Date') || key.includes('At')) {
    try { return new Date(v as string).toLocaleDateString(); } catch { return String(v); }
  }
  if (key === 'proposedSalary' || key === 'ctc') {
    const n = Number(v);
    return isNaN(n) ? String(v) : `₹${n.toLocaleString()}`;
  }
  return String(v);
}

type DataRow = Record<string, unknown>;
const pick = (r: DataRow, ...path: string[]): string => {
  let v: unknown = r;
  for (const k of path) v = v && typeof v === 'object' ? (v as DataRow)[k] : undefined;
  return v === null || v === undefined ? '' : String(v);
};
const monthOf = (...paths: string[][]) => (r: DataRow) => monthKey(paths.map((p) => pick(r, ...p)).find(Boolean) ?? '');
const monthDef = (...paths: string[][]): FilterDef<DataRow> => ({ key: 'month', label: 'Months', get: monthOf(...paths), format: formatMonthKey, sort: 'desc' });
const valueDef = (key: string, label: string, ...path: string[]): FilterDef<DataRow> => ({ key, label, get: (r) => pick(r, ...path) });

/** Dropdowns per report — each report returns its own record shape, so the dimensions differ. */
const REPORT_FILTERS: Record<ReportKey, FilterDef<DataRow>[]> = {
  pipeline: [monthDef(['createdAt']), valueDef('department', 'Departments', 'department', 'name'), valueDef('designation', 'Designations', 'designation', 'name'), valueDef('source', 'Sources', 'sourceChannel', 'channelName'), valueDef('stage', 'Stages', 'currentStatus', 'statusName')],
  'time-to-hire': [monthDef(['joinedAt']), valueDef('department', 'Departments', 'department'), valueDef('designation', 'Designations', 'designation')],
  'sla-breach': [valueDef('stage', 'Stages', 'stage')],
  'offer-acceptance': [monthDef(['createdAt']), valueDef('status', 'Statuses', 'status')],
  rejection: [monthDef(['rejectedAt']), valueDef('department', 'Departments', 'department'), valueDef('designation', 'Designations', 'designation')],
  'interviewer-perf': [monthDef(['calculatedAt']), valueDef('interviewer', 'Interviewers', 'interviewer'), valueDef('result', 'Results', 'result'), valueDef('recommendation', 'Recommendations', 'recommendation')],
  joining: [monthDef(['actualJoiningDate'], ['joiningDate'], ['createdAt']), valueDef('department', 'Departments', 'department'), valueDef('designation', 'Designations', 'designation')],
  bgv: [monthDef(['performedAt'], ['createdAt']), valueDef('step', 'BGV Steps', 'bgvStep', 'stepName'), valueDef('status', 'Statuses', 'status')],
};

/** Report rows come back as arbitrary records — give each a stable id for DataTable. */
type ReportRow = Record<string, unknown> & { id: number };

export default function RecruitmentReportsPage() {
  // useSearchParams needs a Suspense boundary during prerender.
  return (
    <Suspense fallback={null}>
      <RecruitmentReportsInner />
    </Suspense>
  );
}

function RecruitmentReportsInner() {
  // The selected report lives in the URL (?report=rejection) so a tab can be opened or shared directly.
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const requested = searchParams.get('report');
  const activeReport: ReportKey = REPORT_TABS.some((t) => t.key === requested) ? (requested as ReportKey) : 'pipeline';
  const setActiveReport = (k: ReportKey) => router.replace(`${pathname}?report=${k}`, { scroll: false });
  const latest = useRef<ReportKey>(activeReport);
  const [data, setData] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(false);
  const toast = useToast();

  const fetchData = useCallback(async (report: ReportKey) => {
    latest.current = report;
    setLoading(true);
    setData([]);
    try {
      const res = await fetch(`/api/recruitment/reports?type=${report}`);
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: Record<string, unknown>[] } = await res.json();
      if (latest.current !== report) return; // a newer tab was opened meanwhile
      setData(json.data.map((row) => flattenRow(report, row)));
    } catch (err) {
      if (latest.current !== report) return;
      toast.error(err instanceof Error ? err.message : 'Unknown error');
      setData([]);
    } finally {
      if (latest.current === report) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData(activeReport);
  }, [activeReport, fetchData]);

  // Dropdowns narrow the table, the chart and the record count together.
  const f = useTableFilters(data, REPORT_FILTERS[activeReport]);
  const rows = f.filtered;

  const columns = COLUMNS[activeReport];
  const chartConfig = CHART_CONFIG[activeReport];

  // Plot height per drawing — a pie or dial wants more room than a ranked list.
  const { chart, chartHeight } = useMemo<{ chart: ReactNode; chartHeight?: number }>(() => {
    if (!chartConfig || rows.length === 0) return { chart: null };
    const countBy = (key: string) => {
      const counts = new Map<string, number>();
      for (const r of rows) {
        const label = groupLabel(r, key);
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      return Array.from(counts.entries()).map(([name, value]) => ({ name, value }));
    };
    const averageBy = (key: string, valueKey: string) => {
      const sums = new Map<string, { total: number; n: number }>();
      for (const r of rows) {
        const label = groupLabel(r, key);
        const v = Number(r[valueKey]) || 0;
        const cur = sums.get(label) ?? { total: 0, n: 0 };
        cur.total += v; cur.n += 1;
        sums.set(label, cur);
      }
      return Array.from(sums.entries()).map(([name, { total, n }]) => ({ name, avg: n ? total / n : 0 }));
    };

    if (chartConfig.type === 'grouped') {
      const xKey = chartConfig.xKey;
      const labels = rows.map((r) => groupLabel(r, xKey));
      return {
        chart: (
          <ReportGroupedBarChart
            columns={labels}
            series={chartConfig.series.map((s) => ({
              name: s.name,
              values: rows.map((r) => Number(r[s.key]) || 0),
            }))}
          />
        ),
      };
    }
    if (chartConfig.type === 'ranked') {
      return { chart: <ReportRankedList data={countBy(chartConfig.groupBy)} labelKey="name" valueKey="value" unit="record" /> };
    }
    if (chartConfig.type === 'avgLollipop') {
      const unit = chartConfig.unit;
      return {
        chart: (
          <ReportLollipopChart
            data={averageBy(chartConfig.groupBy, chartConfig.valueKey)}
            xKey="name"
            yKey="avg"
            seriesName="Average"
            valueFormatter={(v) => `${Math.round(v * 10) / 10} ${unit}`}
          />
        ),
      };
    }
    if (chartConfig.type === 'avgBullet') {
      return {
        chart: (
          <ReportBulletChart
            data={averageBy(chartConfig.groupBy, chartConfig.valueKey)}
            xKey="name"
            yKey="avg"
            seriesName="Average"
            trackName="Highest"
            valueFormatter={(v) => String(Math.round(v * 10) / 10)}
          />
        ),
      };
    }
    // part-of-whole
    const chartData = countBy(chartConfig.groupBy);
    if (chartData.length > 6) {
      return { chart: <ReportRankedList data={chartData} labelKey="name" valueKey="value" unit="record" /> };
    }
    if (chartConfig.kind === 'pie') return { chart: <ReportPieChart data={chartData} centerText={`${rows.length} records`} />, chartHeight: 280 };
    if (chartConfig.kind === 'radial') return { chart: <ReportRadialChart data={chartData} />, chartHeight: 280 };
    if (chartConfig.kind === 'share') return { chart: <ReportShareBar data={chartData} labelKey="name" valueKey="value" /> };
    return { chart: <ReportDonutChart data={chartData} centerSubtext="records" /> };
  }, [chartConfig, rows]);

  const tableColumns: TableColumn<ReportRow>[] = columns.map((c) => ({
    key: c.key,
    label: c.label,
    numeric: NUMERIC_KEYS.has(c.key),
    render: (row) => {
      const text = formatValue(row, c.key);
      return STATUS_KEYS.has(c.key) ? <StatusBadge tone={statusTone(text)} dot>{text}</StatusBadge> : text;
    },
  }));
  const tableData: ReportRow[] = rows.map((row, i) => ({ ...row, id: i }));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Recruitment"
        title="Recruitment Reports"
        description="BRD §18 — 8 report types."
      />

      <div className="overflow-x-auto">
        <Tabs<ReportKey> tabs={[...REPORT_TABS]} active={activeReport} onChange={(k) => { setActiveReport(k); f.reset(); }} />
      </div>

      <div className="flex flex-wrap items-center gap-2">{f.controls}</div>

      <DataTable
        variant="card"
        columns={tableColumns}
        data={tableData}
        loading={loading}
        emptyMessage="No data for this report."
      />

      {chart && (
        <ReportChartCard title={REPORT_TABS.find((t) => t.key === activeReport)?.label ?? 'Chart'} height={chartHeight}>
          {chart}
        </ReportChartCard>
      )}

      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
        Showing {rows.length} record{rows.length !== 1 ? 's' : ''}{f.activeCount > 0 ? ` of ${data.length}` : ''}.
      </p>
    </div>
  );
}
