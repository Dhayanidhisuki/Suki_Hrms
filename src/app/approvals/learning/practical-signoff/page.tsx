'use client';

/**
 * Practical Sign-off (Approvals → Learning). A training result proposed a new
 * level for a skill that needs a hands-on check (Masters → Skills). The
 * supervisor watches the employee do the job, ticks the skill's practical
 * checklist and passes — the level goes up — or fails with what to practise.
 * Who sees what follows the Learning Roles master (SIGN_OFF).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, XCircle } from 'lucide-react';
import { Alert, Button, EmptyState, InfoTip, KPICard, KPIGrid, PageHeader, PeriodFilter, StatusBadge, StatusPillTabs } from '@/components/ui';
import { empId } from '@/lib/employeeId';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { employeeOrgFilters } from '@/hooks/employeeOrgFilters';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { usePersistedState } from '@/hooks/usePersistedState';
import { todayIso, type ReportPeriod } from '@/lib/reportPeriod';
import '@/components/learning/learning.css';

interface Item { label: string; mandatory: boolean; done: boolean }
interface Row {
  id: number; status: 'PENDING' | 'PASSED' | 'FAILED'; createdAt: string; decidedAt: string | null; note: string | null;
  employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; name: string } | null;
  skill: string; currentLevel: { levelNumber: number; name: string } | null; proposedLevel: { levelNumber: number; name: string } | null;
  source: string; sourceTitle: string | null; scorePct: number | null; checklist: Item[];
}
type Tab = 'PENDING' | 'PASSED' | 'FAILED';

function SignOffCard({ row, onDone }: { row: Row; onDone: (msg: string) => void }) {
  const [ticks, setTicks] = useState<boolean[]>(row.checklist.map((i) => i.done));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const missing = row.checklist.some((it, i) => it.mandatory && !ticks[i]);
  const decide = async (pass: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/skill-signoffs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: row.id, pass, ticks, note: note || null }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not save');
      onDone(pass ? `${row.employee?.name}: ${row.skill} raised to level ${row.proposedLevel?.levelNumber}.` : `${row.employee?.name}: practical not passed — noted what to practise.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };
  const decided = row.status !== 'PENDING';
  return (
    <article className="learn-enter space-y-3 rounded-2xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{row.employee?.name ?? '—'} · {row.skill}</h3>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {row.employee ? empId(row.employee) : ''} · {row.source === 'COURSE' ? 'Online course' : row.source === 'CLASSROOM' ? 'Classroom' : 'Manual'}{row.sourceTitle ? `: ${row.sourceTitle}` : ''}{row.scorePct != null ? ` · test ${row.scorePct}%` : ''}
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          L{row.currentLevel?.levelNumber ?? '—'} <ArrowRight className="h-3 w-3" aria-hidden /> L{row.proposedLevel?.levelNumber ?? '—'}
        </span>
      </header>
      {row.checklist.length === 0 ? (
        <p className="text-xs" style={{ color: 'var(--color-warning)' }}>No practical checklist is set for this skill (Masters → Skills) — judge the work and add a note.</p>
      ) : (
        <ul className="space-y-1.5">
          {row.checklist.map((it, i) => (
            <li key={i}>
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5" disabled={decided} checked={!!ticks[i]} onChange={(e) => setTicks((t) => t.map((x, j) => (j === i ? e.target.checked : x)))} />
                <span>{it.label}{it.mandatory && <span style={{ color: 'var(--color-danger)' }}> *</span>}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {decided ? (
        <div className="flex items-center gap-2 text-sm">
          {row.status === 'PASSED' ? <StatusBadge tone="success" dot>Passed</StatusBadge> : <StatusBadge tone="danger" dot>Not passed</StatusBadge>}
          {row.note && <span style={{ color: 'var(--text-muted)' }}>{row.note}</span>}
        </div>
      ) : (
        <>
          <textarea className="form-control" rows={2} maxLength={500} placeholder="Note — required when not passing: what to practise" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
          {error && <Alert tone="danger">{error}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" className="learn-press rounded-xl" disabled={busy || missing} title={missing ? 'Tick every required item first' : undefined} onClick={() => void decide(true)}>
              <CheckCircle2 className="h-4 w-4" /> Pass — raise to L{row.proposedLevel?.levelNumber}
            </Button>
            <Button variant="secondary" className="rounded-xl" disabled={busy || !note.trim()} onClick={() => void decide(false)}>
              <XCircle className="h-4 w-4" /> Not yet
            </Button>
          </div>
        </>
      )}
    </article>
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

export default function PracticalSignOffPage() {
  const [tab, setTab] = useState<Tab>('PENDING');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [canSignOff, setCanSignOff] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Every status is loaded once (status=ALL) so the pills and KPIs can count each one; the tab picks the cards.
  const load = useCallback(async () => {
    const res = await fetch('/api/skill-signoffs?status=ALL');
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { setError(body.error ?? 'Could not load'); setRows([]); return; }
    setRows(body.data ?? []);
    setCanSignOff(body.canSignOff !== false);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  // Period by the date the check was raised — the queue shows everything by
  // default (All time) — and Department / Designation / Employee Type.
  const { period, setPeriod, from, to } = useReportPeriod();
  const [allTime, setAllTime] = usePersistedState('allTime', true);
  const periodRows = useMemo(() => (rows ?? []).filter((r) => {
    if (allTime) return true;
    const k = dayKey(r.createdAt);
    return !!k && k >= from && k <= to;
  }), [rows, allTime, from, to]);
  const dir = useEmployeeDirectory();
  const orgDefs = useMemo<FilterDef<Row>[]>(() => employeeOrgFilters<Row>(dir, (r) => (r.employee ? dir.byId.get(r.employee.id) : undefined)), [dir]);
  const f = useTableFilters(periodRows, orgDefs);
  const count = (st: Tab) => f.filtered.filter((r) => r.status === st).length;
  const thisMonth = todayIso().slice(0, 7);
  const decidedThisMonth = f.filtered.filter((r) => r.status !== 'PENDING' && dayKey(r.decidedAt).slice(0, 7) === thisMonth).length;
  const visible = f.filtered.filter((r) => r.status === tab);

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Approvals · Learning" title="Practical Sign-off"
        description={<>Skills that need a hands-on check before the level goes up. Watch the employee do the job, tick the checklist, then pass or say what to practise.<InfoTip text="Items marked * must all be ticked before you can pass. Pass raises the employee to the level shown. Not yet keeps the old level — write what they should practise so they know what to work on." /></>} />
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      <KPIGrid columns={4}>
        <KPICard label="Waiting" value={count('PENDING')} tone="warning" subtitle="Practical checks to do" highlight={count('PENDING') > 0} />
        <KPICard label="Passed" value={count('PASSED')} tone="success" subtitle="Level raised" />
        <KPICard label="Not yet" value={count('FAILED')} tone="danger" subtitle="Told what to practise" />
        <KPICard label="Decided This Month" value={decidedThisMonth} tone="info" subtitle="Passed or not yet" />
      </KPIGrid>
      <div className="flex flex-wrap items-center gap-2">
        <StatusPillTabs
          items={[
            { value: 'PENDING' as const, label: 'Waiting', tone: 'warning', count: count('PENDING') },
            { value: 'PASSED' as const, label: 'Passed', tone: 'success', count: count('PASSED') },
            { value: 'FAILED' as const, label: 'Not passed', tone: 'danger', count: count('FAILED') },
          ]}
          value={tab}
          onChange={setTab}
          className=""
        />
        <PeriodControl basis="Raised" allTime={allTime} setAllTime={setAllTime} period={period} setPeriod={setPeriod} />
        {f.controls}
      </div>
      {!rows ? (
        <div className="grid gap-4 md:grid-cols-2">{[0, 1].map((i) => <div key={i} className="learn-skeleton h-48" />)}</div>
      ) : !canSignOff ? (
        <EmptyState title="Nothing for you here" description="Practical sign-off is set up under Masters → Learning → Learning Roles." />
      ) : visible.length === 0 ? (
        rows.some((r) => r.status === tab)
          ? <EmptyState title="Nothing matches" description="No checks in this tab match the period or filters." />
          : <EmptyState title={tab === 'PENDING' ? 'No practical checks waiting' : 'None yet'} description="A check appears here when an employee passes training for a skill that needs a hands-on sign-off." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {visible.map((r) => <SignOffCard key={r.id} row={r} onDone={(m) => { setNotice(m); void load(); }} />)}
        </div>
      )}
    </div>
  );
}
