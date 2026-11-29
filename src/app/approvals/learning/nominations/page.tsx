'use client';

import { useState, useEffect, useMemo, useCallback, type ReactNode } from 'react';
import { Ban, CalendarClock, CheckCheck, CheckCircle2, Globe, Hourglass, Inbox, MapPin, Send, Undo2, X } from 'lucide-react';
import { Alert, ApprovalActions, Button, ConfirmDialog, DataTable, EmptyState, InfoTip, KPICard, KPIGrid, PageHeader, PeriodFilter, PersonCell, StatusBadge, StatusFilterTabs, statusTone } from '@/components/ui';
import type { BadgeTone, Column } from '@/components/ui';
import { humanizeStatus, useStatusTabs } from '@/hooks/useStatusTabs';
import type { FilterDef } from '@/hooks/useTableFilters';
import { useEmployeeDirectory, type EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { useWaitingManagers, WaitingManagerNote } from '@/components/approvals/WaitingManager';
import { empId } from '@/lib/employeeId';
import { useReportPeriod } from '@/hooks/useReportPeriod';
import { usePersistedState } from '@/hooks/usePersistedState';
import type { ReportPeriod } from '@/lib/reportPeriod';

interface Nomination {
  id: number;
  trainingScheduleId: number;
  employeeId: number;
  /** The nominating manager (Employee), when one raised it. */
  managerEmployeeId?: number | null;
  reason: string | null;
  priority: string;
  status: string;
  createdAt: string;
  rejectionReason?: string | null;
}

interface Employee { id: number; firstName: string; lastName: string | null; employeeCode: string; oldEmployeeCode: string | null }
interface Schedule {
  id: number; title: string | null; scheduledDate: string | null; trainingProgram?: { name: string } | null;
  startTime?: string | null; endTime?: string | null; method?: string | null; venueId?: number | null; meetingLink?: string | null; maxParticipants?: number | null;
}

// The full queue (limit 200) is fetched once; the tabs filter it with counts.
const NOMINATION_STATUSES = ['PENDING', 'RETURNED', 'APPROVED', 'REJECTED', 'CANCELLED'];
const NOMINATION_TONES = { returned: 'warning', cancelled: 'neutral' } as const;
const getNominationStatus = (r: Nomination) => r.status;

// Department / Designation / Employee Type come from the employee directory.
const nominationOrg = (dir: EmployeeDirectory, r: Nomination) => dir.byId.get(r.employeeId);

/** Nomination reason codes (Learning → Nominations form) as chips. Free text falls through as-is. */
const REASONS: Record<string, { label: string; tone: BadgeTone }> = {
  TNA: { label: 'Training need (TNA)', tone: 'info' },
  SKILL_GAP: { label: 'Skill gap', tone: 'warning' },
  MANDATORY: { label: 'Mandatory', tone: 'danger' },
  MANAGER: { label: 'Manager recommendation', tone: 'accent' },
  PLAN: { label: 'Training plan', tone: 'info' },
  PROMOTION: { label: 'Promotion', tone: 'success' },
  NEW_JOINING: { label: 'New joining', tone: 'success' },
};


const fmtDay = (v: string) => new Date(v).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const fmtRequested = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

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

/** Square tinted icon button, sized to sit beside ApprovalActions. */
function ReturnButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title="Return for changes"
      aria-label="Return for changes"
      className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
      style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }}
    >
      <Undo2 className="h-4 w-4" strokeWidth={2.5} />
    </button>
  );
}

/**
 * The session's seat limit. Not "seats left": this list can be partial (a manager sees only
 * their own team, and only the latest 200 load), so a count from it would be wrong.
 * The server refuses a new nomination once the session is full.
 */
function SeatsCell({ max }: { max: number | null | undefined }) {
  if (!max) return <span className="text-[12px]" style={{ color: 'var(--text-subtle)' }}>No limit</span>;
  return (
    <div className="leading-tight" title="Most people this session takes">
      <div className="text-[12.5px] font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{max} seats</div>
      <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>session limit</div>
    </div>
  );
}

type ConfirmState = {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  tone: 'success' | 'danger' | 'primary';
  /** Shows an optional note box; what is typed goes to `run`. */
  note?: string;
  run: (note: string) => Promise<void>;
};

export default function NominationApprovalsPage() {
  const [records, setRecords] = useState<Nomination[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [venues, setVenues] = useState<Map<number, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [note, setNote] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(null);

  // Period by the date the nomination was requested. The queue shows everything
  // by default (All time); a period narrows it. Chain: period → dropdowns → tabs,
  // so the KPIs and tab counts follow the period and dropdowns.
  const { period, setPeriod, from, to } = useReportPeriod();
  const [allTime, setAllTime] = usePersistedState('allTime', true);
  const inPeriod = useCallback((v: string | null | undefined) => {
    if (allTime) return true;
    const k = dayKey(v);
    return !!k && k >= from && k <= to;
  }, [allTime, from, to]);
  const periodRows = useMemo(() => records.filter((r) => inPeriod(r.createdAt)), [records, inPeriod]);

  // Training Program comes from the schedule the nomination is for, so the def follows the loaded schedules.
  const nominationFilters = useMemo<FilterDef<Nomination>[]>(() => {
    const programOf = new Map(schedules.map((s) => [s.id, s.trainingProgram?.name ?? s.title ?? '']));
    return [
      { key: 'program', label: 'Training Programs', get: (r) => programOf.get(r.trainingScheduleId) },
      { key: 'priority', label: 'Priorities', get: (r) => r.priority },
    ];
  }, [schedules]);
  const f = useApprovalFilters(periodRows, nominationOrg, nominationFilters);
  const tabs = useStatusTabs(f.filtered, getNominationStatus, { statuses: NOMINATION_STATUSES, tones: NOMINATION_TONES, initial: 'PENDING' });
  const count = (st: string) => f.filtered.filter((r) => r.status === st).length;
  const waiting = useWaitingManagers('TRAINING_NOMINATION', records);
  const dir = useEmployeeDirectory();

  const scheduleById = useMemo(() => new Map(schedules.map((s) => [s.id, s])), [schedules]);

  const empName = (id: number) => {
    const e = employees.find((x) => x.id === id);
    return e ? `${e.firstName} ${e.lastName ?? ''} (${empId(e)})`.trim() : `#${id}`;
  };
  const personName = (id: number) => {
    const e = employees.find((x) => x.id === id);
    return e ? `${e.firstName} ${e.lastName ?? ''}`.trim() : dir.byId.get(id)?.name ?? `#${id}`;
  };
  const schedName = (id: number) => {
    const s = schedules.find((x) => x.id === id);
    return s ? `${s.trainingProgram?.name ?? s.title ?? `#${s.id}`} — ${s.scheduledDate ? s.scheduledDate.slice(0, 10) : 'unscheduled'}` : `#${id}`;
  };

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const [nRes, eRes, sRes] = await Promise.all([
          fetch('/api/training-nominations?limit=200'),
          fetch('/api/employees?limit=500'),
          fetch('/api/training-schedules?limit=200'),
        ]);
        const [nJson, eJson, sJson] = await Promise.all([nRes.json(), eRes.json(), sRes.json()]);
        if (!mounted) return;
        setRecords(Array.isArray(nJson) ? nJson : nJson.data ?? []);
        setEmployees(Array.isArray(eJson) ? eJson : eJson.data ?? []);
        setSchedules(Array.isArray(sJson) ? sJson : sJson.data ?? []);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Failed to load');
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => { mounted = false; };
  }, [refresh]);

  // Venue names for the Venue column. Optional: if this list can't be read the column shows "—".
  useEffect(() => {
    let mounted = true;
    fetch('/api/training-venues')
      .then((res) => (res.ok ? res.json() : []))
      .then((list: unknown) => {
        if (mounted && Array.isArray(list)) setVenues(new Map((list as Array<{ id: number; name: string }>).map((v) => [v.id, v.name])));
      })
      .catch(() => { /* venue names are optional */ });
    return () => { mounted = false; };
  }, []);

  /** The single-nomination call. The note goes as rejectionReason only when one was typed. */
  const patchNomination = async (id: number, action: 'APPROVE' | 'REJECT' | 'RETURN' | 'RESUBMIT', reason?: string) => {
    const res = await fetch(`/api/training-nominations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reason ? { action, rejectionReason: reason } : { action }),
    });
    if (!res.ok) throw new Error((await res.json()).error ?? 'Action failed');
  };

  const act = async (id: number, action: 'APPROVE' | 'REJECT' | 'RETURN' | 'RESUBMIT', reason?: string) => {
    setActing(id);
    setError(null);
    try {
      await patchNomination(id, action, reason);
      setRefresh((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setActing(null);
    }
  };

  /** Bulk approve = the single approve call, one nomination after another. */
  const approveMany = async (ids: number[]) => {
    setError(null);
    setNotice(null);
    setBulk({ done: 0, total: ids.length });
    const failed: string[] = [];
    for (let i = 0; i < ids.length; i++) {
      try {
        await patchNomination(ids[i], 'APPROVE');
      } catch (err) {
        failed.push(`${personName(records.find((r) => r.id === ids[i])?.employeeId ?? 0)}: ${err instanceof Error ? err.message : 'Action failed'}`);
      }
      setBulk({ done: i + 1, total: ids.length });
    }
    setBulk(null);
    setSelected(new Set());
    const ok = ids.length - failed.length;
    if (ok > 0) setNotice(`Your approval is recorded for ${ok} nomination${ok === 1 ? '' : 's'}.`);
    if (failed.length) setError(`${failed.length} not approved — ${failed.join('; ')}`);
    setRefresh((n) => n + 1);
  };

  // Bulk selection only on the Pending tab, so every ticked row can be approved.
  const pendingTab = tabs.value === 'pending';
  const visiblePending = useMemo(() => tabs.filtered.filter((r) => r.status === 'PENDING'), [tabs.filtered]);
  const selectedIds = visiblePending.filter((r) => selected.has(r.id)).map((r) => r.id);

  const openConfirm = (c: ConfirmState) => { setNote(''); setConfirm(c); };

  const columns: Column<Nomination>[] = [
    {
      key: 'employeeId', label: 'Employee',
      render: (r) => {
        const e = employees.find((x) => x.id === r.employeeId);
        const org = dir.byId.get(r.employeeId);
        const name = e ? `${e.firstName} ${e.lastName ?? ''}`.trim() : org?.name ?? `#${r.employeeId}`;
        const code = e ? empId(e) : org ? empId(org) : '';
        return <PersonCell name={name} employeeId={r.employeeId} sub={[code, org?.designation].filter(Boolean).join(' · ')} />;
      },
    },
    {
      key: 'trainingScheduleId', label: 'Session',
      render: (r) => {
        const s = scheduleById.get(r.trainingScheduleId);
        const title = s ? s.title || s.trainingProgram?.name || `#${s.id}` : `#${r.trainingScheduleId}`;
        const program = s?.title && s.trainingProgram?.name && s.trainingProgram.name !== s.title ? s.trainingProgram.name : null;
        const priority = (r.priority ?? '').toUpperCase();
        return (
          <div className="min-w-[180px] max-w-[260px] whitespace-normal leading-snug">
            <div className="font-medium" style={{ color: 'var(--text-primary)' }}>{title}</div>
            {program && <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>{program}</div>}
            {(s?.method || priority === 'HIGH' || priority === 'LOW') && (
              <div className="mt-1 flex flex-wrap items-center gap-1">
                {s?.method && <StatusBadge tone="accent">{humanizeStatus(s.method)}</StatusBadge>}
                {priority === 'HIGH' && <StatusBadge tone="danger">High priority</StatusBadge>}
                {priority === 'LOW' && <StatusBadge tone="neutral">Low priority</StatusBadge>}
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'date', label: 'Date & time',
      render: (r) => {
        const s = scheduleById.get(r.trainingScheduleId);
        if (!s?.scheduledDate) return <span className="text-[12px]" style={{ color: 'var(--text-subtle)' }}>Not scheduled yet</span>;
        return (
          <div className="flex items-start gap-1.5 whitespace-nowrap leading-tight">
            <CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--primary)' }} aria-hidden />
            <div>
              <div style={{ color: 'var(--text-primary)' }}>{fmtDay(s.scheduledDate)}</div>
              {s.startTime && (
                <div className="mt-0.5 text-[11.5px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {s.startTime}{s.endTime ? ` – ${s.endTime}` : ''}
                </div>
              )}
            </div>
          </div>
        );
      },
    },
    {
      key: 'venue', label: 'Venue',
      render: (r) => {
        const s = scheduleById.get(r.trainingScheduleId);
        const venue = s?.venueId ? venues.get(s.venueId) : undefined;
        if (venue) {
          return (
            <span className="inline-flex max-w-[180px] items-start gap-1.5 whitespace-normal leading-snug" style={{ color: 'var(--text-primary)' }}>
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden />{venue}
            </span>
          );
        }
        if (s && !s.venueId && (s.meetingLink || (s.method ?? '').toUpperCase() === 'ONLINE')) {
          return (
            <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-primary)' }}>
              <Globe className="h-3.5 w-3.5" style={{ color: 'var(--text-muted)' }} aria-hidden />Online
            </span>
          );
        }
        return <span style={{ color: 'var(--text-subtle)' }}>—</span>;
      },
    },
    {
      key: 'nominatedBy', label: 'Nominated by',
      render: (r) => (
        <div className="leading-tight">
          <div style={{ color: r.managerEmployeeId ? 'var(--text-primary)' : 'var(--text-subtle)' }}>
            {r.managerEmployeeId ? personName(r.managerEmployeeId) : '—'}
          </div>
          <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--text-muted)' }}>Requested {fmtRequested(r.createdAt)}</div>
        </div>
      ),
    },
    {
      key: 'reason', label: 'Reason',
      render: (r) => {
        if (!r.reason) return <span style={{ color: 'var(--text-subtle)' }}>—</span>;
        const known = REASONS[r.reason.toUpperCase()];
        return known
          ? <StatusBadge tone={known.tone}>{known.label}</StatusBadge>
          : <span className="block max-w-[200px] whitespace-normal text-[12px] leading-snug" style={{ color: 'var(--text-secondary)' }}>{r.reason}</span>;
      },
    },
    {
      key: 'seats', label: 'Seats',
      render: (r) => <SeatsCell max={scheduleById.get(r.trainingScheduleId)?.maxParticipants} />,
    },
    {
      key: 'status', label: 'Status',
      render: (r) => (
        <div className="max-w-[220px] leading-tight">
          <StatusBadge tone={statusTone(r.status)} dot>{r.status}</StatusBadge>
          <WaitingManagerNote row={waiting.get(r.id)} />
          {r.rejectionReason && (r.status === 'REJECTED' || r.status === 'RETURNED') && (
            <div className="mt-1 truncate text-[11px]" style={{ color: 'var(--text-secondary)' }} title={r.rejectionReason}>“{r.rejectionReason}”</div>
          )}
        </div>
      ),
    },
  ];

  const renderActions = (r: Nomination) => r.status === 'PENDING' ? (
    <div className="flex items-center gap-2">
      <ReturnButton
        disabled={acting === r.id || !!bulk}
        onClick={() => openConfirm({
          title: 'Return Nomination',
          message: `Return ${empName(r.employeeId)}'s nomination? It goes back to the requester for rework.`,
          confirmLabel: 'Return',
          tone: 'primary',
          note: 'Note for the requester',
          run: (n) => act(r.id, 'RETURN', n),
        })}
      />
      <ApprovalActions
        onApprove={() => openConfirm({
          title: 'Approve Nomination',
          message: `Approve ${empName(r.employeeId)}'s nomination for ${schedName(r.trainingScheduleId)}?`,
          confirmLabel: 'Approve',
          tone: 'success',
          run: () => act(r.id, 'APPROVE'),
        })}
        onReject={() => openConfirm({
          title: 'Reject Nomination',
          message: `Reject ${empName(r.employeeId)}'s nomination for ${schedName(r.trainingScheduleId)}?`,
          confirmLabel: 'Reject',
          tone: 'danger',
          note: 'Reason for rejecting',
          run: (n) => act(r.id, 'REJECT', n),
        })}
        disabled={acting === r.id || !!bulk}
      />
    </div>
  ) : r.status === 'RETURNED' ? (
    <Button
      variant="primary"
      size="xs"
      leftIcon={<Send className="h-3.5 w-3.5" />}
      onClick={() => openConfirm({
        title: 'Resubmit Nomination',
        message: `Resubmit ${empName(r.employeeId)}'s nomination for review?`,
        confirmLabel: 'Resubmit',
        tone: 'primary',
        run: () => act(r.id, 'RESUBMIT'),
      })}
      disabled={acting === r.id || !!bulk}
    >
      Resubmit
    </Button>
  ) : null;

  const queueEmpty = !loading && !error && pendingTab && tabs.filtered.length === 0 && f.activeCount === 0 && allTime;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Approvals · Learning"
        title="Nomination Approval"
        description={<>Employees put forward for a classroom training session. Approve to confirm their seat, return it with a note to be changed and sent again, or reject it.<InfoTip text="On approval the employee is told the session details. A returned nomination can be resubmitted from here. Seats = the most people the session takes; a new nomination is refused once it is full." /></>}
      />

      <KPIGrid columns={4}>
        <KPICard label="Pending" value={count('PENDING')} tone="warning" icon={<Hourglass />} highlight={count('PENDING') > 0} subtitle="Waiting for a decision" />
        <KPICard label="Returned" value={count('RETURNED')} tone="accent" icon={<Undo2 />} subtitle="Waiting on the requester" />
        <KPICard label="Approved" value={count('APPROVED')} tone="success" icon={<CheckCircle2 />} subtitle="Seat confirmed" />
        <KPICard label="Rejected" value={count('REJECTED')} tone="danger" icon={<Ban />} subtitle="Not going ahead" />
      </KPIGrid>

      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}

      <div className="flex flex-wrap items-center gap-2">
        <StatusFilterTabs tabs={tabs} className="" />
        <PeriodControl basis="Requested" allTime={allTime} setAllTime={setAllTime} period={period} setPeriod={setPeriod} />
        {f.controls}
      </div>

      {(selectedIds.length > 0 || bulk) && (
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border px-4 py-2.5"
          style={{ backgroundColor: 'var(--primary-light)', borderColor: 'color-mix(in srgb, var(--primary) 30%, transparent)' }}
          role="status"
        >
          <span className="inline-flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--primary)' }}>
            <CheckCheck className="h-4 w-4" aria-hidden />
            {bulk ? `Approving ${bulk.done} of ${bulk.total}…` : `${selectedIds.length} selected`}
          </span>
          {!bulk && <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Each employee is told the session details once approved.</span>}
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" variant="ghost" leftIcon={<X className="h-3.5 w-3.5" />} disabled={!!bulk} onClick={() => setSelected(new Set())}>Clear</Button>
            <Button
              size="sm"
              variant="success"
              loading={!!bulk}
              leftIcon={<CheckCheck className="h-3.5 w-3.5" />}
              disabled={!!bulk || acting !== null || !selectedIds.length}
              onClick={() => {
                const ids = [...selectedIds];
                openConfirm({
                  title: 'Approve Nominations',
                  message: `Approve ${ids.length} selected nomination${ids.length === 1 ? '' : 's'}? Each employee is told the session details.`,
                  confirmLabel: `Approve ${ids.length}`,
                  tone: 'success',
                  run: () => approveMany(ids),
                });
              }}
            >
              Approve selected ({selectedIds.length})
            </Button>
          </div>
        </div>
      )}

      {queueEmpty ? (
        <div className="rounded-2xl border px-4 py-6" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <EmptyState
            icon={<Inbox className="h-6 w-6" style={{ color: 'var(--primary)' }} />}
            title="Nothing waiting for you"
            description="Every nomination has been decided. New nominations for classroom sessions show up here."
            action={<Button size="sm" variant="secondary" onClick={() => tabs.setValue('')}>See all nominations</Button>}
          />
        </div>
      ) : (
        <DataTable
          variant="card"
          columns={columns}
          data={tabs.filtered}
          loading={loading}
          rowKey={(r) => r.id}
          emptyMessage={f.activeCount > 0 || !allTime ? 'No nominations match the period or filters.' : tabs.value ? `No ${tabs.value} nominations.` : 'No nominations in this queue.'}
          renderRowActions={renderActions}
          {...(pendingTab && visiblePending.length > 0 ? {
            selectedKeys: new Set(selectedIds),
            onToggleRow: (r: Nomination) => setSelected((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; }),
            onToggleAll: (on: boolean) => setSelected(on ? new Set(visiblePending.map((r) => r.id)) : new Set()),
          } : {})}
        />
      )}

      <ConfirmDialog
        isOpen={confirm !== null}
        title={confirm?.title ?? ''}
        tone={confirm?.tone}
        message={confirm ? (
          <div className="space-y-3">
            <p>{confirm.message}</p>
            {confirm.note && (
              <label className="block">
                <span className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {confirm.note} <span style={{ color: 'var(--text-subtle)' }}>(optional)</span>
                </span>
                <textarea className="form-control" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              </label>
            )}
          </div>
        ) : ''}
        confirmLabel={confirm?.confirmLabel ?? 'Confirm'}
        onConfirm={() => { void confirm?.run(note.trim()); }}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
}
