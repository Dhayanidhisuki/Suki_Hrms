'use client';

/**
 * Online course progress (Online Learning BRD FR-34): one row per employee and
 * course — status, %, due, best score, attempts, screen exits, last visit —
 * opening into its lessons (video %, score, attempts, pass/fail, exits, last
 * visit). HR sees everyone; a reporting manager their team. Excel download.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { Alert, Button, DataTable, InfoTip, KPICard, KPIGrid, PageHeader, PeriodFilter, SearchableSelect, SectionCard, StatusBadge, StatusPillTabs, type BadgeTone, type Column } from '@/components/ui';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { usePersistedState } from '@/hooks/usePersistedState';
import type { ReportPeriod } from '@/lib/reportPeriod';
import { empId } from '@/lib/employeeId';
import { exportToExcel } from '@/lib/export-utils';

interface Lesson { moduleId: number; title: string; type: string; videoPct: number | null; bestScore: number | null; attempts: number; retests: number; result: string | null; screenExits: number; lastVisit: string | null }
interface Row {
  enrollmentId: number;
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; name: string } | null;
  course: { id: number; title: string; mandatory: boolean };
  cycle: number; status: string; progressPct: number; dueDate: string | null; overdue: boolean; completedAt: string | null;
  bestScore: number | null; attempts: number; screenExits: number; lastVisit: string | null; lessons: Lesson[];
}

const TONE: Record<string, BadgeTone> = { ENROLLED: 'neutral', IN_PROGRESS: 'info', COMPLETED: 'success' };
const TYPE: Record<string, string> = { VIDEO: 'Video', DOCUMENT: 'Document', LINK: 'Link', TEXT: 'Reading', QUIZ: 'Test', FINAL_TEST: 'Final test' };
// Status goes to the API as `status`, so the pills carry no counts.
const STATUS_ITEMS = [
  { value: '', label: 'All' },
  { value: 'ENROLLED', label: 'Not started', tone: 'neutral' as const },
  { value: 'IN_PROGRESS', label: 'In progress', tone: 'warning' as const },
  { value: 'COMPLETED', label: 'Completed', tone: 'success' as const },
];
// Which date the period filter reads.
type Basis = 'due' | 'completed' | 'visit';
const BASIS_OPTIONS = [{ value: 'due', label: 'By due date' }, { value: 'completed', label: 'By completed date' }, { value: 'visit', label: 'By last visit' }];
const d = (v: string | null) => (v ? new Date(v).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: '2-digit' }) : '—');
const resultBadge = (r: string | null) => r === 'PASS' ? <StatusBadge tone="success" dot>Pass</StatusBadge>
  : r === 'DONE' ? <StatusBadge tone="success" dot>Done</StatusBadge>
  : r === 'FAIL' ? <StatusBadge tone="danger" dot>Fail</StatusBadge> : <span style={{ color: 'var(--text-muted)' }}>—</span>;

// ── Period: Monthly / Weekly / Day, or All time ────────────────────────────
/** Calendar day ("YYYY-MM-DD") of a date-only value, or the local day of a timestamp. */
function dayKey(v: string | null | undefined): string {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}(T00:00:00(\.000)?Z)?$/.test(v)) return v.slice(0, 10);
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "All time" pill + the shared PeriodFilter; picking a period turns All time off. */
function PeriodControl({ basis, allTime, setAllTime, period, setPeriod }: {
  basis: string; allTime: boolean; setAllTime: (v: boolean) => void; period: ReportPeriod; setPeriod: (p: ReportPeriod) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {basis && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{basis}</span>}
      <button
        type="button"
        aria-pressed={allTime}
        onClick={() => setAllTime(!allTime)}
        className={`inline-flex h-7 items-center whitespace-nowrap rounded-full border px-3 text-[11px] font-medium transition-colors ${
          allTime
            ? 'border-transparent bg-[var(--primary)] text-white shadow-sm'
            : 'border-[var(--border-main)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
        }`}
      >
        All time
      </button>
      <div className={allTime ? 'opacity-60' : undefined}>
        <PeriodFilter value={period} onChange={(p) => { setPeriod(p); setAllTime(false); }} />
      </div>
    </div>
  );
}

export default function CourseProgressPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [courses, setCourses] = useState<Array<{ id: number; title: string }>>([]);
  const [courseId, setCourseId] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Period (by the chosen date) and Department / Designation / Employee Type, client-side over the loaded report.
  const { period, setPeriod, from, to } = useReportPeriod();
  const [allTime, setAllTime] = usePersistedState('allTime', true);
  const [basis, setBasis] = usePersistedState<Basis>('periodBasis', 'due');
  const periodRows = useMemo(() => {
    if (allTime) return rows;
    const dateOf = (r: Row) => (basis === 'completed' ? r.completedAt : basis === 'visit' ? r.lastVisit : r.dueDate);
    return rows.filter((r) => {
      const k = dayKey(dateOf(r));
      return !!k && k >= from && k <= to;
    });
  }, [rows, allTime, basis, from, to]);
  const dir = useEmployeeDirectory();
  const orgDefs = useMemo<FilterDef<Row>[]>(() => employeeOrgFilters<Row>(dir, (r) => (r.employee ? dir.byId.get(r.employee.id) : undefined)), [dir]);
  const f = useTableFilters(periodRows, orgDefs);
  const shown = f.filtered;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams();
      if (courseId) q.set('courseId', courseId);
      if (status) q.set('status', status);
      const res = await fetch(`/api/course-progress-report?${q}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not load the report');
      setRows(body.data ?? []);
      setCourses(body.courses ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the report');
    } finally {
      setLoading(false);
    }
  }, [courseId, status]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const download = () => void exportToExcel({
    filename: 'online-course-progress',
    title: 'Online course progress',
    data: shown.flatMap((r) => r.lessons.map((l) => ({
      'Employee ID': r.employee ? empId(r.employee) : '', Employee: r.employee?.name ?? '', Course: r.course.title, Round: r.cycle,
      Status: r.status.replace('_', ' '), 'Course %': r.progressPct, Due: d(r.dueDate), Lesson: l.title, Type: TYPE[l.type] ?? l.type,
      'Video %': l.videoPct ?? '', 'Best score %': l.bestScore ?? '', Attempts: l.attempts, Retests: l.retests,
      Result: l.result ?? '', 'Screen exits': l.screenExits, 'Last visit': d(l.lastVisit),
    }))),
  });

  const columns: Column<Row>[] = [
    { key: 'employee', label: 'Employee', sortable: true, sortValue: (r) => r.employee?.name ?? '',
      render: (r) => r.employee ? <div><div className="font-medium">{r.employee.name}</div><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{empId(r.employee)}</div></div> : '—' },
    { key: 'course', label: 'Course', sortable: true, sortValue: (r) => r.course.title,
      render: (r) => <div><div className="font-medium">{r.course.title}</div>{r.cycle > 1 && <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>Round {r.cycle}</div>}</div> },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge tone={TONE[r.status] ?? 'neutral'} dot>{r.status.replace('_', ' ')}</StatusBadge> },
    { key: 'progressPct', label: 'Done', numeric: true, sortable: true, render: (r) => <span className="tabular-nums">{Math.round(r.progressPct)}%</span> },
    { key: 'dueDate', label: 'Due', sortable: true, sortValue: (r) => r.dueDate ?? '', render: (r) => <span style={{ color: r.overdue ? 'var(--color-danger)' : undefined }}>{d(r.dueDate)}{r.overdue ? ' · overdue' : ''}</span> },
    { key: 'bestScore', label: 'Score', numeric: true, sortable: true, sortValue: (r) => r.bestScore ?? -1, render: (r) => (r.bestScore != null ? `${r.bestScore}%` : '—') },
    { key: 'attempts', label: 'Attempts', numeric: true, sortable: true },
    { key: 'screenExits', label: 'Exits', numeric: true, sortable: true, render: (r) => <span style={{ color: r.screenExits ? 'var(--color-warning)' : undefined }}>{r.screenExits}</span> },
    { key: 'lastVisit', label: 'Last visit', sortable: true, sortValue: (r) => r.lastVisit ?? '', render: (r) => d(r.lastVisit) },
  ];

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Learning" title="Online Course Progress" description={<>One row per employee and course — open a row for its lessons: video %, score, attempts, pass or fail, screen exits and last visit.<InfoTip text="Read-only. Screen exits count how often the employee left the test screen; reaching the limit in Online Course Settings submits the test and flags it. Overdue = past the due date and not completed." /></>}
        actions={<Button variant="secondary" disabled={!shown.length} onClick={download}><Download className="h-4 w-4" /> Excel</Button>} />
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      <KPIGrid columns={4}>
        <KPICard label="Enrolments" value={shown.length} tone="info" subtitle={shown.length ? `Average ${Math.round(shown.reduce((a, r) => a + r.progressPct, 0) / shown.length)}% done` : undefined} />
        <KPICard label="Completed" value={shown.filter((r) => r.status === 'COMPLETED').length} tone="success" />
        <KPICard label="Overdue" value={shown.filter((r) => r.overdue).length} tone="danger" />
        <KPICard label="With screen exits" value={shown.filter((r) => r.screenExits > 0).length} tone="warning" />
      </KPIGrid>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusPillTabs items={STATUS_ITEMS} value={status} onChange={setStatus} className="" />
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-44">
            <SearchableSelect value={basis} options={BASIS_OPTIONS} onChange={(v) => { if (v) setBasis(String(v) as Basis); }} placeholder="By due date" />
          </div>
          <PeriodControl basis="" allTime={allTime} setAllTime={setAllTime} period={period} setPeriod={setPeriod} />
        </div>
      </div>
      <SectionCard title="Progress" count={loading ? undefined : shown.length} flush>
        <DataTable
          variant="card"
          columns={columns}
          data={shown}
          filters={
            <>
              <div className="w-56">
                <SearchableSelect
                  value={courseId}
                  options={[{ value: '', label: 'All courses' }, ...courses.map((c) => ({ value: String(c.id), label: c.title }))]}
                  onChange={(v) => setCourseId(String(v))}
                  placeholder="All courses"
                />
              </div>
              {f.controls}
            </>
          }
          loading={loading}
          clientPaging
          rowKey={(r) => r.enrollmentId}
          searchPlaceholder="Search employee or course"
          emptyMessage={rows.length > 0 ? 'No enrolments match the period or filters.' : 'No enrolments.'}
          renderExpandedRow={(r) => (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr style={{ color: 'var(--text-muted)' }}>
                    <th className="px-2 py-1 text-left font-medium">Lesson</th><th className="px-2 py-1 text-left font-medium">Type</th>
                    <th className="px-2 py-1 text-right font-medium">Video %</th><th className="px-2 py-1 text-right font-medium">Score</th>
                    <th className="px-2 py-1 text-right font-medium">Attempts</th><th className="px-2 py-1 text-left font-medium">Result</th>
                    <th className="px-2 py-1 text-right font-medium">Exits</th><th className="px-2 py-1 text-left font-medium">Last visit</th>
                  </tr>
                </thead>
                <tbody>
                  {r.lessons.map((l) => (
                    <tr key={l.moduleId} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                      <td className="px-2 py-1">{l.title}{l.retests ? <span style={{ color: 'var(--text-muted)' }}> · retest {l.retests}</span> : null}</td>
                      <td className="px-2 py-1">{TYPE[l.type] ?? l.type}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{l.videoPct != null ? `${l.videoPct}%` : '—'}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{l.bestScore != null ? `${l.bestScore}%` : '—'}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{l.attempts || '—'}</td>
                      <td className="px-2 py-1">{resultBadge(l.result)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{l.screenExits || '—'}</td>
                      <td className="px-2 py-1">{d(l.lastVisit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        />
      </SectionCard>
    </div>
  );
}
