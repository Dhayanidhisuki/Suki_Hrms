'use client';

/**
 * Training Reports (BRD §41) — generic report viewer. Pick a report type,
 * optional date range, then render the columns/rows returned by
 * /api/training-reports and export to CSV.
 */

import { useMemo, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { Alert, Button, DataTable, KPICard, KPIGrid, PageHeader, PeriodFilter, PreviewButton, SearchableSelect, SectionCard, StatusPillTabs } from '@/components/ui';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import type { Column } from '@/components/ui';
import { exportCsv } from '@/lib/exportCsv';
import { exportXlsx, xlsxBlob } from '@/lib/exportXlsx';
import { ReportChartCard, ReportLineChart, ReportBulletChart, ReportDonutChart } from '@/components/ui/ReportCharts';
import { ReportRankedList, ReportShareBar } from '@/components/ui/ReportRanked';
import { EMP_ID_LABEL } from '@/lib/employeeId';

type Cell = string | number | null;
interface ReportData { type: string; columns: string[]; rows: Cell[][] }

const REPORTS = [
  { value: 'schedule-list', label: 'Schedule List' },
  { value: 'employee-history', label: 'Employee Training History' },
  { value: 'department-wise', label: 'Department-wise Nominations' },
  { value: 'hours', label: 'Training Hours (Monthly)' },
  { value: 'cost', label: 'Training Cost' },
  { value: 'budget', label: 'Budget Utilization' },
  { value: 'effectiveness', label: 'Effectiveness' },
  { value: 'certification', label: 'Certification Register' },
  { value: 'assessment-results', label: 'Assessment Results' },
  { value: 'attendance', label: 'Attendance Register' },
  { value: 'planned-vs-actual', label: 'Planned vs Actual' },
  { value: 'annual', label: 'Annual Training Report' },
  { value: 'monthly', label: 'Monthly Training Report' },
  { value: 'tna', label: 'TNA Report' },
  { value: 'pending', label: 'Pending Training' },
  { value: 'overdue', label: 'Overdue Training' },
  { value: 'upcoming', label: 'Upcoming Training' },
  { value: 'trainer-performance', label: 'Trainer Performance' },
  { value: 'roi', label: 'Training ROI' },
  { value: 'feedback', label: 'Feedback Report' },
];

/** Text columns worth a dropdown when a report has them (first four present are shown). */
const FILTER_COLUMNS = ['Department', 'Program', 'Method', 'Trainer', 'Type', 'Status', 'Result', 'Stage', 'Priority', 'Source', 'Competency', 'Nomination Status', 'Schedule Status', 'Line Status', 'Mandatory', 'Assessment', 'Year'];
/** The first of these a report has is totalled in the fourth KPI card. */
const TOTAL_COLUMNS = ['Training Hours', 'Person-Hours', 'Estimated Cost', 'Est. Cost', 'Utilized', 'Nominations', 'Attendees', 'Participants', 'Sessions Completed', 'Sessions'];
const MONEY_COLUMNS = new Set(['Estimated Cost', 'Est. Cost', 'Utilized']);
const DATE_SCOPES = [{ value: 'period', label: 'For period' }, { value: 'all', label: 'All dates' }];

export default function TrainingReportsPage() {
  const [type, setType] = usePersistedState('type', 'schedule-list');
  const { period, setPeriod, from, to, label: periodText, fileTag } = useReportPeriod();
  const [dateScope, setDateScope] = usePersistedState<'period' | 'all'>('dateScope', 'period');
  /** What the shown report was run for (the period may have changed since). */
  const [ranFor, setRanFor] = useState('');
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ type });
      if (dateScope === 'period') {
        params.set('from', from);
        params.set('to', to);
      }
      const res = await fetch(`/api/training-reports?${params}`);
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed');
      setReport(await res.json());
      setRanFor(dateScope === 'period' ? periodText : 'All dates');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed');
      setReport(null);
    } finally {
      setLoading(false);
    }
  };

  interface RowObj { [key: string]: Cell; id: number }
  const chart = useMemo(() => {
    if (!report || report.rows.length === 0) return null;
    const idx = (label: string) => report.columns.indexOf(label);
    const num = (v: Cell) => (typeof v === 'number' ? v : Number(v) || 0);

    if (report.type === 'hours') {
      const mi = idx('Month'), hi = idx('Training Hours');
      if (mi < 0 || hi < 0) return null;
      const data = report.rows.map((r) => ({ label: String(r[mi] ?? ''), value: num(r[hi]) }));
      return <ReportLineChart data={data} xKey="label" yKey="value" seriesName="Training Hours" />;
    }
    if (report.type === 'department-wise') {
      const di = idx('Department'), ni = idx('Nominations'), ai = idx('Approved');
      if (di < 0 || ni < 0) return null;
      // Approved can never exceed nominations, so it reads as a fill inside the nominations ceiling.
      const data = report.rows.map((r) => ({ name: String(r[di] ?? ''), nominations: num(r[ni]), approved: ai >= 0 ? num(r[ai]) : num(r[ni]) }));
      return ai >= 0
        ? <ReportBulletChart data={data} xKey="name" yKey="approved" trackKey="nominations" seriesName="Approved" trackName="Nominations" />
        : <ReportBulletChart data={data} xKey="name" yKey="nominations" seriesName="Nominations" />;
    }
    if (report.type === 'cost') {
      const pi = idx('Program'), ci = idx('Estimated Cost');
      if (pi < 0 || ci < 0) return null;
      const totals = new Map<string, number>();
      for (const r of report.rows) {
        const program = String(r[pi] ?? '');
        if (program === 'TOTAL' || program === '') continue;
        totals.set(program, (totals.get(program) ?? 0) + num(r[ci]));
      }
      const data = Array.from(totals.entries()).map(([name, count]) => ({ name, count }));
      return <ReportRankedList data={data} labelKey="name" valueKey="count" />;
    }
    if (report.type === 'budget') {
      const ui = idx('Utilized'), bi = idx('Balance');
      if (ui < 0 || bi < 0) return null;
      const utilized = report.rows.reduce((sum, r) => sum + num(r[ui]), 0);
      const balance = report.rows.reduce((sum, r) => sum + num(r[bi]), 0);
      return <ReportShareBar data={[{ name: 'Utilized', value: utilized }, { name: 'Balance', value: Math.max(balance, 0) }]} labelKey="name" valueKey="value" />;
    }
    if (report.type === 'effectiveness') {
      const ri = idx('Rating');
      if (ri < 0) return null;
      const counts = new Map<string, number>();
      for (const r of report.rows) {
        const label = r[ri] === null || r[ri] === undefined || r[ri] === '' ? 'Unrated' : String(r[ri]);
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
      const data = Array.from(counts.entries()).map(([name, value]) => ({ name, value }));
      // A donut only reads for a handful of ratings; a long tail goes to a ranked list.
      if (data.length > 6) return <ReportRankedList data={data} labelKey="name" valueKey="value" unit="evaluation" />;
      return <ReportDonutChart data={data} centerSubtext="evaluations" />;
    }
    return null;
  }, [report]);

  const allRows: RowObj[] = useMemo(() => (report?.rows ?? []).map((r, i) => {
    const o: RowObj = { id: i };
    report?.columns.forEach((c, ci) => { o[c] = r[ci]; });
    return o;
  }), [report]);
  // Dropdowns for the report's own text columns (Department, Program, Method, Status…).
  const filterDefs = useMemo<FilterDef<RowObj>[]>(
    () => FILTER_COLUMNS.filter((c) => report?.columns.includes(c)).slice(0, 4).map((c) => ({
      key: `col:${c}`, label: c.endsWith('s') ? c : `${c}s`, get: (row: RowObj) => (row[c] == null ? '' : String(row[c])),
    })),
    [report],
  );
  const tf = useTableFilters(allRows, filterDefs);
  // TOTAL rows (cost report) are summaries, not data — keep them out of the filtered view's counts.
  const tableData = tf.filtered;
  const kpi = useMemo(() => {
    const cols = report?.columns ?? [];
    const dataRows = tableData.filter((r) => !Object.values(r).some((v) => v === 'TOTAL'));
    const distinct = (c: string) => (cols.includes(c) ? new Set(dataRows.map((r) => r[c]).filter((v) => v != null && v !== '')).size : null);
    const totalCol = TOTAL_COLUMNS.find((c) => cols.includes(c)) ?? null;
    const total = totalCol ? dataRows.reduce((s, r) => s + (typeof r[totalCol] === 'number' ? (r[totalCol] as number) : Number(r[totalCol]) || 0), 0) : null;
    return {
      rows: dataRows.length,
      employees: distinct('Employee'),
      programs: distinct('Program') ?? distinct('Schedule') ?? distinct('Department'),
      programsLabel: cols.includes('Program') ? 'Programs' : cols.includes('Schedule') ? 'Sessions' : 'Departments',
      totalCol,
      total,
    };
  }, [report, tableData]);
  const cols: Column<RowObj>[] = (report?.columns ?? []).map((c) => ({
    key: c, label: c, sortable: c === EMP_ID_LABEL, render: (row) => String(row[c] ?? '—'),
  }));
  const exportRows = () => tableData.map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'id')));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Reports"
        description="Pick a report type and a period (Monthly, Weekly or Day — or all dates), then export the result."
      />

      {report && (
        <KPIGrid columns={4}>
          <KPICard label="Rows" value={kpi.rows} tone="info" subtitle={ranFor} />
          <KPICard label="Employees" value={kpi.employees ?? '—'} tone="accent" subtitle={kpi.employees == null ? 'Not in this report' : 'Distinct people'} />
          <KPICard label={kpi.programsLabel} value={kpi.programs ?? '—'} tone="success" subtitle={kpi.programs == null ? 'Not in this report' : 'Distinct'} />
          <KPICard
            label={kpi.totalCol ? `Total ${kpi.totalCol.toLowerCase()}` : 'Total'}
            value={kpi.total == null ? '—' : kpi.totalCol && MONEY_COLUMNS.has(kpi.totalCol) ? `₹${kpi.total.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : kpi.total.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
            tone="warning"
            subtitle={kpi.total == null ? 'No total column' : 'Sum of the rows shown'}
          />
        </KPIGrid>
      )}

      <SectionCard title="Filters">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex w-72 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Report</label>
            <SearchableSelect
              value={type}
              options={REPORTS.map((r) => ({ value: r.value, label: r.label }))}
              onChange={(v) => { if (v !== '') setType(String(v)); }}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Period</label>
            <div className="flex flex-wrap items-center gap-2">
              <StatusPillTabs items={DATE_SCOPES} value={dateScope} onChange={(v) => setDateScope(v as 'period' | 'all')} idPrefix="report-date-scope" />
              <PeriodFilter value={period} onChange={setPeriod} disabled={dateScope === 'all'} />
            </div>
          </div>
          <Button variant="primary" onClick={run} loading={loading}>
            {loading ? 'Running…' : 'Run Report'}
          </Button>
          {report && (
            <>
              <PreviewButton
                source={async () => xlsxBlob(exportRows(), String(type))} disabled={!tableData.length}
                title={`${REPORTS.find((r) => r.value === type)?.label ?? 'Training Report'} — ${ranFor}`}
                fileName={`${type}${dateScope === 'period' ? `-${fileTag}` : ''}.xlsx`}
                size="md"
              />
              <Button
                onClick={() => exportCsv(`${type}.csv`, exportRows())}
              >
                Export CSV
              </Button>
              <Button
                onClick={() => exportXlsx(`${type}.xlsx`, exportRows(), String(type))}
              >
                Export Excel
              </Button>
              <Button
                onClick={() => window.print()}
                title="Print or save as PDF via the browser print dialog"
              >
                Print / PDF
              </Button>
            </>
          )}
        </div>
      </SectionCard>

      {error && <Alert tone="danger">{error}</Alert>}

      {report && chart && (
        <ReportChartCard title={REPORTS.find((r) => r.value === type)?.label ?? 'Chart'}>
          {chart}
        </ReportChartCard>
      )}

      {report && (
        <SectionCard title={REPORTS.find((r) => r.value === type)?.label} description={ranFor} count={tableData.length} flush>
          <DataTable variant="card" clientPaging columns={cols} data={tableData} loading={loading} filters={filterDefs.length ? tf.controls : undefined} emptyMessage={report.rows.length ? 'No rows match these filters.' : 'No rows for this report.'} />
        </SectionCard>
      )}
    </div>
  );
}
