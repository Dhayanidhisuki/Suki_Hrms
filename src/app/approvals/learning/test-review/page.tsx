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
import { AlertTriangle, Flag } from 'lucide-react';
import {
  Alert, Button, DataTable, InfoTip, KPICard, KPIGrid, OverlayModal, PageHeader, PeriodFilter, SearchableSelect, SectionCard, StatusBadge, StatusPillTabs, type Column,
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

  const accept = async (ids: number[]) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/course-test-review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'ACCEPT', attemptIds: ids }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not accept');
      setNotice(`${body.accepted} result${body.accepted === 1 ? '' : 's'} accepted${body.skipped?.length ? ` · ${body.skipped.length} skipped` : ''}.`);
      await load();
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

  const columns: Column<Row>[] = [
    {
      key: 'employee', label: 'Employee', sortable: true, sortValue: (r) => r.employee?.name ?? '',
      render: (r) => r.employee ? (
        <div><div className="font-medium">{r.employee.name}</div><div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{empId(r.employee)}</div></div>
      ) : '—',
    },
    {
      key: 'lesson', label: 'Course · test', sortable: true, sortValue: (r) => `${r.course?.title ?? ''} ${r.lesson?.title ?? ''}`,
      render: (r) => (
        <div>
          <div className="font-medium">{r.lesson?.title ?? '—'}{r.lesson?.isFinal && <span className="ml-1.5"><StatusBadge tone="info">Final test</StatusBadge></span>}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{r.course?.title ?? '—'}</div>
        </div>
      ),
    },
    {
      key: 'result', label: 'Result', sortable: true, sortValue: (r) => r.scorePct,
      render: (r) => (
        <div>
          <StatusBadge tone={r.result === 'PASS' ? 'success' : 'danger'} dot>{r.result === 'PASS' ? 'Pass' : 'Fail'}</StatusBadge>
          <div className="mt-0.5 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{r.scorePct}% · {r.marksObtained}/{r.totalMarks} · need {r.passMarkPct}%</div>
        </div>
      ),
    },
    { key: 'attemptNumber', label: 'Attempt', numeric: true, render: (r) => <span className="tabular-nums">{r.attemptNumber}{r.round ? ` (retest ${r.round})` : ''}</span> },
    { key: 'watchPct', label: 'Video', numeric: true, render: (r) => (r.lesson?.isVideo ? <span className="tabular-nums">{Math.floor(r.watchPct)}%</span> : '—') },
    {
      key: 'screenExits', label: 'Screen exits', numeric: true, sortable: true,
      render: (r) => (
        <span className="inline-flex items-center gap-1 tabular-nums" style={{ color: r.screenExits ? 'var(--color-warning)' : undefined }}>
          {r.flagged && <Flag className="h-3.5 w-3.5" style={{ color: 'var(--color-danger)' }} aria-label="Flagged" />}{r.screenExits}
        </span>
      ),
    },
    { key: 'submittedAt', label: 'Submitted', sortable: true, sortValue: (r) => r.submittedAt ?? '', render: (r) => fmt(r.submittedAt) },
    {
      key: 'reviewStatus', label: 'Review',
      render: (r) => r.reviewStatus === 'PENDING' ? <StatusBadge tone="warning" dot>Waiting</StatusBadge>
        : r.reviewStatus === 'ACCEPTED' ? <StatusBadge tone="success" dot>Accepted</StatusBadge>
        : <StatusBadge tone="danger" dot>Retest</StatusBadge>,
    },
  ];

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
        <KPICard label="Shown" value={shown.length} tone="info" subtitle={STATUS_ITEMS.find((i) => i.value === status)?.label} />
        <KPICard label="Passes waiting" value={pendingPasses.length} tone="success" subtitle="Can be accepted together" />
        <KPICard label="Fails" value={shown.filter((r) => r.result === 'FAIL').length} tone="warning" />
        <KPICard label="Flagged" value={shown.filter((r) => r.flagged).length} tone="danger" subtitle="Screen exits or over time" />
      </KPIGrid>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusPillTabs items={STATUS_ITEMS} value={status} onChange={setStatus} className="" />
        <PeriodControl basis="Submitted" allTime={allTime} setAllTime={setAllTime} period={period} setPeriod={setPeriod} />
      </div>

      <SectionCard
        title="Results"
        count={loading ? undefined : shown.length}
        flush
        actions={
          <Button size="sm" variant="primary" disabled={busy || !selectedPasses.length} onClick={() => void accept(selectedPasses)}>
            Accept {selectedPasses.length || ''} selected pass{selectedPasses.length === 1 ? '' : 'es'}
          </Button>
        }
      >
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
              <label className="flex cursor-pointer items-center gap-1.5 text-sm"><input type="checkbox" checked={flagged} onChange={(e) => setFlagged(e.target.checked)} /> Flagged only</label>
            </>
          }
          loading={loading}
          clientPaging
          searchPlaceholder="Search employee or course"
          rowKey={(r) => r.id}
          emptyMessage={rows.length > 0 ? 'No results match the period or filters.' : status === 'PENDING' ? 'Nothing waiting for review.' : 'No results.'}
          selectedKeys={selected}
          onToggleRow={(r) => setSelected((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })}
          onToggleAll={(on) => setSelected(on ? new Set(pendingPasses.map((r) => r.id)) : new Set())}
          renderExpandedRow={(r) => (
            <div className="space-y-1 text-xs">
              {r.flagReason && <div className="flex items-center gap-1.5" style={{ color: 'var(--color-danger)' }}><AlertTriangle className="h-3.5 w-3.5" /> {r.flagReason}</div>}
              {r.exitTimes.length > 0 ? (
                <div>Screen exits: {r.exitTimes.map((x) => `${time(x.at)} (${REASON[x.reason] ?? x.reason})`).join(' · ')}</div>
              ) : <div style={{ color: 'var(--text-muted)' }}>No screen exits.</div>}
              {r.reviewNote && <div>Review note: {r.reviewNote}</div>}
              {r.courseCompleted && <div style={{ color: 'var(--text-muted)' }}>Course already completed.</div>}
            </div>
          )}
          renderRowActions={(r) => r.reviewStatus === 'PENDING' ? (
            <div className="flex gap-1">
              <Button size="xs" variant="secondary" disabled={busy} onClick={() => void accept([r.id])}>Accept</Button>
              {!r.courseCompleted && (
                <Button size="xs" variant="ghost" disabled={busy} onClick={() => { setRetest(r); setReason(''); setLessonIds(new Set()); }}>Retest</Button>
              )}
            </div>
          ) : null}
        />
      </SectionCard>

      <OverlayModal
        open={!!retest}
        onClose={() => setRetest(null)}
        title="Order a retest"
        subtitle={retest ? `${retest.employee?.name ?? ''} · ${retest.lesson?.title ?? ''}` : undefined}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRetest(null)}>Cancel</Button>
            <Button variant="primary" disabled={busy || !reason.trim()} onClick={() => void sendRetest()}>
              {busy ? 'Ordering…' : 'Order retest'}
            </Button>
          </div>
        }
      >
        {retest && (
          <div className="space-y-3 text-sm">
            <p style={{ color: 'var(--text-muted)' }}>
              {retest.lesson?.isFinal
                ? 'The final test starts afresh. Choose any lessons the employee must watch and pass again first.'
                : 'The video % goes back to zero, the employee watches again and the attempts start afresh. Earlier attempts stay in the history.'}
            </p>
            <label className="block text-xs">
              <span className="mb-1 block" style={{ color: 'var(--text-muted)' }}>Reason (the employee sees it)<InfoTip label="About the reason" text="Say why the test must be taken again, in plain words. Example: Left the test screen 3 times — please take it again without switching apps." /></span>
              <textarea className="form-control" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            {retest.lesson?.isFinal && retest.retestLessons.length > 0 && (
              <div>
                <div className="mb-1 text-xs" style={{ color: 'var(--text-muted)' }}>Lessons to watch again</div>
                <div className="space-y-1">
                  {retest.retestLessons.map((l) => (
                    <label key={l.id} className="flex cursor-pointer items-center gap-2">
                      <input type="checkbox" checked={lessonIds.has(l.id)}
                        onChange={() => setLessonIds((s) => { const n = new Set(s); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n; })} />
                      {l.title}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </OverlayModal>
    </div>
  );
}
