'use client';

/**
 * Test Review — every online course test result, pass or fail, waits here for
 * HR or the employee's reporting manager (Online Learning BRD FR-19–23).
 * Either one decides alone: accept (many passes at once), or order a retest
 * with a reason. For a final test the reviewer picks the lessons to watch
 * again. A passed final test completes the course only once accepted.
 * HR and admin logins see everyone; a manager sees their direct reports.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, CheckCheck, CheckCircle2, Flag, Hourglass, Info, MonitorX, RotateCcw, X } from 'lucide-react';
import {
  Alert, Button, Checkbox, DataTable, InfoTip, KPICard, KPIGrid, OverlayModal, PageHeader, PeriodFilter, PersonCell, SearchableSelect, StatusBadge, StatusPillTabs, type Column,
} from '@/components/ui';
import { empId } from '@/lib/employeeId';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { usePersistedState } from '@/hooks/usePersistedState';
import type { ReportPeriod } from '@/lib/reportPeriod';

interface Row {
  id: number;
  enrollmentId: number;
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; name: string } | null;
  course: { id: number; title: string; code: string } | null;
  lesson: { id: number; title: string; isFinal: boolean; isVideo: boolean } | null;
  attemptNumber: number; round: number; result: 'PASS' | 'FAIL';
  scorePct: number; marksObtained: number; totalMarks: number; passMarkPct: number; watchPct: number;
  screenExits: number; exitTimes: Array<{ at: string; reason: string; counted: boolean }>;
  autoSubmitted: boolean; flagged: boolean; flagReason: string | null; submittedAt: string | null;
  reviewStatus: 'PENDING' | 'ACCEPTED' | 'RETEST_ORDERED'; reviewedAt: string | null; reviewNote: string | null;
  courseCompleted: boolean;
  retestLessons: Array<{ id: number; title: string }>;
}

/** Queue-wide counts for the KPI row — read from the same GET with status=ALL, so they ignore the table filters. */
interface Stats { pending: number; pendingPasses: number; flagged: number; acceptedMonth: number; retestMonth: number; month: string }

type Status = 'PENDING' | 'ACCEPTED' | 'RETEST_ORDERED' | 'ALL';
const STATUS_ITEMS: Array<{ value: Status; label: string; tone?: 'warning' | 'success' | 'danger' | 'neutral' }> = [
  { value: 'PENDING', label: 'Waiting for review', tone: 'warning' },
  { value: 'ACCEPTED', label: 'Accepted', tone: 'success' },
  { value: 'RETEST_ORDERED', label: 'Retest ordered', tone: 'danger' },
  { value: 'ALL', label: 'All' },
];
const RESULT_OPTIONS = [{ value: '', label: 'Pass and fail' }, { value: 'PASS', label: 'Pass' }, { value: 'FAIL', label: 'Fail' }];
const REASON: Record<string, string> = {
  TAB_HIDDEN: 'switched tab / app', WINDOW_BLUR: 'left the window', FULLSCREEN_EXIT: 'left full screen', NO_FULLSCREEN: 'no full screen on device',
};
const fmt = (d: string | null) => (d ? new Date(d).toLocaleString(undefined, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const time = (d: string) => new Date(d).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const shortTime = (d: string) => new Date(d).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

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
            ? 'border-transparent bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm'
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

// ── Cells ──────────────────────────────────────────────────────────────────

/** Score with a stacked PASS / FAIL label in one tinted box. */
function ScorePill({ r }: { r: Row }) {
  const pass = r.result === 'PASS';
  const c = pass ? 'var(--color-success)' : 'var(--color-danger)';
  return (
    <span
      className="inline-flex min-w-[54px] flex-col items-center rounded-lg border px-2 py-1 leading-tight"
      style={{
        backgroundColor: pass ? 'var(--color-success-bg)' : 'var(--color-danger-bg)',
        borderColor: `color-mix(in srgb, ${c} 32%, transparent)`,
        color: pass ? 'var(--color-success-text)' : 'var(--color-danger-text)',
      }}
    >
      <span className="text-[13px] font-bold tabular-nums">{r.scorePct}%</span>
      <span className="text-[10px] font-semibold uppercase tracking-wide">{pass ? 'Pass' : 'Fail'}</span>
    </span>
  );
}

function ExitsCell({ r }: { r: Row }) {
  const shown = r.exitTimes.slice(0, 3);
  const more = r.exitTimes.length - shown.length;
  const detail = r.exitTimes.map((x) => `${time(x.at)} (${REASON[x.reason] ?? x.reason})`).join('\n');
  return (
    <div className="leading-tight">
      {r.screenExits > 0 ? (
        <span
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] font-semibold tabular-nums"
          style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }}
        >
          <MonitorX className="h-3.5 w-3.5" aria-hidden />
          {r.screenExits}
        </span>
      ) : (
        <span className="tabular-nums" style={{ color: 'var(--text-subtle)' }}>0</span>
      )}
      {shown.length > 0 ? (
        <div className="mt-1 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }} title={detail}>
          {shown.map((x) => shortTime(x.at)).join(', ')}{more > 0 ? ` +${more}` : ''}
          {r.exitTimes.length === 1 && <span> · {REASON[r.exitTimes[0].reason] ?? r.exitTimes[0].reason}</span>}
        </div>
      ) : r.screenExits === 0 ? (
        <div className="mt-1 text-[11px]" style={{ color: 'var(--text-subtle)' }}>No screen exits</div>
      ) : null}
    </div>
  );
}

function FlagCell({ r }: { r: Row }) {
  if (r.flagged) {
    return (
      <span
        className="inline-flex max-w-[240px] items-start gap-1.5 rounded-lg px-2 py-1 text-[11.5px] font-medium leading-snug"
        style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger-text)' }}
      >
        <Flag className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-label="Flagged" />
        <span className="whitespace-normal">{r.flagReason ?? 'Flagged for a closer look'}</span>
      </span>
    );
  }
  if (r.flagReason) {
    return (
      <span className="inline-flex max-w-[240px] items-start gap-1.5 text-[11.5px] leading-snug" style={{ color: 'var(--text-muted)' }}>
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        <span className="whitespace-normal">{r.flagReason}</span>
      </span>
    );
  }
  return <span style={{ color: 'var(--text-subtle)' }}>—</span>;
}

export default function TestReviewPage() {
  const [status, setStatus] = useState<Status>('PENDING');
  const [courseId, setCourseId] = useState('');
  const [result, setResult] = useState('');
  const [flagged, setFlagged] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [courses, setCourses] = useState<Array<{ id: number; title: string }>>([]);
  const [isHr, setIsHr] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [retest, setRetest] = useState<Row | null>(null);
  const [reason, setReason] = useState('');
  const [lessonIds, setLessonIds] = useState<Set<number>>(new Set());
  const [stats, setStats] = useState<Stats | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams({ status });
      if (courseId) q.set('courseId', courseId);
      if (result) q.set('result', result);
      if (flagged) q.set('flagged', '1');
      const res = await fetch(`/api/course-test-review?${q}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not load results');
      setRows(body.data ?? []);
      setCourses(body.courses ?? []);
      setIsHr(!!body.isHr);
      setSelected(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load results');
    } finally {
      setLoading(false);
    }
  }, [status, courseId, result, flagged]);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  // KPI row: the whole queue the viewer may review (same GET, status=ALL). A
  // failure only leaves the cards at "—"; the table has its own error.
  const loadStats = useCallback(async () => {
    try {
      const res = await fetch('/api/course-test-review?status=ALL');
      if (!res.ok) return;
      const body = await res.json().catch(() => ({}));
      const all: Row[] = body.data ?? [];
      const now = new Date();
      const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const thisMonth = (d: string | null) => dayKey(d).startsWith(ym);
      setStats({
        pending: all.filter((r) => r.reviewStatus === 'PENDING').length,
        pendingPasses: all.filter((r) => r.reviewStatus === 'PENDING' && r.result === 'PASS').length,
        flagged: all.filter((r) => r.reviewStatus === 'PENDING' && r.flagged).length,
        acceptedMonth: all.filter((r) => r.reviewStatus === 'ACCEPTED' && thisMonth(r.reviewedAt)).length,
        retestMonth: all.filter((r) => r.reviewStatus === 'RETEST_ORDERED' && thisMonth(r.reviewedAt)).length,
        month: now.toLocaleString(undefined, { month: 'long' }),
      });
    } catch {
      /* KPIs stay at — */
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadStats(); }, [loadStats]);

  const accept = async (ids: number[]) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/course-test-review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'ACCEPT', attemptIds: ids }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not accept');
      setNotice(`${body.accepted} result${body.accepted === 1 ? '' : 's'} accepted${body.skipped?.length ? ` · ${body.skipped.length} skipped` : ''}.`);
      await load();
      void loadStats();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not accept');
    } finally {
      setBusy(false);
    }
  };

  const sendRetest = async () => {
    if (!retest) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/course-test-review', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RETEST', attemptId: retest.id, reason, lessonIds: [...lessonIds] }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not order the retest');
      setNotice(`Retest ordered for ${retest.employee?.name ?? 'the employee'} — they have been told.`);
      setRetest(null);
      await load();
      void loadStats();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not order the retest');
    } finally {
      setBusy(false);
    }
  };

  // Period by submitted date — the queue shows everything by default (All time) —
  // and Department / Designation / Employee Type, client-side over the loaded rows.
  const { period, setPeriod, from, to } = useReportPeriod();
  const [allTime, setAllTime] = usePersistedState('allTime', true);
  const periodRows = useMemo(() => (allTime ? rows : rows.filter((r) => {
    const k = dayKey(r.submittedAt);
    return !!k && k >= from && k <= to;
  })), [rows, allTime, from, to]);
  const dir = useEmployeeDirectory();
  const orgDefs = useMemo<FilterDef<Row>[]>(() => employeeOrgFilters<Row>(dir, (r) => (r.employee ? dir.byId.get(r.employee.id) : undefined)), [dir]);
  const f = useTableFilters(periodRows, orgDefs);
  const shown = f.filtered;

  // Only passes in view can be bulk-selected.
  const pendingPasses = useMemo(() => shown.filter((r) => r.reviewStatus === 'PENDING' && r.result === 'PASS'), [shown]);
  const selectedPasses = [...selected].filter((id) => pendingPasses.some((r) => r.id === id));
  const selectedInView = shown.filter((r) => selected.has(r.id)).length;

  const openRetest = (r: Row) => { setRetest(r); setReason(''); setLessonIds(new Set()); };

  const columns: Column<Row>[] = [
    {
      key: 'employee', label: 'Employee', sortable: true, sortValue: (r) => (r.employee ? `${r.employee.name} ${empId(r.employee)}` : ''),
      render: (r) => r.employee ? (
        <PersonCell
          name={r.employee.name}
          employeeId={r.employee.id}
          sub={[empId(r.employee), dir.byId.get(r.employee.id)?.designation].filter(Boolean).join(' · ')}
        />
      ) : '—',
    },
    {
      key: 'course', label: 'Course', sortable: true, sortValue: (r) => r.course?.title ?? '',
      render: (r) => (
        <div className="min-w-[150px] max-w-[220px] whitespace-normal leading-snug">
          <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.course?.title ?? '—'}</div>
          {r.courseCompleted && <div className="mt-1"><StatusBadge tone="success">Course completed</StatusBadge></div>}
        </div>
      ),
    },
    {
      key: 'lesson', label: 'Lesson', sortable: true, sortValue: (r) => r.lesson?.title ?? '',
      render: (r) => (
        <div className="min-w-[130px] max-w-[200px] whitespace-normal leading-snug">
          <div style={{ color: 'var(--text-primary)' }}>{r.lesson?.title ?? '—'}</div>
          {r.lesson?.isFinal && <div className="mt-1"><StatusBadge tone="info">Final test</StatusBadge></div>}
        </div>
      ),
    },
    {
      key: 'result', label: 'Score', sortable: true, sortValue: (r) => r.scorePct,
      render: (r) => (
        <div className="flex items-center gap-2">
          <ScorePill r={r} />
          <span className="text-[11px] leading-snug tabular-nums" style={{ color: 'var(--text-muted)' }}>
            {r.marksObtained}/{r.totalMarks}<br />need {r.passMarkPct}%
          </span>
        </div>
      ),
    },
    {
      key: 'submittedAt', label: 'Attempt', sortable: true, sortValue: (r) => r.submittedAt ?? '',
      render: (r) => (
        <div className="leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>Attempt {r.attemptNumber}</span>
            {r.round ? <StatusBadge tone="accent">Retest {r.round}</StatusBadge> : null}
          </div>
          <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>{fmt(r.submittedAt)}</div>
        </div>
      ),
    },
    {
      key: 'watchPct', label: 'Video watched', sortable: true, sortValue: (r) => (r.lesson?.isVideo ? r.watchPct : -1),
      render: (r) => {
        if (!r.lesson?.isVideo) return <span style={{ color: 'var(--text-subtle)' }} title="Not a video lesson">—</span>;
        const pct = Math.max(0, Math.min(100, Math.floor(r.watchPct)));
        return (
          <div className="flex min-w-[96px] items-center gap-2">
            <div className="h-1.5 w-14 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--border-main)' }}>
              <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: 'var(--primary)' }} />
            </div>
            <span className="text-[12px] font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>{pct}%</span>
          </div>
        );
      },
    },
    { key: 'screenExits', label: 'Screen exits', sortable: true, render: (r) => <ExitsCell r={r} /> },
    { key: 'flagReason', label: 'Flag reason', sortable: true, sortValue: (r) => r.flagReason ?? '', render: (r) => <FlagCell r={r} /> },
    ...(status === 'PENDING' ? [] : [{
      key: 'reviewStatus', label: 'Review',
      render: (r: Row) => (
        <div className="max-w-[220px] leading-tight">
          {r.reviewStatus === 'PENDING' ? <StatusBadge tone="warning" dot>Waiting</StatusBadge>
            : r.reviewStatus === 'ACCEPTED' ? <StatusBadge tone="success" dot>Accepted</StatusBadge>
            : <StatusBadge tone="danger" dot>Retest</StatusBadge>}
          {r.reviewedAt && <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>{fmt(r.reviewedAt)}</div>}
          {r.reviewNote && <div className="mt-0.5 truncate text-[11px]" style={{ color: 'var(--text-secondary)' }} title={r.reviewNote}>“{r.reviewNote}”</div>}
        </div>
      ),
    } satisfies Column<Row>]),
  ];

  const statusLabel = STATUS_ITEMS.find((i) => i.value === status)?.label;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Approvals · Learning"
        title="Test Review"
        description={<>{`Every online course test result waits here for ${isHr ? 'HR, an admin or the reporting manager' : 'you, HR or an admin'}. Accept it, or order a retest with a reason — either one can decide alone.`}<InfoTip text="Flagged = needs a closer look: the employee left the test screen too often, or went past the time limit. The reason is shown with the result. A passed final test completes the course only once it is accepted here." /></>}
      />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      <KPIGrid columns={4}>
        <KPICard
          label="Waiting"
          value={stats ? stats.pending : '—'}
          tone="warning"
          icon={<Hourglass />}
          highlight={!!stats && stats.pending > 0}
          subtitle={stats ? `${stats.pendingPasses} pass${stats.pendingPasses === 1 ? '' : 'es'} can be accepted together` : 'Results not yet reviewed'}
        />
        <KPICard
          label="Flagged"
          value={stats ? stats.flagged : '—'}
          tone="danger"
          icon={<Flag />}
          subtitle="Waiting · screen exits or over time"
          action={stats && stats.flagged > 0 && !(flagged && status === 'PENDING') ? { label: 'Show', onClick: () => { setStatus('PENDING'); setFlagged(true); } } : undefined}
        />
        <KPICard
          label="Accepted this month"
          value={stats ? stats.acceptedMonth : '—'}
          tone="success"
          icon={<CheckCircle2 />}
          subtitle={stats ? `Reviewed in ${stats.month}` : 'Reviewed this month'}
        />
        <KPICard
          label="Retests ordered"
          value={stats ? stats.retestMonth : '—'}
          tone="info"
          icon={<RotateCcw />}
          subtitle={stats ? `In ${stats.month} · employee told why` : 'This month'}
        />
      </KPIGrid>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusPillTabs items={STATUS_ITEMS} value={status} onChange={setStatus} className="" />
        <PeriodControl basis="Submitted" allTime={allTime} setAllTime={setAllTime} period={period} setPeriod={setPeriod} />
      </div>

      {selectedInView > 0 && (
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border px-4 py-2.5"
          style={{ backgroundColor: 'var(--primary-light)', borderColor: 'color-mix(in srgb, var(--primary) 30%, transparent)' }}
          role="status"
        >
          <span className="inline-flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--primary)' }}>
            <CheckCheck className="h-4 w-4" aria-hidden />
            {selectedInView} selected
          </span>
          <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {selectedPasses.length === selectedInView
              ? 'All are passes waiting for review.'
              : `${selectedPasses.length} can be accepted — only passes still waiting are accepted together.`}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" variant="ghost" leftIcon={<X className="h-3.5 w-3.5" />} onClick={() => setSelected(new Set())}>Clear</Button>
            <Button size="sm" variant="success" leftIcon={<CheckCheck className="h-3.5 w-3.5" />} disabled={busy || !selectedPasses.length} onClick={() => void accept(selectedPasses)}>
              Accept all passes{selectedPasses.length ? ` (${selectedPasses.length})` : ''}
            </Button>
          </div>
        </div>
      )}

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
              <SearchableSelect value={result} options={RESULT_OPTIONS} onChange={(v) => setResult(String(v))} placeholder="Pass and fail" />
            </div>
            {f.controls}
            <button
              type="button"
              aria-pressed={flagged}
              onClick={() => setFlagged(!flagged)}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 text-sm font-medium transition-colors"
              style={flagged
                ? { backgroundColor: 'var(--color-danger-bg)', borderColor: 'color-mix(in srgb, var(--color-danger) 35%, transparent)', color: 'var(--color-danger-text)' }
                : { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
            >
              <Flag className="h-3.5 w-3.5" aria-hidden />
              Flagged only
              {flagged && <X className="h-3.5 w-3.5" aria-hidden />}
            </button>
          </>
        }
        loading={loading}
        clientPaging
        searchPlaceholder="Search employee or course"
        rowKey={(r) => r.id}
        emptyMessage={rows.length > 0 ? 'No results match the period or filters.' : status === 'PENDING' ? 'Nothing waiting for review.' : `No results — ${statusLabel?.toLowerCase() ?? 'none'}.`}
        selectedKeys={selected}
        onToggleRow={(r) => setSelected((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })}
        onToggleAll={(on) => setSelected(on ? new Set(pendingPasses.map((r) => r.id)) : new Set())}
        renderRowActions={(r) => r.reviewStatus === 'PENDING' ? (
          <div className="flex items-center gap-1.5">
            <Button size="xs" variant="success" leftIcon={<Check className="h-3.5 w-3.5" />} disabled={busy} onClick={() => void accept([r.id])}>Accept</Button>
            {!r.courseCompleted && (
              <Button size="xs" variant="secondary" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} disabled={busy} onClick={() => openRetest(r)}>Retest</Button>
            )}
          </div>
        ) : null}
      />

      <OverlayModal
        open={!!retest}
        onClose={() => setRetest(null)}
        title="Order a retest"
        subtitle={retest ? `${retest.employee?.name ?? ''} · ${retest.lesson?.title ?? ''}` : undefined}
        size="lg"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRetest(null)}>Cancel</Button>
            <Button variant="primary" leftIcon={<RotateCcw className="h-4 w-4" />} disabled={busy || !reason.trim()} onClick={() => void sendRetest()}>
              {busy ? 'Ordering…' : 'Order retest'}
            </Button>
          </div>
        }
      >
        {retest && (
          <div className="space-y-4 text-sm">
            <div
              className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border px-3 py-2.5"
              style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}
            >
              <ScorePill r={retest} />
              <div className="leading-tight">
                <div className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Attempt</div>
                <div className="font-medium tabular-nums" style={{ color: 'var(--text-primary)' }}>
                  {retest.attemptNumber}{retest.round ? ` · retest ${retest.round}` : ''}
                </div>
              </div>
              <div className="leading-tight">
                <div className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>Screen exits</div>
                <div className="font-medium tabular-nums" style={{ color: retest.screenExits ? 'var(--color-warning-text)' : 'var(--text-primary)' }}>{retest.screenExits}</div>
              </div>
              {retest.lesson?.isFinal && <StatusBadge tone="info">Final test</StatusBadge>}
              {retest.flagged && (
                <span className="inline-flex items-center gap-1 text-[11.5px] font-medium" style={{ color: 'var(--color-danger-text)' }}>
                  <Flag className="h-3.5 w-3.5" aria-hidden />{retest.flagReason ?? 'Flagged'}
                </span>
              )}
            </div>

            <p style={{ color: 'var(--text-muted)' }}>
              {retest.lesson?.isFinal
                ? 'The final test starts afresh. Choose any lessons the employee must watch and pass again first.'
                : 'The video % goes back to zero, the employee watches again and the attempts start afresh. Earlier attempts stay in the history.'}
            </p>

            <label className="block">
              <span className="mb-1.5 flex items-center gap-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Reason (the employee sees it)<span style={{ color: 'var(--color-danger)' }} aria-hidden>*</span>
                <InfoTip label="About the reason" text="Say why the test must be taken again, in plain words. Example: Left the test screen 3 times — please take it again without switching apps." />
              </span>
              <textarea className="form-control" rows={3} maxLength={500} aria-required="true" value={reason} onChange={(e) => setReason(e.target.value)} />
              <span className="mt-1 block text-right text-[11px] tabular-nums" style={{ color: 'var(--text-subtle)' }}>{reason.length}/500</span>
            </label>

            {retest.lesson?.isFinal && retest.retestLessons.length > 0 && (
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Lessons to watch again</span>
                  <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{lessonIds.size} of {retest.retestLessons.length} chosen</span>
                </div>
                <div className="divide-y overflow-hidden rounded-xl border" style={{ borderColor: 'var(--border-main)' }}>
                  {retest.retestLessons.map((l) => (
                    <div
                      key={l.id}
                      className="px-3 py-2"
                      style={{ borderColor: 'var(--border-main)', backgroundColor: lessonIds.has(l.id) ? 'var(--primary-light)' : undefined }}
                    >
                      <Checkbox
                        checked={lessonIds.has(l.id)}
                        label={l.title}
                        onChange={() => setLessonIds((s) => { const n = new Set(s); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n; })}
                      />
                    </div>
                  ))}
                </div>
                <div
                  className="mt-2 flex items-start gap-1.5 rounded-lg px-2.5 py-2 text-xs"
                  style={{ backgroundColor: 'var(--color-info-bg)', color: 'var(--color-info-text)' }}
                >
                  <Info className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
                  Video progress for the lessons you tick goes back to 0% — the employee watches them again before the final test.
                </div>
              </div>
            )}
          </div>
        )}
      </OverlayModal>
    </div>
  );
}
