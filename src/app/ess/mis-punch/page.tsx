/**
 * Employee Self Service — Mis-Punch Requests. Self-service: the request is
 * always for the logged-in user's own employee record (resolved server-side
 * from the session, see /api/workforce/mispunch), never a picker of "which
 * employee." Two-stage approval (Reporting Manager, then HR) — this page
 * only shows status, the actual approve/reject actions live on
 * /approvals/workforce/mispunch.
 */

'use client';

import { Suspense, useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { Alert, Button, CardSkeleton, Checkbox, ConfirmDialog, DataTable, KPICard, KPIGrid, OverlayModal, PageHeader, StatusBadge, StatusFilterTabs, leaveStatusTone, useToast, type Column } from '@/components/ui';
import RequestDetailDrawer, { type RequestDetail } from '@/components/ess/RequestDetailDrawer';

interface MispunchRow {
  id: number;
  date: string;
  requestedInTime: string | null;
  requestedOutTime: string | null;
  reason: string;
  status: string;
  managerRejectionReason: string | null;
  hrRejectionReason: string | null;
  appliedAt: string;
  correctionType?: string | null;
}

type CorrectionType = 'MISSING_PUNCH' | 'WRONG_TIME';
const TYPE_LABEL: Record<string, string> = { MISSING_PUNCH: 'Missing punch', WRONG_TIME: 'Wrong punch time' };

/** A day in the shown salary month that has a missing punch or a request. */
interface CorrectionDay {
  date: string;
  status: string;
  inTime: string | null;
  outTime: string | null;
  suggestedType: CorrectionType;
  request: { id: number; status: string; correctionType: string | null } | null;
}

interface MonthUsage {
  limit: number;
  approved: number;
  pending: number;
  rejected: number;
  rejectedCounted: boolean;
  used: number;
  left: number;
  period: string;
}

interface ShownMonth {
  year: number;
  month: number;
  start: string;
  end: string;
  label: string;
}

/** The recorded day (biometric, app or HRMS punch), as /api/workforce/my-attendance returns it. */
interface RecordedDay {
  date: string;
  status: string;
  inTime: string | null;
  outTime: string | null;
}

interface MispunchPolicySummary {
  maxBackdateDays: number;
  maxRequestsPerMonth: number;
  usedCount: number;
  remainingCount: number;
  countMissingPunch?: boolean;
  countWrongTime?: boolean;
  deductRule?: string;
  deductDaysEach?: number | null;
}

const STATUS_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Withdrawn',
  revoked: 'Revoked by Admin',
};

const MISPUNCH_STATUSES = ['pending_manager', 'pending_hr', 'approved', 'rejected', 'cancelled', 'revoked'];
const MISPUNCH_PILL_TONES = { cancelled: 'neutral' } as const;
const MISPUNCH_FILTER_DEFS: FilterDef<MispunchRow>[] = [
  { key: 'month', label: 'Months', get: (r) => monthKey(r.date), format: formatMonthKey, sort: 'desc' },
];
const getMispunchStatus = (r: { status: string }) => r.status;

function formatWallClockTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

/** The calendar day after `ymd` (YYYY-MM-DD), for night shifts ending past midnight. */
function nextDay(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Punch times are stored as wall clock in UTC, so read them back with UTC getters. */
function toTimeInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function MisPunchRequestsPageInner() {
  const searchParams = useSearchParams();
  const openId = Number(searchParams.get('open')) || undefined;
  // ?date=YYYY-MM-DD (from the dashboard's Missing Entry list) opens the form on that day.
  const dateParam = searchParams.get('date');
  const initialDate = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : undefined;
  const [records, setRecords] = useState<MispunchRow[]>([]);
  const [policy, setPolicy] = useState<MispunchPolicySummary | null>(null);
  const [usage, setUsage] = useState<MonthUsage | null>(null);
  const [days, setDays] = useState<CorrectionDay[]>([]);
  const [shown, setShown] = useState<ShownMonth | null>(null);
  const [likelyDeduction, setLikelyDeduction] = useState(0);
  // null = the salary month today falls in; set by the ‹ › buttons.
  const [pickedMonth, setPickedMonth] = useState<{ year: number; month: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalStart, setModalStart] = useState<{ date: string; type: CorrectionType } | null>(null);
  const [withdrawId, setWithdrawId] = useState<number | null>(null);
  // The request whose details + approval progress panel is open.
  const [detail, setDetail] = useState<RequestDetail | null>(null);
  const toast = useToast();
  const tabs = useStatusTabs(records, getMispunchStatus, { statuses: MISPUNCH_STATUSES, labels: STATUS_LABEL, tones: MISPUNCH_PILL_TONES });
  const f = useTableFilters(tabs.filtered, MISPUNCH_FILTER_DEFS);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = pickedMonth ? `&year=${pickedMonth.year}&month=${pickedMonth.month}` : '';
      const res = await fetch(`/api/workforce/mispunch?scope=mine${qs}`);
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: MispunchRow[]; policy?: MispunchPolicySummary; usage?: MonthUsage; days?: CorrectionDay[]; month?: ShownMonth; likelyDeductionDays?: number } = await res.json();
      setRecords(json.data);
      setPolicy(json.policy ?? null);
      setUsage(json.usage ?? null);
      setDays(json.days ?? []);
      setShown(json.month ?? null);
      setLikelyDeduction(json.likelyDeductionDays ?? 0);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast, pickedMonth]);

  const shiftMonth = (delta: number) => {
    if (!shown) return;
    const m = shown.month - 1 + delta;
    setPickedMonth({ year: shown.year + Math.floor(m / 12), month: ((m % 12) + 12) % 12 + 1 });
  };

  const openForm = (start: { date: string; type: CorrectionType } | null) => {
    setModalStart(start);
    setModalOpen(true);
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (initialDate) setModalOpen(true);
  }, [initialDate]);

  // A day already awaiting a decision can't be requested again.
  const blockedDates = useMemo(
    () => new Set(records.filter((r) => r.status === 'pending_manager' || r.status === 'pending_hr').map((r) => r.date.slice(0, 10))),
    [records],
  );

  const handleSubmit = async (form: typeof EMPTY_FORM) => {
    const res = await fetch('/api/workforce/mispunch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: form.date,
        correctionType: form.correctionType,
        // The API wants wall-clock YYYY-MM-DDTHH:mm, composed from the picked date.
        requestedInTime: form.inTime ? `${form.date}T${form.inTime}` : null,
        // A night shift is recorded under its IN-punch date (BRD §night-shift
        // convention), so the out time carries the following calendar date.
        requestedOutTime: form.outTime ? `${form.outNextDay ? nextDay(form.date) : form.date}T${form.outTime}` : null,
        reason: form.reason,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchData();
    toast.success('Correction request submitted successfully.');
  };

  // Withdraw a request still awaiting a decision — nothing has been written
  // to attendance at that point, so it simply leaves the approval queues.
  const handleWithdraw = async (id: number) => {
    const res = await fetch(`/api/workforce/mispunch/${id}/cancel`, { method: 'POST' });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast.error(err.error ?? 'Could not withdraw the request');
      return;
    }
    toast.success('Correction request withdrawn.');
    fetchData();
  };

  const columns: Column<MispunchRow>[] = [
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString() },
    { key: 'correctionType', label: 'Type', render: (r) => TYPE_LABEL[r.correctionType ?? ''] ?? '—' },
    { key: 'requestedInTime', label: 'Requested In', render: (r) => formatWallClockTime(r.requestedInTime) },
    { key: 'requestedOutTime', label: 'Requested Out', render: (r) => formatWallClockTime(r.requestedOutTime) },
    { key: 'reason', label: 'Reason' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <StatusBadge tone={leaveStatusTone(r.status)}>{STATUS_LABEL[r.status] ?? r.status}</StatusBadge>
      ),
    },
    {
      key: 'rejectionReason',
      label: 'Rejection Reason',
      render: (r) => r.managerRejectionReason ?? r.hrRejectionReason ?? '—',
    },
    {
      key: 'actions',
      label: '',
      render: (r) =>
        r.status === 'pending_manager' || r.status === 'pending_hr' ? (
          // Stop the click here so Withdraw does not also open the row's detail panel.
          <span onClick={(e) => e.stopPropagation()}>
            <Button variant="secondary" size="sm" onClick={() => setWithdrawId(r.id)}>
              Withdraw
            </Button>
          </span>
        ) : null,
    },
  ];

  const limitReached = !!usage && usage.left <= 0;
  // A type the policy doesn't count has no limit.
  const canRequest = (type: CorrectionType) =>
    !limitReached || (type === 'MISSING_PUNCH' ? policy?.countMissingPunch === false : policy?.countWrongTime === false);
  const missingDays = days.filter((d) => d.status === 'MissingPunch');
  const openMissing = missingDays.filter((d) => !d.request || d.request.status === 'rejected' || d.request.status === 'cancelled' || d.request.status === 'revoked');
  const deductEach = policy?.deductDaysEach ?? null;

  const dayColumns: Column<CorrectionDay>[] = [
    { key: 'date', label: 'Date', render: (d) => new Date(d.date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) },
    { key: 'punches', label: 'Punches', render: (d) => `In ${formatWallClockTime(d.inTime)} · Out ${formatWallClockTime(d.outTime)}` },
    {
      key: 'issue',
      label: 'Issue',
      render: (d) => {
        const type = (d.request?.correctionType as CorrectionType | null) ?? (d.status === 'MissingPunch' ? 'MISSING_PUNCH' : d.suggestedType);
        return <StatusBadge tone={type === 'MISSING_PUNCH' ? 'warning' : 'info'}>{TYPE_LABEL[type]}</StatusBadge>;
      },
    },
    {
      key: 'request',
      label: 'Request',
      render: (d) => {
        const open = !d.request || d.request.status === 'rejected' || d.request.status === 'cancelled' || d.request.status === 'revoked';
        if (!open) return <StatusBadge tone={leaveStatusTone(d.request!.status)}>{STATUS_LABEL[d.request!.status] ?? d.request!.status}</StatusBadge>;
        const type: CorrectionType = d.status === 'MissingPunch' ? 'MISSING_PUNCH' : d.suggestedType;
        if (canRequest(type)) {
          return (
            <Button size="sm" variant="secondary" onClick={() => openForm({ date: d.date.slice(0, 10), type })}>
              {d.request?.status === 'rejected' || d.request?.status === 'revoked' ? 'Apply again' : 'Apply'}
            </Button>
          );
        }
        if (d.status === 'MissingPunch' && deductEach) return <StatusBadge tone="danger">−{deductEach} day</StatusBadge>;
        return <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Limit reached — contact HR</span>;
      },
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Self Service"
        title="Mis-Punch Requests"
        description="Missed or wrong in/out punch? Request a correction — your Reporting Manager reviews it first, then HR gives final approval."
        actions={
          <Button
            variant="primary"
            onClick={() => openForm(null)}
            disabled={!canRequest('MISSING_PUNCH') && !canRequest('WRONG_TIME')}
            title={limitReached ? `You've used all ${usage?.limit} requests for ${shown?.label ?? 'this month'}.` : undefined}
          >
            + Request Correction
          </Button>
        }
      />

      {shown && (
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => shiftMonth(-1)} className="h-8 w-8 rounded-full text-sm hover:opacity-70" style={{ color: 'var(--text-primary)', border: '1px solid var(--border-main)' }} aria-label="Previous month">‹</button>
          <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{shown.label}</span>
          <button type="button" onClick={() => shiftMonth(1)} className="h-8 w-8 rounded-full text-sm hover:opacity-70" style={{ color: 'var(--text-primary)', border: '1px solid var(--border-main)' }} aria-label="Next month">›</button>
        </div>
      )}

      {/* Hold the cards' space while loading so the table does not jump down. */}
      {loading && !usage && (
        <KPIGrid columns={4}>
          {[0, 1, 2, 3].map((i) => <CardSkeleton key={i} />)}
        </KPIGrid>
      )}

      {usage && (
        <KPIGrid columns={4}>
          <KPICard
            label="Requests used"
            value={`${usage.used} / ${usage.limit}`}
            tone={usage.left > 0 ? 'info' : 'warning'}
            subtitle={`${usage.approved} approved · ${usage.pending} pending${usage.rejectedCounted && usage.rejected ? ` · ${usage.rejected} rejected` : ''}`}
          />
          <KPICard label="Missing punch days" value={missingDays.length} tone="accent" subtitle={openMissing.length ? `${openMissing.length} not yet requested` : 'All requested or fixed'} />
          <KPICard label="Requests left" value={Math.max(0, usage.left)} tone={usage.left > 0 ? 'success' : 'warning'} subtitle={limitReached ? 'Limit reached for this month' : undefined} />
          <KPICard
            label="Likely deduction"
            value={`${likelyDeduction} day${likelyDeduction === 1 ? '' : 's'}`}
            tone={likelyDeduction > 0 ? 'danger' : 'success'}
            subtitle={policy?.deductRule}
          />
        </KPIGrid>
      )}

      {limitReached && openMissing.length > 0 && (
        <Alert tone="warning">
          <strong>You&apos;ve used all {usage?.limit} requests for {shown?.label}.</strong>{' '}
          {openMissing.length} missing punch day{openMissing.length === 1 ? ' is' : 's are'} still open
          {likelyDeduction > 0 ? `, which will deduct ${likelyDeduction} day${likelyDeduction === 1 ? '' : 's'} of salary when the month closes` : ''}. Contact HR to fix {openMissing.length === 1 ? 'it' : 'them'}.
        </Alert>
      )}

      <div>
        <h2 className="mb-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Days that need a correction</h2>
        <DataTable
          variant="card"
          columns={dayColumns}
          data={days}
          rowKey={(d) => d.date}
          loading={loading}
          emptyMessage={`No missing punches in ${shown?.label ?? 'this month'}.`}
        />
      </div>

      <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Your requests</h2>

      <div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <StatusFilterTabs tabs={tabs} className="" />
          {f.controls}
        </div>
        <DataTable
          variant="card"
          columns={columns}
          data={f.filtered}
          loading={loading}
          emptyMessage={tabs.value ? `No ${(STATUS_LABEL[tabs.value] ?? tabs.value).toLowerCase()} mis-punch requests.` : 'No mis-punch requests yet.'}
          highlightKey={openId}
          onRowClick={(r) =>
            setDetail({
              module: 'mispunch',
              id: r.id,
              title: new Date(r.date).toLocaleDateString(),
              status: r.status,
              statusLabel: STATUS_LABEL[r.status],
              fields: [
                { label: 'Date', value: new Date(r.date).toLocaleDateString() },
                { label: 'Type', value: TYPE_LABEL[r.correctionType ?? ''] ?? '—' },
                { label: 'Requested in', value: formatWallClockTime(r.requestedInTime) },
                { label: 'Requested out', value: formatWallClockTime(r.requestedOutTime) },
                { label: 'Applied on', value: new Date(r.appliedAt).toLocaleDateString() },
              ],
              reason: r.reason,
              rejectionReason: r.managerRejectionReason ?? r.hrRejectionReason,
              appliedAt: r.appliedAt,
            })
          }
        />
      </div>

      <RequestDetailDrawer detail={detail} eyebrow="Mis-punch request" onClose={() => setDetail(null)} />

      <MisPunchModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        maxBackdateDays={policy?.maxBackdateDays ?? 60}
        initialDate={modalStart?.date ?? initialDate}
        initialType={modalStart?.type}
        blockedDates={blockedDates}
        canRequest={canRequest}
        limitNote={(date, type) => {
          if (!usage || !shown || !date) return null;
          const countsType = type === 'MISSING_PUNCH' ? policy?.countMissingPunch !== false : policy?.countWrongTime !== false;
          if (!countsType) return 'This type has no monthly limit.';
          if (date < shown.start.slice(0, 10) || date > shown.end.slice(0, 10)) return `Uses 1 of your ${usage.limit} requests for that month.`;
          const after = usage.left - 1;
          return `Uses 1 of your ${usage.limit} requests for ${shown.label}. ${after <= 0 ? 'None left after this.' : `${after} left after this.`}`;
        }}
      />

      <ConfirmDialog
        isOpen={withdrawId !== null}
        title="Withdraw Correction Request"
        message="Withdraw this correction request? It leaves the approval queues and no attendance change is applied."
        confirmLabel="Withdraw"
        onConfirm={() => { if (withdrawId !== null) handleWithdraw(withdrawId); }}
        onClose={() => setWithdrawId(null)}
      />
    </div>
  );
}

export default function MisPunchRequestsPage() {
  return (
    <Suspense fallback={null}>
      <MisPunchRequestsPageInner />
    </Suspense>
  );
}

const EMPTY_FORM: { date: string; inTime: string; outTime: string; outNextDay: boolean; reason: string; correctionType: CorrectionType } = {
  date: '', inTime: '', outTime: '', outNextDay: false, reason: '', correctionType: 'MISSING_PUNCH',
};

const CAL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CAL_WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/** A day needing a correction: no punch pair recorded, whatever the status label says. */
function needsCorrection(d: RecordedDay): boolean {
  return d.status === 'MissingPunch' || (d.status === 'Present' && (!d.inTime || !d.outTime));
}

/** A day whose recorded time can be wrong: both punches are there. */
function hasPunchPair(d: RecordedDay): boolean {
  return !!d.inTime && !!d.outTime;
}

/**
 * Month calendar where only days with a missing punch can be picked — a native
 * date input can't grey out arbitrary days. Days are read per visible month
 * from the same attendance feed the form uses for the recorded punches.
 */
function MisPunchDayCalendar({
  value,
  onPick,
  maxBackdateDays,
  blockedDates,
  startDate,
  type,
}: {
  value: string;
  onPick: (date: string) => void;
  maxBackdateDays: number;
  blockedDates: Set<string>;
  startDate?: string;
  /** Missing punch: days with a punch missing. Wrong time: days with both punches. */
  type: CorrectionType;
}) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const seed = startDate ?? value ?? todayIso;
  const [view, setView] = useState(() => {
    const [y, m] = (seed || todayIso).split('-').map(Number);
    return { year: y, month: m - 1 };
  });
  const [daysByMonth, setDaysByMonth] = useState<Record<string, RecordedDay[]>>({});
  const [loading, setLoading] = useState(false);
  const toast = useToast();
  const monthKeyStr = `${view.year}-${String(view.month + 1).padStart(2, '0')}`;

  useEffect(() => {
    if (daysByMonth[monthKeyStr]) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    fetch(`/api/workforce/my-attendance?year=${view.year}&month=${view.month + 1}`)
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not load your attendance');
        const json: { data: RecordedDay[] } = await res.json();
        if (cancelled) return;
        setDaysByMonth((prev) => ({ ...prev, [monthKeyStr]: json.data ?? [] }));
      })
      .catch((err) => { if (!cancelled) toast.error(err instanceof Error ? err.message : 'Could not load your attendance'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [monthKeyStr, view.year, view.month, daysByMonth, toast]);

  const monthDays = daysByMonth[monthKeyStr];
  const missing = monthDays
    ? new Set(monthDays.filter(type === 'WRONG_TIME' ? hasPunchPair : needsCorrection).map((d) => d.date.slice(0, 10)))
    : undefined;
  const firstDow = new Date(Date.UTC(view.year, view.month, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(view.year, view.month + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [...Array(firstDow).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const todayUtc = Date.UTC(Number(todayIso.slice(0, 4)), Number(todayIso.slice(5, 7)) - 1, Number(todayIso.slice(8, 10)));
  const shift = (delta: number) =>
    setView((v) => {
      const m = v.month + delta;
      return { year: v.year + Math.floor(m / 12), month: ((m % 12) + 12) % 12 };
    });

  return (
    <div className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
      <div className="mb-2 flex items-center justify-between">
        <button type="button" onClick={() => shift(-1)} className="h-8 w-8 rounded-full text-sm hover:opacity-70" style={{ color: 'var(--text-primary)' }} aria-label="Previous month">‹</button>
        <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{CAL_MONTHS[view.month]} {view.year}</span>
        <button type="button" onClick={() => shift(1)} className="h-8 w-8 rounded-full text-sm hover:opacity-70" style={{ color: 'var(--text-primary)' }} aria-label="Next month">›</button>
      </div>
      <div className="grid grid-cols-7 gap-y-1 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
        {CAL_WEEKDAYS.map((w) => <div key={w}>{w}</div>)}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-y-1 text-center" style={{ opacity: loading ? 0.5 : 1 }}>
        {cells.map((day, idx) => {
          if (day === null) return <div key={`e${idx}`} />;
          const dateStr = `${monthKeyStr}-${String(day).padStart(2, '0')}`;
          const daysBack = Math.round((todayUtc - Date.UTC(view.year, view.month, day)) / 86_400_000);
          const eligible = !!missing?.has(dateStr) && daysBack >= 0 && daysBack <= maxBackdateDays && !blockedDates.has(dateStr);
          const selected = dateStr === value;
          return (
            <button
              key={dateStr}
              type="button"
              disabled={!eligible}
              onClick={() => onPick(dateStr)}
              title={blockedDates.has(dateStr) ? 'A request for this day is already pending' : eligible ? TYPE_LABEL[type] : undefined}
              className="mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs font-medium transition disabled:cursor-default disabled:opacity-30"
              style={{
                backgroundColor: selected ? 'var(--color-info)' : 'transparent',
                color: selected ? '#fff' : 'var(--text-primary)',
                boxShadow: eligible && !selected ? 'inset 0 0 0 1.5px #ec4899' : undefined,
              }}
            >
              {day}
            </button>
          );
        })}
      </div>
      {missing && missing.size === 0 && (
        <p className="mt-2 text-center text-xs" style={{ color: 'var(--text-muted)' }}>{type === 'WRONG_TIME' ? 'No days with both punches in this month.' : 'No missing punches in this month.'}</p>
      )}
    </div>
  );
}

function MisPunchModal({
  isOpen,
  onClose,
  onSubmit,
  maxBackdateDays,
  initialDate,
  initialType,
  blockedDates,
  canRequest,
  limitNote,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (form: typeof EMPTY_FORM) => Promise<void>;
  maxBackdateDays: number;
  /** YYYY-MM-DD days that already have a request awaiting a decision. */
  blockedDates: Set<string>;
  /** YYYY-MM-DD to pre-select when the form opens. */
  initialDate?: string;
  initialType?: CorrectionType;
  /** False when the monthly limit stops this type. */
  canRequest: (type: CorrectionType) => boolean;
  /** "Uses 1 of your 3 requests … 2 left after this." for the picked day. */
  limitNote: (date: string, type: CorrectionType) => string | null;
}) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [recorded, setRecorded] = useState<RecordedDay | null>(null);
  const [lookedUp, setLookedUp] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const toast = useToast();

  // Picking a date pulls that day's recorded punches and seeds the time inputs,
  // so the employee only edits the punch that is actually wrong.
  const pickDate = useCallback(async (date: string) => {
    setForm((prev) => ({ ...prev, date, inTime: '', outTime: '', outNextDay: false }));
    setRecorded(null);
    setLookedUp(false);
    if (!date) return;

    setLookingUp(true);
    try {
      const [year, month] = date.split('-');
      const res = await fetch(`/api/workforce/my-attendance?year=${Number(year)}&month=${Number(month)}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not load that day');
      const json: { data: RecordedDay[] } = await res.json();
      const day = (json.data ?? []).find((d) => d.date.slice(0, 10) === date) ?? null;
      setRecorded(day);
      setLookedUp(true);
      if (day) {
        setForm((prev) => ({
          ...prev,
          inTime: toTimeInput(day.inTime),
          outTime: toTimeInput(day.outTime),
        }));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load that day');
    } finally {
      setLookingUp(false);
    }
  }, [toast]);

  useEffect(() => {
    if (isOpen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForm({ ...EMPTY_FORM, correctionType: initialType ?? (canRequest('MISSING_PUNCH') ? 'MISSING_PUNCH' : 'WRONG_TIME') });
      setRecorded(null);
      setLookedUp(false);
      // Opened from a dashboard link for a specific day: start on that day.
      if (initialDate) void pickDate(initialDate);
    }
    // canRequest changes identity every render; the form only re-seeds on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialDate, initialType, pickDate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.date || !form.reason.trim()) {
      toast.error('Date and reason are required.');
      return;
    }
    if (!form.inTime && !form.outTime) {
      toast.error('Enter at least one of In Time or Out Time.');
      return;
    }
    // Both times are composed against the same picked date, so an out that
    // reads earlier than the in can only be a mistake here — a night shift
    // ending next morning cannot currently be expressed on this form.
    if (form.inTime && form.outTime && !form.outNextDay && form.outTime <= form.inTime) {
      toast.error('Out time is earlier than in time — tick "Out time is on the next day" if this was a night shift.');
      return;
    }
    if (form.date > new Date().toISOString().slice(0, 10)) {
      toast.error('Cannot request a correction for a future date.');
      return;
    }
    const [y, m, d] = form.date.split('-').map(Number);
    const pickedUTC = Date.UTC(y, m - 1, d);
    const todayUTC = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());
    const daysBack = Math.round((todayUTC - pickedUTC) / 86_400_000);
    if (daysBack > maxBackdateDays) {
      toast.error(`Cannot request a correction more than ${maxBackdateDays} days in the past.`);
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(form);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const labelClass = 'mb-1 block text-xs font-medium';

  return (
    <OverlayModal
      open={isOpen}
      onClose={onClose}
      title="Request Mis-Punch Correction"
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="mis-punch-request-form" variant="primary" loading={submitting}>
            Submit Request
          </Button>
        </div>
      }
    >
      <form id="mis-punch-request-form" onSubmit={handleSubmit} className="space-y-4 pb-2">
        <div>
          <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>What went wrong</label>
          <div className="grid grid-cols-2 gap-2">
            {(['MISSING_PUNCH', 'WRONG_TIME'] as CorrectionType[]).map((t) => {
              const allowed = canRequest(t);
              const on = form.correctionType === t;
              return (
                <button
                  key={t}
                  type="button"
                  disabled={!allowed}
                  onClick={() => {
                    if (t === form.correctionType) return;
                    setForm((prev) => ({ ...EMPTY_FORM, reason: prev.reason, correctionType: t }));
                    setRecorded(null);
                    setLookedUp(false);
                  }}
                  className="rounded-xl border px-3 py-2 text-left text-sm transition disabled:cursor-not-allowed disabled:opacity-40"
                  style={{ borderColor: on ? 'var(--primary)' : 'var(--border-main)', backgroundColor: on ? 'var(--bg-subtle)' : 'transparent', color: 'var(--text-primary)' }}
                >
                  <span className="block font-medium">{TYPE_LABEL[t]}</span>
                  <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>
                    {!allowed ? 'Limit reached' : t === 'MISSING_PUNCH' ? 'In or out not recorded' : 'Recorded time is wrong'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
            Date <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <MisPunchDayCalendar
            key={form.correctionType}
            value={form.date}
            onPick={pickDate}
            maxBackdateDays={maxBackdateDays}
            blockedDates={blockedDates}
            startDate={form.date || initialDate}
            type={form.correctionType}
          />
          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            {form.correctionType === 'WRONG_TIME'
              ? `Only days with both punches recorded can be picked, up to ${maxBackdateDays} days back.`
              : `Only days with a missing punch can be picked, up to ${maxBackdateDays} days back.`}
          </p>
        </div>

        {(lookingUp || lookedUp) && (
          <Alert tone="info">
            {lookingUp ? (
              'Loading recorded punches…'
            ) : recorded ? (
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span style={{ color: 'var(--text-muted)' }}>Biometric record:</span>
                <span>
                  In <strong>{formatWallClockTime(recorded.inTime)}</strong>
                </span>
                <span>
                  Out <strong>{formatWallClockTime(recorded.outTime)}</strong>
                </span>
                <span style={{ color: 'var(--text-muted)' }}>({recorded.status})</span>
              </span>
            ) : (
              'No attendance recorded for this date.'
            )}
          </Alert>
        )}

        {/* Punches are bucketed by calendar date, so a shift crossing
            midnight leaves the day unclosed and its exit punch sitting on the
            next day. The sync only auto-pairs an unambiguous night shift —
            everything else lands here, and the employee has no way to know
            which of the two cases they are in unless we say so. */}
        {lookedUp && recorded && recorded.inTime && !recorded.outTime && (
          <Alert tone="warning" className="text-xs">
            <strong>No out-punch was recorded for this day.</strong>
            <ul className="mt-1 list-disc space-y-0.5 pl-4" style={{ color: 'var(--text-muted)' }}>
              <li>Enter the time you actually left, then give a reason.</li>
              <li>If your shift ended the <strong>next morning</strong>, tick “Out time is on the next day” below.</li>
              <li>
                If you worked straight through into another shift, file this correction against the day you
                <strong> started</strong>, and raise a second one for the following day — your exit punch was
                recorded there as a fresh entry.
              </li>
            </ul>
            <div className="mt-1" style={{ color: 'var(--text-muted)' }}>
              Until this is approved the day counts as <strong>zero hours worked</strong>.
            </div>
          </Alert>
        )}

        {lookedUp && recorded && !recorded.inTime && recorded.outTime && (
          <Alert tone="warning" className="text-xs">
            <strong>No in-punch was recorded for this day.</strong>
            <div className="mt-1" style={{ color: 'var(--text-muted)' }}>
              Enter the time you actually arrived. If this time is really the exit from a night shift that started the
              previous day, file the correction against <strong>that</strong> day instead.
            </div>
          </Alert>
        )}

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Correct In Time</label>
            <input
              type="time"
              value={form.inTime}
              onChange={(e) => setForm({ ...form, inTime: e.target.value })}
              disabled={!form.date}
              className="form-control"
            />
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>Correct Out Time</label>
            <input
              type="time"
              value={form.outTime}
              onChange={(e) => setForm({ ...form, outTime: e.target.value })}
              disabled={!form.date}
              className="form-control"
            />
          </div>
        </div>
        <Checkbox
          checked={form.outNextDay}
          onChange={(c) => setForm({ ...form, outNextDay: c })}
          disabled={!form.date}
          label="Out time is on the next day (night shift)"
        />
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Prefilled from your recorded punch where available — change only the punch that is wrong.
        </p>

        <div>
          <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
            Reason <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <textarea
            value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
            required
            rows={3}
            className="form-control"
          />
        </div>
        {form.date && limitNote(form.date, form.correctionType) && (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{limitNote(form.date, form.correctionType)}</p>
        )}
      </form>
    </OverlayModal>
  );
}
