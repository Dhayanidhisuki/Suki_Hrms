/**
 * Employee Self Service — Permission Requests (short leave, in hours).
 * Self-service like Mis-Punch Requests: always the logged-in user's own
 * employee record, resolved server-side. Two-stage approval (Reporting
 * Manager → HR), same engine as Mis-Punch/On-Duty/WFH.
 */

'use client';

import { Suspense, useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { useTableFilters, monthKey, formatMonthKey, type FilterDef } from '@/hooks/useTableFilters';
import { Alert, Button, CardSkeleton, DataTable, KPICard, KPIGrid, OverlayModal, PageHeader, StatusBadge, StatusFilterTabs, statusTone, useToast, type Column } from '@/components/ui';
import DateInput from '@/components/ui/DateInput';
import RequestDetailDrawer, { type RequestDetail } from '@/components/ess/RequestDetailDrawer';

interface PermissionRow {
  id: number;
  date: string;
  fromTime: string;
  toTime: string;
  hours: number;
  /** Minutes actually used once the day's punches settled it, in hours (null = not settled yet). Decimal arrives as a string. */
  usedHours?: number | string | null;
  reason: string | null;
  status: string;
  exceedsAllowance: boolean;
  excessHours: number;
  rejectionReason: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved',
  rejected: 'Rejected',
};
const PERMISSION_STATUSES = ['pending_manager', 'pending_hr', 'approved', 'rejected'];
const PERMISSION_FILTER_DEFS: FilterDef<PermissionRow>[] = [
  { key: 'month', label: 'Months', get: (r) => monthKey(r.date), format: formatMonthKey, sort: 'desc' },
];
const getPermissionStatus = (r: { status: string }) => r.status;

function formatWallClockTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const period = hour >= 12 ? 'PM' : 'AM';
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${period}`;
}

interface Allowance {
  freeHoursPerMonth: number;
  approvedHours: number;
  pendingHours: number;
  usedHours: number;
  remainingHours: number;
  month: string;
}

// Hours are stored as decimal hours (0.5 = 30 min); show them as h/min so
// "0.50" isn't misread as 50 minutes.
function hrs(hours: number | string): string {
  const total = Math.round(Number(hours) * 60);
  if (!Number.isFinite(total)) return '—';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * fromTime/toTime as HH:mm → decimal hours, rounded the same way the API
 * rounds it server-side (`/api/workforce/permission` POST) so what the
 * employee sees before submitting is exactly what gets saved, not an
 * approximation that could disagree with the real figure.
 */
/** Hours of an approved request handed back to the allowance because less was used (0 if none). */
function givenBack(r: PermissionRow): number {
  if (r.status !== 'approved' || r.usedHours == null) return 0;
  return Math.max(0, Math.round((Number(r.hours) - Number(r.usedHours)) * 100) / 100);
}

function computeHours(fromTime: string, toTime: string): number | null {
  if (!fromTime || !toTime) return null;
  const [fh, fm] = fromTime.split(':').map(Number);
  const [th, tm] = toTime.split(':').map(Number);
  const minutes = th * 60 + tm - (fh * 60 + fm);
  if (minutes <= 0) return null;
  return Math.round((minutes / 60) * 100) / 100;
}

function PermissionRequestsInner() {
  const searchParams = useSearchParams();
  const highlightKey = Number(searchParams.get('open')) || undefined;
  const [records, setRecords] = useState<PermissionRow[]>([]);
  const [allowance, setAllowance] = useState<Allowance | null>(null);
  // Employee Master > Job Profile > "Permission Request Allowed"; null until loaded.
  const [eligible, setEligible] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  // The request whose details + approval progress panel is open.
  const [detail, setDetail] = useState<RequestDetail | null>(null);
  const toast = useToast();
  const tabs = useStatusTabs(records, getPermissionStatus, { statuses: PERMISSION_STATUSES, labels: STATUS_LABEL });
  const f = useTableFilters(tabs.filtered, PERMISSION_FILTER_DEFS);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/workforce/permission?scope=mine');
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: PermissionRow[]; allowance?: Allowance; eligible?: boolean } = await res.json();
      setRecords(json.data);
      setAllowance(json.allowance ?? null);
      setEligible(json.eligible ?? true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchData();
  }, [fetchData]);

  const handleSubmit = async (form: { date: string; fromTime: string; toTime: string; reason: string }) => {
    const res = await fetch('/api/workforce/permission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: form.date,
        // API wants full wall-clock YYYY-MM-DDTHH:mm, composed from the picked date.
        fromTime: `${form.date}T${form.fromTime}`,
        toTime: `${form.date}T${form.toTime}`,
        reason: form.reason || null,
      }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Save failed');
    }
    fetchData();
    toast.success('Permission requested successfully.');
  };

  const columns: Column<PermissionRow>[] = [
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString() },
    { key: 'from', label: 'From', render: (r) => formatWallClockTime(r.fromTime) },
    { key: 'to', label: 'To', render: (r) => formatWallClockTime(r.toTime) },
    { key: 'hours', label: 'Hours', render: (r) => hrs(r.hours) },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={statusTone(r.status)}>{STATUS_LABEL[r.status] ?? r.status}</StatusBadge>,
    },
    {
      key: 'allowance',
      label: 'Allowance',
      render: (r) => {
        if (r.status === 'approved' && r.exceedsAllowance) return `Exceeds by ${hrs(r.excessHours)}`;
        // Came back early: only the used part is taken from the allowance.
        const returned = givenBack(r);
        if (returned > 0) return `Used ${hrs(Number(r.usedHours))} · ${hrs(returned)} given back`;
        return r.rejectionReason ?? '—';
      },
    },
  ];

  // This month's approved requests as asked for, so the Used card can say how
  // much of it was handed back to the allowance (same month as the API's figures).
  const approvedThisMonth = allowance
    ? records.filter((r) => r.status === 'approved' && r.date.slice(0, 7) === allowance.month)
    : [];
  const approvedAsked = approvedThisMonth.reduce((s, r) => s + Number(r.hours), 0);
  const givenBackThisMonth = approvedThisMonth.reduce((s, r) => s + givenBack(r), 0);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Self Service"
        title="Permission Requests"
        description="Short leave during the day, in hours. Use your monthly allowance in any split you like — 30 minutes one day, an hour another. Hours beyond it are flagged for HR, not deducted automatically."
        actions={
          eligible !== false && (
            <Button variant="primary" onClick={() => setModalOpen(true)} disabled={eligible === null}>
              + Request Permission
            </Button>
          )
        }
      />

      {eligible === false && (
        <Alert tone="info">
          Permission requests are not enabled for you. HR switches this on per employee under Employee Master › Job Profile › “Permission Request Allowed”.
        </Alert>
      )}

      {/* Hold the cards' space while loading so the table does not jump down. */}
      {loading && !allowance && (
        <KPIGrid columns={4}>
          {[0, 1, 2, 3].map((i) => <CardSkeleton key={i} />)}
        </KPIGrid>
      )}

      {allowance && (
        <KPIGrid columns={4}>
          <KPICard
            label="Monthly Allowance"
            value={hrs(allowance.freeHoursPerMonth)}
            tone="info"
            subtitle={new Date(`${allowance.month}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
          />
          <KPICard
            label="Used (approved)"
            value={hrs(allowance.approvedHours)}
            tone="success"
            subtitle={
              givenBackThisMonth > 0
                ? `${hrs(approvedAsked)} approved · ${hrs(givenBackThisMonth)} given back`
                : approvedThisMonth.length > 0
                  ? `${approvedThisMonth.length} request${approvedThisMonth.length === 1 ? '' : 's'}`
                  : undefined
            }
          />
          <KPICard label="Awaiting Approval" value={hrs(allowance.pendingHours)} tone="warning" />
          <KPICard
            label="Remaining"
            value={hrs(allowance.remainingHours)}
            tone={allowance.remainingHours > 0 ? 'accent' : 'warning'}
            subtitle={allowance.remainingHours <= 0 ? 'Further requests will be flagged as excess.' : undefined}
          />
        </KPIGrid>
      )}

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
          highlightKey={highlightKey}
          onRowClick={(r) =>
            setDetail({
              module: 'permission',
              id: r.id,
              title: `${new Date(r.date).toLocaleDateString()} · ${hrs(r.hours)}`,
              status: r.status,
              statusLabel: STATUS_LABEL[r.status],
              fields: [
                { label: 'Date', value: new Date(r.date).toLocaleDateString() },
                { label: 'Duration', value: hrs(r.hours) },
                { label: 'From', value: formatWallClockTime(r.fromTime) },
                { label: 'To', value: formatWallClockTime(r.toTime) },
                ...(r.status === 'approved' && r.exceedsAllowance
                  ? [{ label: 'Allowance', value: `Exceeds by ${hrs(r.excessHours)}` }]
                  : []),
              ],
              reason: r.reason,
              rejectionReason: r.rejectionReason,
            })
          }
          emptyMessage={tabs.value ? `No ${(STATUS_LABEL[tabs.value] ?? tabs.value).toLowerCase()} permission requests.` : 'No permission requests yet.'}
        />
      </div>

      <PermissionModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleSubmit}
        remainingHours={allowance?.remainingHours ?? null}
      />

      <RequestDetailDrawer detail={detail} eyebrow="Permission request" onClose={() => setDetail(null)} />
    </div>
  );
}

export default function PermissionRequestsPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={null}>
      <PermissionRequestsInner />
    </Suspense>
  );
}

const EMPTY_FORM = { date: '', fromTime: '', toTime: '', reason: '' };

function PermissionModal({
  isOpen,
  onClose,
  onSubmit,
  remainingHours,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (form: typeof EMPTY_FORM) => Promise<void>;
  /** The month's remaining allowance, so an over-budget pick can be flagged before submit. */
  remainingHours: number | null;
}) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const toast = useToast();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (isOpen) setForm(EMPTY_FORM);
  }, [isOpen]);

  const computedHours = computeHours(form.fromTime, form.toTime);
  const exceedsAllowance = computedHours !== null && remainingHours !== null && computedHours > remainingHours;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.date || !form.fromTime || !form.toTime || !form.reason.trim()) {
      toast.error('Date, from time, to time, and reason are required.');
      return;
    }
    if (computedHours === null) {
      toast.error('To time must be after from time.');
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
      title="Request Permission"
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="permission-request-form" variant="primary" loading={submitting}>
            Submit Request
          </Button>
        </div>
      }
    >
      <form id="permission-request-form" onSubmit={handleSubmit} className="space-y-4 pb-2">
        <div>
          <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
            Date <span style={{ color: 'var(--color-danger)' }}>*</span>
          </label>
          <DateInput
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
            max={new Date().toISOString().slice(0, 10)}
            required
            className="form-control"
          />
        </div>

        {/* Grace already excuses the first few minutes after shift start, and
            the whole requested span counts against the monthly allowance — so
            a late-arrival request only needs to cover the time beyond grace. */}
        <Alert tone="info">
          Coming in late? Your shift&apos;s grace minutes already cover the start of the shift, so apply only for the
          time after grace. For example, with a 9:30 shift and 20 min grace, arriving at 10:00 needs permission from
          9:50 to 10:00 (10 min), not 9:30 to 10:00. The full time you request is taken from your monthly allowance.
        </Alert>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
              From Time <span style={{ color: 'var(--color-danger)' }}>*</span>
            </label>
            <input
              type="time"
              value={form.fromTime}
              onChange={(e) => setForm({ ...form, fromTime: e.target.value })}
              required
              className="form-control"
            />
          </div>
          <div>
            <label className={labelClass} style={{ color: 'var(--text-secondary)' }}>
              To Time <span style={{ color: 'var(--color-danger)' }}>*</span>
            </label>
            <input
              type="time"
              value={form.toTime}
              onChange={(e) => setForm({ ...form, toTime: e.target.value })}
              required
              className="form-control"
            />
          </div>
        </div>

        {/* Duration is derived, never typed — it updates the instant either
            time is picked, using the exact same rounding the API applies,
            so this can never disagree with what actually gets saved. */}
        {form.fromTime && form.toTime && (
          <Alert tone={computedHours === null ? 'danger' : exceedsAllowance ? 'warning' : 'info'}>
            {computedHours === null ? (
              'To time must be after from time.'
            ) : (
              <>
                <span style={{ color: 'var(--text-muted)' }}>Duration: </span>
                <strong>{hrs(computedHours)}</strong>
                {exceedsAllowance && (
                  <span>
                    {' '}
                    — exceeds your remaining allowance of {hrs(remainingHours!)}; it will be refused at submission.
                  </span>
                )}
              </>
            )}
          </Alert>
        )}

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
      </form>
    </OverlayModal>
  );
}
