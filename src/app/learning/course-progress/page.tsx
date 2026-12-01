'use client';

/**
 * Online course progress (Online Learning BRD FR-34): one row per employee and
 * course — status, %, due, best score, attempts, screen exits, last visit —
 * opening into its lessons (video %, score, attempts, pass/fail, exits, last
 * visit). HR sees everyone; a reporting manager their team. Excel download.
 */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  BadgeCheck, BookOpen, CalendarClock, ChevronDown, CirclePlay, FileSpreadsheet, FileText, Link2, ListChecks, Network, ShieldCheck, Timer, TriangleAlert, Users,
} from 'lucide-react';
import { Alert, Button, DataTable, InfoTip, KPICard, KPIGrid, PageHeader, PeriodFilter, PersonCell, SearchableSelect, StatusBadge, type BadgeTone, type Column } from '@/components/ui';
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
  earlierRounds?: { cycle: number; completedAt: string; scorePct: number | null }[];
}

const TONE: Record<string, BadgeTone> = { ENROLLED: 'neutral', IN_PROGRESS: 'info', COMPLETED: 'success' };
const STATUS_LABEL: Record<string, string> = { ENROLLED: 'Not started', IN_PROGRESS: 'In progress', COMPLETED: 'Completed' };
const TYPE: Record<string, string> = { VIDEO: 'Video', DOCUMENT: 'Document', LINK: 'Link', TEXT: 'Reading', QUIZ: 'Test', FINAL_TEST: 'Final test' };
/** Lesson format icon and its colour token. */
const TYPE_ICON: Record<string, { icon: typeof CirclePlay; color: string }> = {
  VIDEO: { icon: CirclePlay, color: 'var(--primary)' },
  DOCUMENT: { icon: FileText, color: 'var(--color-info)' },
  LINK: { icon: Link2, color: 'var(--color-info)' },
  TEXT: { icon: BookOpen, color: 'var(--color-info)' },
  QUIZ: { icon: ListChecks, color: 'var(--color-warning)' },
  FINAL_TEST: { icon: ShieldCheck, color: 'var(--color-danger)' },
};
// Status goes to the API as `status`.
const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'ENROLLED', label: 'Not started' },
  { value: 'IN_PROGRESS', label: 'In progress' },
  { value: 'COMPLETED', label: 'Completed' },
];
// Which date the period filter reads.
type Basis = 'due' | 'completed' | 'visit';
const BASIS_OPTIONS = [{ value: 'due', label: 'By due date' }, { value: 'completed', label: 'By completed date' }, { value: 'visit', label: 'By last visit' }];
const d = (v: string | null) => (v ? new Date(v).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: '2-digit' }) : '—');
/** Time of day of a timestamp, e.g. "09:40 am". */
const t = (v: string | null) => (v ? new Date(v).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '');
const isDone = (l: Lesson) => l.result === 'PASS' || l.result === 'DONE';
const resultBadge = (r: string | null) => r === 'PASS' ? <StatusBadge tone="success" dot>Pass</StatusBadge>
  : r === 'DONE' ? <StatusBadge tone="success" dot>Done</StatusBadge>
  : r === 'FAIL' ? <StatusBadge tone="danger" dot>Fail</StatusBadge> : <StatusBadge tone="neutral">Pending</StatusBadge>;

const muted = { color: 'var(--text-muted)' } as const;

/** Thin progress track with a filled share — `pct` is clamped to 0–100. */
function Bar({ pct, color, className = 'h-2 w-24' }: { pct: number; color: string; className?: string }) {
  return (
    <div className={`shrink-0 overflow-hidden rounded-full ${className}`} style={{ backgroundColor: 'var(--border-main)' }}>
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, backgroundColor: color }} />
    </div>
  );
}

/** Date on one line, the time of day muted underneath. */
function When({ v }: { v: string | null }) {
  if (!v) return <span style={muted}>—</span>;
  return (
    <div className="whitespace-nowrap">
      <div style={{ color: 'var(--text-secondary)' }}>{d(v)}</div>
      <div className="text-[11px]" style={muted}>{t(v)}</div>
    </div>
  );
}

/** "2 exits" warning chip, or a muted 0. */
function Exits({ n }: { n: number }) {
  if (!n) return <span className="tabular-nums" style={muted}>0</span>;
  return (
    <StatusBadge tone="warning" title="Times the employee left the test screen">
      <TriangleAlert className="h-3 w-3" aria-hidden />
      {n} exit{n === 1 ? '' : 's'}
    </StatusBadge>
  );
}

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

/** The opened row: a header strip for the enrolment, then one line per lesson. */
function CurriculumBreakdown({ r, code }: { r: Row; code: string | undefined }) {
  const done = r.lessons.filter(isDone).length;
  const who = r.employee ? `${r.employee.name} (${empId(r.employee)})` : 'this enrolment';
  const meta: ReactNode[] = [
    code ? <span key="c" className="font-mono">{code}</span> : null,
    r.course.mandatory ? 'Mandatory' : null,
    r.cycle > 1 ? `Round ${r.cycle}` : null,
    `Due ${d(r.dueDate)}`,
    r.completedAt ? `Completed ${d(r.completedAt)}` : null,
  ].filter(Boolean);
  const th = 'px-3 py-2.5 font-semibold';
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3 py-2.5" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
            <Network className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h4 className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>
              Curriculum breakdown — {r.lessons.length} lesson{r.lessons.length === 1 ? '' : 's'} for {who}
            </h4>
            <p className="text-[11px]" style={muted}>
              {meta.map((m, i) => <span key={i}>{i > 0 && ' · '}{m}</span>)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge tone={done === r.lessons.length && done > 0 ? 'success' : 'accent'}>{done}/{r.lessons.length} lessons done</StatusBadge>
          {r.screenExits > 0 && <Exits n={r.screenExits} />}
        </div>
      </div>
      {!!r.earlierRounds?.length && (
        <p className="text-[11px]" style={muted}>
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>Earlier rounds: </span>
          {r.earlierRounds.map((h) => `Round ${h.cycle} completed ${d(h.completedAt)}${h.scorePct != null ? ` (${h.scorePct}%)` : ''}`).join(' · ')}
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}>
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-wider" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
              <th className={th}>Lesson &amp; format</th>
              <th className={`${th} min-w-[130px]`}>Video watched</th>
              <th className={`${th} text-center`}>Best score</th>
              <th className={`${th} text-center`}>Attempts</th>
              <th className={`${th} text-center`}>Retests</th>
              <th className={th}>Result</th>
              <th className={th}>Screen exits</th>
              <th className={th}>Last visit</th>
            </tr>
          </thead>
          <tbody>
            {r.lessons.length === 0 && (
              <tr className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                <td colSpan={8} className="px-3 py-4 text-center" style={muted}>This course has no lessons yet.</td>
              </tr>
            )}
            {r.lessons.map((l, i) => {
              const fmt = TYPE_ICON[l.type] ?? { icon: FileText, color: 'var(--text-muted)' };
              const Icon = fmt.icon;
              const touched = isDone(l) || l.attempts > 0 || !!l.videoPct || !!l.lastVisit;
              return (
                <tr
                  key={l.moduleId}
                  className="border-t"
                  style={{ borderColor: 'var(--border-main)', backgroundColor: l.screenExits ? 'color-mix(in srgb, var(--color-warning) 7%, transparent)' : undefined }}
                >
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <span
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] font-bold tabular-nums"
                        style={touched ? { backgroundColor: 'var(--primary-light)', color: 'var(--primary)' } : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                      >
                        {i + 1}
                      </span>
                      <Icon className="h-4 w-4 shrink-0" style={{ color: fmt.color }} aria-label={TYPE[l.type] ?? l.type} />
                      <span className="font-medium" style={{ color: touched ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{l.title}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    {l.videoPct != null ? (
                      <div className="flex items-center gap-2">
                        <Bar pct={l.videoPct} className="h-1.5 w-16" color={l.videoPct >= 100 ? 'var(--color-success)' : 'var(--primary)'} />
                        <span className="text-[11px] font-semibold tabular-nums" style={{ color: l.videoPct >= 100 ? 'var(--color-success)' : l.videoPct > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }}>{l.videoPct}%</span>
                      </div>
                    ) : (
                      <span className="text-[11px] italic" style={muted}>{TYPE[l.type] ?? l.type}</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-center tabular-nums">
                    {l.bestScore != null
                      ? <span className="font-bold" style={{ color: l.result === 'PASS' ? 'var(--color-success)' : l.result === 'FAIL' ? 'var(--color-danger)' : 'var(--text-primary)' }}>{l.bestScore}%</span>
                      : <span style={muted}>—</span>}
                  </td>
                  <td className="px-3 py-2.5 text-center tabular-nums" style={l.attempts ? { color: 'var(--text-primary)' } : muted}>{l.attempts || '—'}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums">
                    {l.retests
                      ? <span className="font-medium" style={{ color: 'var(--color-warning)' }}>{l.retests} retest{l.retests === 1 ? '' : 's'}</span>
                      : <span style={muted}>0</span>}
                  </td>
                  <td className="px-3 py-2.5">{resultBadge(l.result)}</td>
                  <td className="px-3 py-2.5"><Exits n={l.screenExits} /></td>
                  <td className="px-3 py-2.5 text-[11px]" style={muted}>{l.lastVisit ? `${d(l.lastVisit)}, ${t(l.lastVisit)}` : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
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
  // Rows opened into their lessons.
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set());
  const toggle = (id: number) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  // Course codes for the second line of the Course cell (the report carries only the title).
  const [courseCodes, setCourseCodes] = useState<Map<number, string>>(() => new Map());
  useEffect(() => {
    fetch('/api/courses')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j: { data?: Array<{ id: number; code?: string | null }> }) =>
        setCourseCodes(new Map((Array.isArray(j.data) ? j.data : []).filter((c) => c.code).map((c) => [c.id, String(c.code)]))))
      .catch(() => setCourseCodes(new Map()));
  }, []);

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

  // ── KPIs over the rows shown ──
  const kpi = useMemo(() => {
    const total = shown.length;
    const inProgress = shown.filter((r) => r.status === 'IN_PROGRESS').length;
    const tests = shown.flatMap((r) => r.lessons).filter((l) => l.result === 'PASS' || l.result === 'FAIL');
    const passed = tests.filter((l) => l.result === 'PASS').length;
    return {
      total,
      courses: new Set(shown.map((r) => r.course.id)).size,
      completed: shown.filter((r) => r.status === 'COMPLETED').length,
      avgDone: total ? Math.round(shown.reduce((a, r) => a + r.progressPct, 0) / total) : 0,
      inProgress,
      inProgressPct: total ? Math.round((inProgress / total) * 1000) / 10 : 0,
      overdue: shown.filter((r) => r.overdue).length,
      tests: tests.length,
      passed,
      passRate: tests.length ? Math.round((passed / tests.length) * 1000) / 10 : null,
    };
  }, [shown]);

  const columns: Column<Row>[] = [
    { key: 'expand', label: '', icon: false, className: 'w-10',
      render: (r) => {
        const open = expanded.has(r.enrollmentId);
        return (
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? 'Hide lessons' : 'Show lessons'}
            title={open ? 'Hide lessons' : 'Show lessons'}
            onClick={(e) => { e.stopPropagation(); toggle(r.enrollmentId); }}
            className="flex h-7 w-7 items-center justify-center rounded-full border transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: open ? 'var(--primary)' : 'var(--text-muted)', borderColor: open ? 'var(--primary)' : 'var(--border-main)', backgroundColor: open ? 'var(--primary-light)' : undefined }}
          >
            <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
          </button>
        );
      } },
    { key: 'employee', label: 'Employee', sortable: true, sortValue: (r) => r.employee?.name ?? '',
      render: (r) => {
        if (!r.employee) return <span style={muted}>—</span>;
        const designation = dir.byId.get(r.employee.id)?.designation;
        return <PersonCell name={r.employee.name} employeeId={r.employee.id} sub={designation ? `${empId(r.employee)} · ${designation}` : empId(r.employee)} />;
      } },
    { key: 'course', label: 'Course', sortable: true, sortValue: (r) => r.course.title,
      render: (r) => {
        const code = courseCodes.get(r.course.id);
        const sub = [r.cycle > 1 ? `Round ${r.cycle}` : null, r.course.mandatory ? 'Mandatory' : null].filter(Boolean).join(' · ');
        return (
          <div className="min-w-[160px]">
            <div className="font-semibold" style={{ color: 'var(--text-primary)' }}>{r.course.title}</div>
            {(code || sub) && (
              <div className="text-[11px]" style={muted}>
                {code && <span className="font-mono">{code}</span>}{code && sub ? ' · ' : ''}{sub}
              </div>
            )}
          </div>
        );
      } },
    { key: 'progressPct', label: 'Progress', sortable: true,
      render: (r) => {
        const pct = Math.round(r.progressPct);
        const color = pct >= 100 ? 'var(--color-success)' : r.overdue ? 'var(--color-danger)' : 'var(--primary)';
        return (
          <div className="flex min-w-[140px] items-center gap-2.5">
            <Bar pct={pct} color={color} />
            <span className="font-semibold tabular-nums" style={{ color: pct >= 100 || r.overdue ? color : 'var(--text-primary)' }}>{pct}%</span>
          </div>
        );
      } },
    { key: 'lessons', label: 'Lessons', numeric: true, sortable: true,
      sortValue: (r) => (r.lessons.length ? r.lessons.filter(isDone).length / r.lessons.length : 0),
      render: (r) => <span className="font-medium">{r.lessons.filter(isDone).length}/{r.lessons.length}</span> },
    { key: 'bestScore', label: 'Score', numeric: true, sortable: true, sortValue: (r) => r.bestScore ?? -1,
      render: (r) => (r.bestScore != null
        ? <span className="font-semibold" title="Average of the lessons' best test scores">{r.bestScore}%</span>
        : <span style={muted}>—</span>) },
    { key: 'attempts', label: 'Attempts', numeric: true, sortable: true, render: (r) => <span className="font-medium">{r.attempts}</span> },
    { key: 'screenExits', label: 'Exits', sortable: true, render: (r) => <Exits n={r.screenExits} /> },
    { key: 'status', label: 'Status', sortable: true,
      render: (r) => <StatusBadge tone={TONE[r.status] ?? 'neutral'} dot>{STATUS_LABEL[r.status] ?? r.status.replace('_', ' ')}</StatusBadge> },
    { key: 'dueDate', label: 'Due date', sortable: true, sortValue: (r) => r.dueDate ?? '',
      render: (r) => (
        <div className="whitespace-nowrap">
          <div className={r.overdue ? 'font-semibold' : ''} style={{ color: r.overdue ? 'var(--color-danger)' : 'var(--text-secondary)' }}>{d(r.dueDate)}</div>
          {r.overdue
            ? <div className="text-[11px] font-medium" style={{ color: 'var(--color-danger)' }}>Overdue</div>
            : r.completedAt ? <div className="text-[11px]" style={muted}>Done {d(r.completedAt)}</div> : null}
        </div>
      ) },
    { key: 'lastVisit', label: 'Last visit', sortable: true, sortValue: (r) => r.lastVisit ?? '', render: (r) => <When v={r.lastVisit} /> },
  ];

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Learning" title="Online Course Progress" description={<>One row per employee and course — open a row for its lessons: video %, score, attempts, pass or fail, screen exits and last visit.<InfoTip text="Read-only. Screen exits count how often the employee left the test screen; reaching the limit in Online Course Settings submits the test and flags it. Overdue = past the due date and not completed." /></>}
        actions={
          <>
            <div className="w-44">
              <SearchableSelect value={basis} options={BASIS_OPTIONS} onChange={(v) => { if (v) setBasis(String(v) as Basis); }} placeholder="By due date" />
            </div>
            <PeriodControl basis="" allTime={allTime} setAllTime={setAllTime} period={period} setPeriod={setPeriod} />
          </>
        } />
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      <KPIGrid columns={4}>
        <KPICard label="Total enrolments" value={kpi.total} tone="accent" icon={<Users />}
          subtitle={kpi.total ? `Across ${kpi.courses} course${kpi.courses === 1 ? '' : 's'} · ${kpi.completed} completed` : 'No enrolments'} />
        <KPICard label="In progress" value={kpi.inProgress} tone="info" icon={<Timer />}
          badge={kpi.total ? `${kpi.inProgressPct}%` : undefined}
          subtitle={kpi.total ? `Average ${kpi.avgDone}% done` : undefined} />
        <KPICard label="Overdue" value={kpi.overdue} tone="danger" icon={<CalendarClock />}
          subtitle={kpi.overdue ? <><TriangleAlert aria-hidden /> Action needed</> : 'Nothing overdue'} subtitleTone={kpi.overdue ? 'danger' : undefined} />
        <KPICard label="Test pass rate" value={kpi.passRate != null ? `${kpi.passRate}%` : '—'} tone="success" icon={<BadgeCheck />}
          subtitle={kpi.tests ? `${kpi.passed} of ${kpi.tests} tests passed` : 'No tests taken yet'} />
      </KPIGrid>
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
            <div className="w-40">
              <SearchableSelect value={status} options={STATUS_OPTIONS} onChange={(v) => setStatus(String(v))} placeholder="All statuses" />
            </div>
            {f.controls}
            <Button variant="secondary" size="sm" className="ml-auto" disabled={!shown.length} onClick={download}
              leftIcon={<FileSpreadsheet className="h-4 w-4" style={{ color: 'var(--color-success)' }} aria-hidden />}>
              Download Excel
            </Button>
          </>
        }
        loading={loading}
        clientPaging
        rowKey={(r) => r.enrollmentId}
        onRowClick={(r) => toggle(r.enrollmentId)}
        searchPlaceholder="Search employee or course"
        emptyMessage={rows.length > 0 ? 'No enrolments match the period or filters.' : 'No enrolments.'}
        renderExpandedRow={(r) => (expanded.has(r.enrollmentId) ? <CurriculumBreakdown r={r} code={courseCodes.get(r.course.id)} /> : null)}
      />
    </div>
  );
}
