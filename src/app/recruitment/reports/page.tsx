/**
 * Recruitment Reports — BRD §18.
 * Single page with tabs for 9 report types.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { DataTable, PageHeader, StatusBadge, statusTone, Tabs, useToast, type Column as TableColumn } from '@/components/ui';
import { ReportChartCard, ReportBarChart, ReportDonutChart, ReportGroupedBarChart } from '@/components/ui/ReportCharts';

const REPORT_TABS = [
  { key: 'pipeline', label: 'Applicant Pipeline' },
  { key: 'time-to-hire', label: 'Time-to-Hire' },
  { key: 'sla-breach', label: 'SLA Breach' },
  { key: 'source-wise', label: 'Source-wise' },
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
  'source-wise': [
    { key: 'channel', label: 'Channel' },
    { key: 'total', label: 'Total' },
    { key: 'joined', label: 'Joined' },
    { key: 'conversionRate', label: 'Conversion %' },
  ],
  'offer-acceptance': [
    { key: 'offerNo', label: 'Offer No' },
    { key: 'candidate', label: 'Candidate' },
    { key: 'status', label: 'Status' },
    { key: 'proposedSalary', label: 'CTC' },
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

/** Status-shaped report columns render as pills; counts/scores/sums right-align. */
const STATUS_KEYS = new Set(['status', 'joiningStatus', 'result']);
const NUMERIC_KEYS = new Set(['daysToHire', 'daysInStage', 'slaDays', 'total', 'joined', 'conversionRate', 'proposedSalary', 'totalScore']);

function groupLabel(row: Record<string, unknown>, key: string): string {
  const v = row[key];
  if (v === null || v === undefined || v === '') return 'Unknown';
  if (typeof v === 'object' && 'name' in (v as Record<string, unknown>)) return String((v as Record<string, unknown>).name);
  return String(v);
}

type ChartConfig =
  | { type: 'bar'; groupBy: string; horizontal?: boolean }
  | { type: 'avgBar'; groupBy: string; valueKey: string; horizontal?: boolean }
  | { type: 'donut'; groupBy: string }
  | { type: 'grouped'; xKey: string; series: { key: string; name: string }[] };

const CHART_CONFIG: Partial<Record<ReportKey, ChartConfig>> = {
  pipeline: { type: 'bar', groupBy: 'status' },
  'time-to-hire': { type: 'avgBar', groupBy: 'department', valueKey: 'daysToHire' },
  'sla-breach': { type: 'bar', groupBy: 'stage', horizontal: true },
  'source-wise': { type: 'grouped', xKey: 'channel', series: [{ key: 'total', name: 'Total' }, { key: 'joined', name: 'Joined' }] },
  'offer-acceptance': { type: 'donut', groupBy: 'status' },
  rejection: { type: 'donut', groupBy: 'reason' },
  'interviewer-perf': { type: 'avgBar', groupBy: 'interviewer', valueKey: 'totalScore', horizontal: true },
  joining: { type: 'donut', groupBy: 'joiningStatus' },
  bgv: { type: 'donut', groupBy: 'status' },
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

/** Report rows come back as arbitrary records — give each a stable id for DataTable. */
type ReportRow = Record<string, unknown> & { id: number };

export default function RecruitmentReportsPage() {
  const [activeReport, setActiveReport] = useState<ReportKey>('pipeline');
  const [data, setData] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(false);
  const toast = useToast();

  const fetchData = useCallback(async (report: ReportKey) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/recruitment/reports?type=${report}`);
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: Record<string, unknown>[] } = await res.json();
      setData(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
      setData([]);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchData(activeReport);
  }, [activeReport, fetchData]);

  const columns = COLUMNS[activeReport];
  const chartConfig = CHART_CONFIG[activeReport];

  const chart = useMemo(() => {
    if (!chartConfig || data.length === 0) return null;
    if (chartConfig.type === 'grouped') {
      const xKey = chartConfig.xKey;
      const labels = data.map((r) => groupLabel(r, xKey));
      return (
        <ReportGroupedBarChart
          columns={labels}
          series={chartConfig.series.map((s) => ({
            name: s.name,
            values: data.map((r) => Number(r[s.key]) || 0),
          }))}
        />
      );
    }
    if (chartConfig.type === 'bar') {
      const counts = new Map<string, number>();
      for (const r of data) {
        const label = groupLabel(r, chartConfig.groupBy);
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      const chartData = Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
      return <ReportBarChart data={chartData} horizontal={chartConfig.horizontal} xKey="name" yKey="count" seriesName="Count" />;
    }
    if (chartConfig.type === 'avgBar') {
      const sums = new Map<string, { total: number; n: number }>();
      for (const r of data) {
        const label = groupLabel(r, chartConfig.groupBy);
        const v = Number(r[chartConfig.valueKey]) || 0;
        const cur = sums.get(label) ?? { total: 0, n: 0 };
        cur.total += v; cur.n += 1;
        sums.set(label, cur);
      }
      const chartData = Array.from(sums.entries()).map(([name, { total, n }]) => ({ name, avg: n ? total / n : 0 }));
      return <ReportBarChart data={chartData} horizontal={chartConfig.horizontal} xKey="name" yKey="avg" seriesName="Average" />;
    }
    if (chartConfig.type === 'donut') {
      const counts = new Map<string, number>();
      for (const r of data) {
        const label = groupLabel(r, chartConfig.groupBy);
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      const chartData = Array.from(counts.entries()).map(([name, value]) => ({ name, value }));
      return <ReportDonutChart data={chartData} centerSubtext="records" />;
    }
    return null;
  }, [chartConfig, data]);

  const tableColumns: TableColumn<ReportRow>[] = columns.map((c) => ({
    key: c.key,
    label: c.label,
    numeric: NUMERIC_KEYS.has(c.key),
    render: (row) => {
      const text = formatValue(row, c.key);
      return STATUS_KEYS.has(c.key) ? <StatusBadge tone={statusTone(text)} dot>{text}</StatusBadge> : text;
    },
  }));
  const tableData: ReportRow[] = data.map((row, i) => ({ ...row, id: i }));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Recruitment"
        title="Recruitment Reports"
        description="BRD §18 — 9 report types."
      />

      <div className="overflow-x-auto">
        <Tabs<ReportKey> tabs={[...REPORT_TABS]} active={activeReport} onChange={setActiveReport} />
      </div>

      <DataTable
        variant="card"
        columns={tableColumns}
        data={tableData}
        loading={loading}
        emptyMessage="No data for this report."
      />

      {chart && (
        <ReportChartCard title={REPORT_TABS.find((t) => t.key === activeReport)?.label ?? 'Chart'}>
          {chart}
        </ReportChartCard>
      )}

      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
        Showing {data.length} record{data.length !== 1 ? 's' : ''}.
      </p>
    </div>
  );
}
