/**
 * Appraisal Results (2026-12-12).
 *
 * For one performance cycle: every appraisal from self-assessment on, with the
 * score parts (KPI, competency, attendance & conduct, 360, learning), the final
 * score and rating, and the employee's learning over the cycle — courses done /
 * due, certificates, skills below the job's level, on-time courses %.
 * Each row downloads the one-employee appraisal PDF.
 *
 * Read-only.
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  Alert, Button, DataTable, ExportExcelButton, KPICard, KPIGrid, PageHeader, PreviewButton, SearchableSelect, SectionCard, StatusBadge, Spinner,
  xlsxPreviewSource, type BadgeTone, type Column,
} from '@/components/ui';
import type { Cell } from '@/lib/reportXlsx';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { usePersistedState } from '@/hooks/usePersistedState';
import ResetFiltersButton from '@/components/ui/ResetFiltersButton';
import { useReportExportOrder } from '@/components/ui/ReportColumnPicker';
import { downloadFile } from '@/lib/downloadUrl';

interface Row {
  id: number;
  employeeId: number;
  empId: string;
  employeeName: string;
  department: string | null;
  designation: string | null;
  status: string;
  kpi: number | null;
  competency: number | null;
  attendance: number | null;
  feedback: number | null;
  learning: number | null;
  final: number | null;
  rating: string | null;
  finalizedOn: string | null;
  coursesCompleted: number;
  coursesDue: number;
  certificates: number;
  skillGaps: number;
  learningKpi: number | null;
}
interface Summary { total: number; completed: number; avgFinal: number | null; avgLearning: number | null; avgLearningKpi: number | null; withSkillGaps: number }
interface Cycle {
  id: number; code: string; name: string; status?: string;
  competencyWeightPct?: number | null; attendanceWeightPct?: number | null; feedbackWeightPct?: number | null; learningWeightPct?: number | null;
}
interface Department { id: number; name: string }

const EMPTY: Summary = { total: 0, completed: 0, avgFinal: null, avgLearning: null, avgLearningKpi: null, withSkillGaps: 0 };
const STATUSES = ['SELF_ASSESSMENT', 'MANAGER_ASSESSMENT', 'REVIEWER_ASSESSMENT', 'HR_FINALIZATION', 'ASSESSMENT_RETURNED', 'COMPLETED'];
const STATUS_TONE: Record<string, BadgeTone> = {
  SELF_ASSESSMENT: 'neutral', MANAGER_ASSESSMENT: 'warning', REVIEWER_ASSESSMENT: 'warning', HR_FINALIZATION: 'accent', ASSESSMENT_RETURNED: 'danger', COMPLETED: 'success',
};
const titleCase = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const pct = (v: number | null) => (v == null ? '—' : `${v}%`);

export default function AppraisalResultsReportPage() {
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [cycleId, setCycleId] = useState('');
  const [departmentId, setDepartmentId] = usePersistedState('departmentId', '');
  const [status, setStatus] = usePersistedState('status', '');
  const [cycle, setCycle] = useState<Cycle | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [summary, setSummary] = useState<Summary>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<number | null>(null);

  const loadFilters = useCallback(async () => {
    try {
      const [cyclesRes, deptRes] = await Promise.all([fetch('/api/masters/performance-cycles'), fetch('/api/masters/departments?limit=500')]);
      const list: Cycle[] = cyclesRes.ok ? (await cyclesRes.json()).data ?? [] : [];
      setCycles(list);
      setDepartments(deptRes.ok ? (await deptRes.json()).data ?? [] : []);
      const preferred = list.find((c) => c.status === 'ACTIVE') ?? list[0];
      if (preferred) setCycleId(String(preferred.id));
    } catch {
      setError('Could not load cycles and departments.');
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadFilters(); }, [loadFilters]);

  const fetchData = useCallback(async () => {
    if (!cycleId) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ cycleId, ...(departmentId ? { departmentId } : {}), ...(status ? { status } : {}) });
      const res = await fetch(`/api/reports/performance/appraisal-results?${params}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Failed to load appraisal results');
      setCycle(body.cycle ?? null);
      setRows(body.data ?? []);
      setSummary(body.summary ?? EMPTY);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
      setRows([]);
      setSummary(EMPTY);
    } finally {
      setLoading(false);
    }
  }, [cycleId, departmentId, status]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void fetchData(); }, [fetchData]);

  const filterDefs = useMemo<FilterDef<Row>[]>(() => [
    { key: 'designation', label: 'Designations', get: (r) => r.designation },
    { key: 'rating', label: 'Ratings', get: (r) => r.rating },
  ], []);
  const tableFilters = useTableFilters(rows, filterDefs);
  const shown = tableFilters.filtered;

  const used = {
    competency: Number(cycle?.competencyWeightPct ?? 0) > 0,
    attendance: Number(cycle?.attendanceWeightPct ?? 0) > 0,
    feedback: Number(cycle?.feedbackWeightPct ?? 0) > 0,
    learning: Number(cycle?.learningWeightPct ?? 0) > 0,
  };

  const arrangeExport = useReportExportOrder();
  const buildSheet = useCallback((): readonly [string[], Cell[][]] => {
    const headers = [
      EMP_ID_LABEL, 'Employee', 'Department', 'Designation', 'Status', 'KPI %', 'Competency %', 'Attendance & Conduct %', '360 %', 'Learning %',
      'Final %', 'Rating', 'Courses Completed', 'Courses Due', 'Certificates', 'Skill Gaps', 'On-time Courses %',
    ];
    const n = (v: number | null) => (v == null ? '' : v);
    const data: Cell[][] = shown.map((r) => [
      r.empId, r.employeeName, r.department ?? '', r.designation ?? '', titleCase(r.status), n(r.kpi), n(r.competency), n(r.attendance), n(r.feedback), n(r.learning),
      n(r.final), r.rating ?? '', r.coursesCompleted, r.coursesDue, r.certificates, r.skillGaps, n(r.learningKpi),
    ]);
    const { headers: h, rows: arranged } = arrangeExport.table(headers, data, {
      aliases: { 'KPI %': 'KPI', 'Competency %': 'Competency', 'Attendance & Conduct %': 'Attendance', '360 %': '360', 'Learning %': 'Learning', 'Final %': 'Final', 'Courses Completed': 'Courses', 'Courses Due': 'Courses', 'On-time Courses %': 'On-time' },
    });
    return [h, arranged] as const;
  }, [shown, arrangeExport]);
  const excelName = `appraisal-results-${cycle?.code ?? cycleId}.xlsx`;

  const downloadPdf = async (r: Row) => {
    setDownloading(r.id);
    try {
      await downloadFile(`/api/performance/goal-assignment/${r.id}/pdf`, `appraisal-${r.empId || r.employeeId}-${cycle?.code ?? ''}.pdf`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not download the PDF');
    } finally {
      setDownloading(null);
    }
  };

  const columns: Column<Row>[] = [
    {
      key: 'employee', label: 'Employee',
      render: (r) => (
        <div className="leading-tight">
          <div className="font-medium">{r.empId ? `${r.empId} — ${r.employeeName}` : r.employeeName}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{[r.designation, r.department].filter(Boolean).join(' · ') || '—'}</div>
        </div>
      ),
    },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={STATUS_TONE[r.status] ?? 'neutral'} dot>{titleCase(r.status)}</StatusBadge> },
    { key: 'kpi', label: 'KPI', render: (r) => <span className="tabular-nums">{pct(r.kpi)}</span> },
    ...(used.competency ? [{ key: 'competency', label: 'Competency', render: (r: Row) => <span className="tabular-nums">{pct(r.competency)}</span> }] : []),
    ...(used.attendance ? [{ key: 'attendance', label: 'Attendance', render: (r: Row) => <span className="tabular-nums">{pct(r.attendance)}</span> }] : []),
    ...(used.feedback ? [{ key: 'feedback', label: '360', render: (r: Row) => <span className="tabular-nums">{pct(r.feedback)}</span> }] : []),
    ...(used.learning ? [{ key: 'learning', label: 'Learning', render: (r: Row) => <span className="tabular-nums">{pct(r.learning)}</span> }] : []),
    { key: 'final', label: 'Final', render: (r) => <span className="font-semibold tabular-nums">{pct(r.final)}</span> },
    { key: 'rating', label: 'Rating', render: (r) => <span className="text-xs">{r.rating ?? '—'}</span> },
    { key: 'courses', label: 'Courses', render: (r) => <span className="text-xs tabular-nums">{r.coursesDue ? `${r.coursesCompleted} done · ${r.coursesDue} due` : `${r.coursesCompleted} done`}</span> },
    { key: 'certificates', label: 'Certificates', render: (r) => <span className="tabular-nums">{r.certificates}</span> },
    { key: 'skillGaps', label: 'Skill gaps', render: (r) => (r.skillGaps ? <StatusBadge tone="warning">{r.skillGaps}</StatusBadge> : <span style={{ color: 'var(--text-muted)' }}>0</span>) },
    { key: 'learningKpi', label: 'On-time', render: (r) => <span className="tabular-nums">{pct(r.learningKpi)}</span> },
    {
      key: 'pdf', label: '',
      render: (r) => (
        <Button size="sm" variant="ghost" leftIcon={<Download className="h-3.5 w-3.5" />} disabled={downloading === r.id} onClick={() => void downloadPdf(r)}>
          {downloading === r.id ? '…' : 'PDF'}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Performance Reports"
        title="Appraisal Results"
        description="Scores by part, final score and rating for a cycle, with each employee's learning over the cycle period."
        actions={
          <>
            <PreviewButton size="md" disabled={shown.length === 0} source={xlsxPreviewSource(buildSheet, { title: 'Appraisal Results', fileName: excelName, filters: tableFilters.active })} title="Appraisal Results" fileName={excelName} />
            <ExportExcelButton source={buildSheet} title="Appraisal Results" fileName={excelName} filters={tableFilters.active} variant="primary" size="md" disabled={shown.length === 0} />
          </>
        }
      />
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      <SectionCard title="Filters">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex w-64 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Cycle</label>
            <SearchableSelect value={cycleId} options={cycles.map((c) => ({ value: c.id, label: `${c.code} — ${c.name}` }))} onChange={(v) => setCycleId(String(v))} placeholder="Select a cycle" />
          </div>
          <div className="flex w-52 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Department</label>
            <SearchableSelect value={departmentId} options={departments.map((d) => ({ value: d.id, label: d.name }))} onChange={(v) => setDepartmentId(String(v))} placeholder="All departments" />
          </div>
          <div className="flex w-56 flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Status</label>
            <SearchableSelect value={status} options={STATUSES.map((s) => ({ value: s, label: titleCase(s) }))} onChange={(v) => setStatus(String(v))} placeholder="All stages" />
          </div>
          {(departmentId !== '' || status !== '') && (
            <div className="flex h-10 items-center">
              <ResetFiltersButton count={[departmentId !== '', status !== ''].filter(Boolean).length} onClick={() => { setDepartmentId(''); setStatus(''); }} />
            </div>
          )}
        </div>
      </SectionCard>

      {!cycleId ? (
        <SectionCard title="Results">
          <p className="p-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Select a performance cycle.</p>
        </SectionCard>
      ) : (
        <>
          <KPIGrid columns={4}>
            <KPICard label="Completed" value={`${summary.completed} / ${summary.total}`} tone="info" subtitle={cycle ? `${cycle.code} — ${cycle.name}` : undefined} />
            <KPICard label="Average final score" value={summary.avgFinal == null ? '—' : `${summary.avgFinal}%`} tone="success" subtitle="Completed appraisals" />
            <KPICard label={used.learning ? 'Average learning score' : 'On-time courses'} value={used.learning ? (summary.avgLearning == null ? '—' : `${summary.avgLearning}%`) : (summary.avgLearningKpi == null ? '—' : `${summary.avgLearningKpi}%`)} tone="info" subtitle={used.learning ? `Learning is ${Number(cycle?.learningWeightPct)}% of the score` : 'Courses due in the cycle, finished on time'} />
            <KPICard label="With skill gaps" value={summary.withSkillGaps} tone={summary.withSkillGaps ? 'warning' : 'success'} subtitle="Below the job's level or expired" />
          </KPIGrid>

          <SectionCard title="Results" count={loading ? undefined : shown.length} flush>
            {loading ? (
              <div className="flex justify-center p-8"><Spinner /></div>
            ) : (
              <DataTable variant="card" columns={columns} data={shown} filters={tableFilters.controls} loading={loading} emptyMessage="No appraisals in this cycle match these filters." />
            )}
          </SectionCard>
        </>
      )}
    </div>
  );
}
