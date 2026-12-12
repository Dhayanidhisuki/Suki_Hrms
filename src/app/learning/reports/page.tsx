'use client';

/**
 * Training Reports (BRD §41) — generic report viewer. Pick a report type,
 * optional date range (and, for reports about people, a department or one
 * employee), then render the columns/rows returned by /api/training-reports
 * and export to CSV, Excel or PDF.
 */

import { useEffect, useMemo, useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import { Alert, Button, DataTable, KPICard, KPIGrid, PageHeader, PeriodFilter, PreviewButton, SearchableSelect, SectionCard, StatusPillTabs } from '@/components/ui';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import type { Column } from '@/components/ui';
import { exportCsv } from '@/lib/exportCsv';
import { exportXlsx, xlsxBlob } from '@/lib/exportXlsx';
import { ReportChartCard, ReportLineChart, ReportBulletChart, ReportDonutChart } from '@/components/ui/ReportCharts';
import { ReportRankedList, ReportShareBar } from '@/components/ui/ReportRanked';
import { EMP_ID_LABEL, empId } from '@/lib/employeeId';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { generateReportTablePdf } from '@/lib/reportTablePdf';
import { downloadFile } from '@/lib/export-utils';

type Cell = string | number | null;
interface ReportData { type: string; columns: string[]; rows: Cell[][] }

/** `people`: the report lists employees, so the Department and Employee filters apply. `dated`: the period applies. */
const REPORTS = [
  { value: 'schedule-list', label: 'Schedule List', dated: true },
  { value: 'employee-history', label: 'Employee Training History', people: true, dated: true },
  { value: 'course-completion', label: 'Course Completion', people: true, dated: true },
  { value: 'skill-levels', label: 'Skill Levels', people: true },
  { value: 'department-wise', label: 'Department-wise Nominations', people: true },
  { value: 'hours', label: 'Training Hours (Monthly)', dated: true },
  { value: 'cost', label: 'Training Cost', dated: true },
  { value: 'budget', label: 'Budget Utilization' },
  { value: 'effectiveness', label: 'Effectiveness', people: true, dated: true },
  { value: 'certification', label: 'Certification Register', people: true, dated: true },
  { value: 'assessment-results', label: 'Assessment Results', people: true, dated: true },
  { value: 'attendance', label: 'Attendance Register', people: true, dated: true },
  { value: 'planned-vs-actual', label: 'Planned vs Actual' },
  { value: 'annual', label: 'Annual Training Report' },
  { value: 'monthly', label: 'Monthly Training Report' },
  { value: 'tna', label: 'TNA Report', people: true, dated: true },
  { value: 'pending', label: 'Pending Training', people: true },
  { value: 'overdue', label: 'Overdue Training', people: true },
  { value: 'upcoming', label: 'Upcoming Training', people: true },
  { value: 'trainer-performance', label: 'Trainer Performance', dated: true },
  { value: 'roi', label: 'Training ROI', dated: true },
  { value: 'feedback', label: 'Feedback Report', people: true, dated: true },
] as Array<{ value: string; label: string; people?: boolean; dated?: boolean }>;

/** Text columns worth a dropdown when a report has them (first four present are shown). */
const FILTER_COLUMNS = ['Department', 'Program', 'Skill', 'Course', 'Overdue', 'Method', 'Trainer', 'Type', 'Status', 'Result', 'Stage', 'Priority', 'Source', 'Competency', 'Nomination Status', 'Schedule Status', 'Line Status', 'Mandatory', 'Assessment', 'Year'];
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
  const [departmentId, setDepartmentId] = usePersistedState('departmentId', '');
  const [employeeId, setEmployeeId] = usePersistedState('employeeId', '');
  const [departments, setDepartments] = useState<Array<{ id: number; name: string }>>([]);
  const dir = useEmployeeDirectory();
  const def = REPORTS.find((r) => r.value === type) ?? REPORTS[0];

  useEffect(() => {
    void (async () => {
      const res = await fetch('/api/masters/departments?limit=500');
      if (res.ok) setDepartments((await res.json()).data ?? []);
    })();
  }, []);

  // Employees for the picker — in the chosen department when one is picked.
  const employeeOptions = useMemo(() => {
    const dept = departmentId ? Number(departmentId) : null;
    return [...dir.byId.values()]
      .filter((e) => !dept || e.departmentId === dept)
      .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name))
      .map((e) => ({ value: String(e.id), label: `${e.name} (${empId(e)})${e.isActive ? '' : ' — left'}` }));
  }, [dir.byId, departmentId]);

  const run = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ type });
      if (dateScope === 'period' && def.dated) {
        params.set('from', from);
        params.set('to', to);
      }
      if (def.people) {
        if (departmentId) params.set('departmentId', departmentId);
        if (employeeId) params.set('employeeId', employeeId);
      }
      const res = await fetch(`/api/training-reports?${params}`);
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed');
      setReport(await res.json());
      const who = def.people
        ? [departmentId ? departments.find((d) => String(d.id) === departmentId)?.name : null, employeeId ? employeeOptions.find((o) => o.value === employeeId)?.label : null].filter(Boolean).join(' · ')
        : '';
      setRanFor([def.dated ? (dateScope === 'period' ? periodText : 'All dates') : 'As of today', who].filter(Boolean).join(' · '));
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
    if (report.type === 'skill-levels' || report.type === 'course-completion') {
      const si = idx('Status');
      if (si < 0) return null;
      const counts = new Map<string, number>();
      for (const r of report.rows) counts.set(String(r[si] ?? '—'), (counts.get(String(r[si] ?? '—')) ?? 0) + 1);
      const data = Array.from(counts.entries()).map(([name, value]) => ({ name, value }));
      return <ReportShareBar data={data} labelKey="name" valueKey="value" />;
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

  /** The rows shown (after the table's own filters) as a PDF — columns sized to their longest text. */
  const exportPdf = async () => {
    if (!report) return;
    const numeric = (c: string) => tableData.every((r) => r[c] == null || typeof r[c] === 'number');
    const columns = report.columns.map((c) => {
      const longest = Math.max(c.length, ...tableData.slice(0, 500).map((r) => String(r[c] ?? '').length));
      return { label: c, width: Math.min(Math.max(longest * 4.2 + 8, 40), 200), align: numeric(c) ? ('right' as const) : ('left' as const), value: (r: RowObj) => String(r[c] ?? '—') };
    });
    const bytes = await generateReportTablePdf({
      title: def.label,
      subtitle: ranFor,
      columns,
      rows: tableData,
      footer: [{ label: 'Rows', value: String(tableData.length) }],
      emptyMessage: 'No rows for this report.',
    });
    downloadFile(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${type}${dateScope === 'period' && def.dated ? `-${fileTag}` : ''}.pdf`, 'application/pdf');
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Learning"
        title="Training Reports"
        description="Pick a report type and a period (Monthly, Weekly or Day — or all dates). Reports about people can be narrowed to a department or one employee."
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
              <PeriodFilter value={period} onChange={setPeriod} disabled={dateScope === 'all' || !def.dated} />
            </div>
          </div>
          {def.people && (
            <>
              <div className="flex w-56 flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Department</label>
                <SearchableSelect
                  value={departmentId}
                  options={[{ value: '', label: 'All departments' }, ...departments.map((d) => ({ value: String(d.id), label: d.name }))]}
                  onChange={(v) => { setDepartmentId(String(v ?? '')); setEmployeeId(''); }}
                  placeholder="All departments"
                />
              </div>
              <div className="flex w-72 flex-col gap-1.5">
                <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Employee</label>
                <SearchableSelect
                  value={employeeId}
                  options={[{ value: '', label: 'All employees' }, ...employeeOptions]}
                  onChange={(v) => setEmployeeId(String(v ?? ''))}
                  placeholder={dir.loading ? 'Loading employees…' : 'All employees'}
                />
              </div>
            </>
          )}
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
              <Button onClick={() => void exportPdf()} disabled={!tableData.length} title="Download the rows shown as a PDF">
                Export PDF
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
