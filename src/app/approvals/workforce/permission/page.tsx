/**
 * Permission Approval — two independent queues on one page, matching the
 * two-stage workflow the API implements: "Pending My Approval (Reporting
 * Manager)" is hierarchy-gated (scope=manager — only requests where the
 * logged-in employee is the requester's own reportingManagerId), and
 * "Pending HR Approval" is RBAC-gated (workforce.permission.approve —
 * scope=hr). A 403 on either fetch hides that section rather than erroring
 * the page, so a manager-only login sees just their own queue.
 *
 * On HR approval the API flags whether this pushes the employee over their
 * monthly free-hours allowance — surfaced here as a warning, not a block.
 *
 * Approver changes (2026-11-29): each row has From / To boxes holding what the
 * employee asked; any approver may change them and ✓ approves at once with what
 * is in the boxes (the server works the hours and the allowance out again).
 * "Was 10:00 AM · changed by …" keeps the trail.
 */

'use client';

import { Suspense, useState, useEffect, useCallback, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { useStatusTabs } from '@/hooks/useStatusTabs';
import { formatMonthKey, monthKey, type FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { useApprovalFilters } from '@/components/approvals/useApprovalFilters';
import { WaitingManagerSection } from '@/components/approvals/WaitingManager';
import { empId } from '@/lib/employeeId';
import { Alert, ApprovalActions, DataTable, FormModal, PageHeader, SectionCard, StatusBadge, StatusFilterTabs, statusTone, Button, useToast, type BadgeTone, type Column, type FieldDef } from '@/components/ui';
import { approveEach, BulkApproveButton, BulkReviewDialog, UsageCell, useBulkSelection, type BulkReviewItem, type QuotaUsage } from '@/components/approvals/QuotaUsage';
import { ChangedNote, TimeBox, clock12, clockOf, hm, minutesBetween } from '@/components/approvals/EditCells';
import type { RequestEdits } from '@/lib/approvalEdits';
import { RevokeButton, useIsAdmin, HistoryScopeSwitch, type HistoryScope } from '@/components/approvals/RevokeButton';

const PERMISSION_REVOKE_EFFECT = "The hours go back to the month's free allowance and no longer excuse late-coming or early-going that day.";

interface PermissionRow {
  id: number;
  status?: string;
  date: string;
  fromTime: string;
  toTime: string;
  hours: number;
  reason: string | null;
  employee: { oldEmployeeCode: string | null; firstName: string; lastName: string };
  /** The month's free permission hours used (manager / HR queues). */
  usage?: QuotaUsage | null;
  /** Approver changes so far (src/lib/approvalRows.ts) — fields 'fromTime' / 'toTime'. */
  edits?: RequestEdits;
}

const permName = (r: PermissionRow) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}`;

interface FilteredEmployee {
  id: number;
  employeeCode: string;
  oldEmployeeCode?: string | null;
  firstName: string;
  lastName: string;
}

const rejectFields: FieldDef[] = [{ name: 'rejectionReason', label: 'Rejection Reason', type: 'textarea', required: true }];

// Department / Designation / Employee Type come from the employee directory;
// Month comes from the request itself.
const permissionOrg = (dir: EmployeeDirectory, r: PermissionRow) => r.employee.oldEmployeeCode ? dir.byCode.get(r.employee.oldEmployeeCode) : undefined;
const PERMISSION_FILTERS: FilterDef<PermissionRow>[] = [
  { key: 'month', label: 'Months', get: (r) => monthKey(r.date), format: formatMonthKey, sort: 'desc' },
];

const HIST_LABEL: Record<string, string> = {
  pending_manager: 'Pending Manager',
  pending_hr: 'Pending HR',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  revoked: 'Revoked',
};

const histTone = (status: string | null | undefined): BadgeTone =>
  status === 'pending_hr' ? 'info' : status === 'cancelled' ? 'neutral' : statusTone(status);

// Hours are stored as decimal hours (0.5 = 30 min); show them as h/min so
// "0.50" isn't misread as 50 minutes.
function formatDuration(hours: number | string): string {
  const total = Math.round(Number(hours) * 60);
  if (!Number.isFinite(total)) return '—';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const r2 = (n: number) => Math.round(n * 100) / 100;

/** A trail value "YYYY-MM-DD HH:mm" → "HH:mm". */
const trailClock = (v: string | null | undefined) => (v ? v.slice(11, 16) : '');
const shownClock = (hhmm: string) => (hhmm ? clock12(hhmm) : 'blank');

/** From / To the boxes start from: the request's values (already holding any earlier approver's change). */
const askedFrom = (r: PermissionRow) => clockOf(r.fromTime);
const askedTo = (r: PermissionRow) => clockOf(r.toTime);
/** What the employee asked, before any approver changed it. */
const origFrom = (r: PermissionRow) => (r.edits?.fromTime ? trailClock(r.edits.fromTime.original) : askedFrom(r));
const origTo = (r: PermissionRow) => (r.edits?.toTime ? trailClock(r.edits.toTime.original) : askedTo(r));
/** The employee's own hours, in minutes. */
const origMinutes = (r: PermissionRow) =>
  (r.edits?.fromTime || r.edits?.toTime ? minutesBetween(origFrom(r), origTo(r)) : null) ?? Math.round(Number(r.hours) * 60);

/** Note under a value, in the amber "changed" style. */
const WasNote = ({ children }: { children: ReactNode }) => (
  <div className="mt-0.5 text-[11px] leading-tight" style={{ color: 'var(--color-warning-text)' }}>{children}</div>
);

function usePermissionQueue(scope: 'manager' | 'hr' | HistoryScope, employeeId: number | null) {
  const [records, setRecords] = useState<PermissionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [visible, setVisible] = useState(true);
  const [filteredEmployee, setFilteredEmployee] = useState<FilteredEmployee | null>(null);
  const toast = useToast();

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const url = employeeId
        ? `/api/workforce/permission?scope=${scope}&employeeId=${employeeId}`
        : `/api/workforce/permission?scope=${scope}`;
      const res = await fetch(url);
      if (res.status === 403) {
        setVisible(false);
        return;
      }
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to fetch');
      const json: { data: PermissionRow[]; filteredEmployee?: FilteredEmployee | null } = await res.json();
      setRecords(json.data);
      setFilteredEmployee(employeeId ? (json.filteredEmployee ?? null) : null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [scope, employeeId, toast]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  return { records, loading, visible, filteredEmployee, refetch: fetchData };
}

function PermissionQueueSection({
  title, scope, description, employeeId, onResolvedEmployee, highlightKey,
}: {
  title: string;
  scope: 'manager' | 'hr';
  description: string;
  employeeId: number | null;
  onResolvedEmployee?: (e: FilteredEmployee | null) => void;
  highlightKey?: number;
}) {
  const { records, loading, visible, filteredEmployee } = usePermissionQueue(scope, employeeId);
  const toast = useToast();

  useEffect(() => {
    onResolvedEmployee?.(filteredEmployee);
    // onResolvedEmployee is a fresh closure each render — depending only on
    // the value it reports avoids re-firing this on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredEmployee]);
  const [rejectId, setRejectId] = useState<number | null>(null);
  // Rows this approver has just actioned, and the status each moved to.
  // Refetching here would drop the row out of the queue the instant it was
  // approved — the decision would vanish under the cursor with no
  // confirmation. Keep it in place showing its new status; it leaves the
  // queue on the next load, and "My Approval History" holds it after that.
  const [actioned, setActioned] = useState<Record<number, string>>({});
  const [reviewOpen, setReviewOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [times, setTimes] = useState<Record<number, { from?: string; to?: string }>>({});
  const f = useApprovalFilters(records, permissionOrg, PERMISSION_FILTERS);
  const bulk = useBulkSelection(f.filtered, (id) => !!actioned[id]);

  if (!visible) return null;

  const fromOf = (r: PermissionRow) => times[r.id]?.from ?? askedFrom(r);
  const toOf = (r: PermissionRow) => times[r.id]?.to ?? askedTo(r);
  const setTime = (id: number, side: 'from' | 'to', v: string) => setTimes((p) => ({ ...p, [id]: { ...p[id], [side]: v } }));
  const minutesOf = (r: PermissionRow) => minutesBetween(fromOf(r), toOf(r));
  /** Changed in the boxes here, not saved yet. */
  const editedHere = (r: PermissionRow) => fromOf(r) !== askedFrom(r) || toOf(r) !== askedTo(r);
  /** What is wrong with the boxes, checked only once the approver changed them. */
  const timeError = (r: PermissionRow): string | null => {
    if (!editedHere(r)) return null;
    if (!fromOf(r) || !toOf(r)) return 'Fill in both From and To.';
    const m = minutesOf(r);
    if (m == null) return 'To must be after From.';
    if (m > 12 * 60) return 'Cannot be longer than 12 hours.';
    return null;
  };
  /** The month's free hours with this request at the hours now in its boxes. */
  const usageOf = (r: PermissionRow): QuotaUsage | null => {
    const u = r.usage;
    if (!u) return null;
    const m = minutesOf(r);
    if (m == null) return u;
    const delta = m / 60 - Number(r.hours);
    if (Math.abs(delta) < 0.001) return u;
    return { ...u, pending: r2(u.pending + delta), left: u.left == null ? null : r2(u.left - delta) };
  };
  const changeText = (r: PermissionRow) => {
    const parts: string[] = [];
    if (fromOf(r) !== origFrom(r)) parts.push(`From ${shownClock(fromOf(r))} (was ${shownClock(origFrom(r))})`);
    if (toOf(r) !== origTo(r)) parts.push(`To ${shownClock(toOf(r))} (was ${shownClock(origTo(r))})`);
    return parts.join(' · ') || null;
  };

  /** Approves one request with the times in its boxes. */
  const approveOne = async (r: PermissionRow): Promise<{ error: string | null; excessHours?: number | string }> => {
    const bad = timeError(r);
    if (bad) return { error: bad };
    const body: Record<string, string> = {};
    if (fromOf(r) !== askedFrom(r)) body.fromTime = fromOf(r);
    if (toOf(r) !== askedTo(r)) body.toTime = toOf(r);
    const res = await fetch(`/api/workforce/permission/${r.id}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: data.error ?? 'Approve failed' };
    setActioned((prev) => ({ ...prev, [r.id]: data?.status ?? data?.data?.status ?? (scope === 'manager' ? 'pending_hr' : 'approved') }));
    // Only the HR stage reports the allowance overshoot; the manager stage
    // just advances the request, so there is nothing to warn about there.
    return { error: null, excessHours: data.exceedsAllowance ? data.excessHours : undefined };
  };

  const handleApprove = async (r: PermissionRow) => {
    setBusyId(r.id);
    const out = await approveOne(r);
    setBusyId(null);
    if (out.error) toast.error(out.error);
    else if (out.excessHours != null) {
      toast.warning(`${r.employee.firstName}: approved — this pushes them ${formatDuration(out.excessHours)} over their monthly free allowance. Handle the excess as an LOP adjustment.`);
    } else {
      toast.success(`${r.employee.firstName}: permission approved${changeText(r) ? ' with your times' : ''}.`);
    }
  };

  // One at a time through the same approve route as a single click.
  const handleBulkApprove = async (ids: number[]) => {
    setBulkBusy(true);
    try {
      await approveEach(
        ids,
        async (id) => {
          const r = records.find((x) => x.id === id);
          return r ? (await approveOne(r)).error : 'Not found';
        },
        (id) => { const r = records.find((x) => x.id === id); return r ? permName(r) : `#${id}`; },
        toast,
      );
    } finally {
      setBulkBusy(false);
      setReviewOpen(false);
      bulk.clear();
    }
  };

  const reviewItems: BulkReviewItem[] = bulk.selected.map((r) => {
    const m = minutesOf(r);
    return {
      id: r.id,
      employee: permName(r),
      detail: `${shortDate(r.date)} · ${shownClock(fromOf(r))} – ${shownClock(toOf(r))} · ${m == null ? '—' : hm(m)}`,
      usage: usageOf(r),
      amount: m != null ? m / 60 : Number(r.hours),
      changed: changeText(r),
    };
  });

  const timeCell = (r: PermissionRow, side: 'from' | 'to') => {
    const value = side === 'from' ? fromOf(r) : toOf(r);
    const orig = side === 'from' ? origFrom(r) : origTo(r);
    const changed = value !== orig;
    if (actioned[r.id]) return <span className="tabular-nums">{shownClock(value)}</span>;
    const typedHere = times[r.id]?.[side] !== undefined && value !== (side === 'from' ? askedFrom(r) : askedTo(r));
    const err = timeError(r);
    return (
      <div>
        <TimeBox
          value={value}
          onChange={(v) => setTime(r.id, side, v)}
          changed={changed}
          invalid={!!err}
          disabled={busyId === r.id}
          label={`${side === 'from' ? 'From' : 'To'} time for ${empId(r.employee)}`}
        />
        {changed && <ChangedNote was={shownClock(orig)} edit={side === 'from' ? r.edits?.fromTime : r.edits?.toTime} mine={typedHere} />}
        {err && side === 'to' && (
          <div className="mt-0.5 text-[11px] leading-tight" style={{ color: 'var(--color-danger-text)' }}>{err}</div>
        )}
      </div>
    );
  };

  const columns: Column<PermissionRow>[] = [
    {
      key: 'employee',
      label: 'Employee',
      render: (r) => (
        <div className="leading-tight">
          <div className="font-medium">{r.employee.firstName} {r.employee.lastName}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{empId(r.employee)}</div>
        </div>
      ),
    },
    {
      key: 'date',
      label: 'Date',
      render: (r) => (
        <div className="leading-tight">
          <div className="tabular-nums">{new Date(r.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })}</div>
          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>{new Date(r.date).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}</div>
        </div>
      ),
    },
    { key: 'from', label: 'From — change here', render: (r) => timeCell(r, 'from') },
    { key: 'to', label: 'To — change here', render: (r) => timeCell(r, 'to') },
    {
      key: 'hours',
      label: 'Hours',
      render: (r) => {
        const m = minutesOf(r);
        if (m == null) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
        const orig = origMinutes(r);
        const changed = (fromOf(r) !== origFrom(r) || toOf(r) !== origTo(r)) && m !== orig;
        return (
          <div>
            <span className="font-semibold tabular-nums">{hm(m)}</span>
            {changed && <WasNote>Was {hm(orig)}</WasNote>}
          </div>
        );
      },
    },
    { key: 'usage', label: 'Free hours this month', render: (r) => <UsageCell usage={usageOf(r)} /> },
    { key: 'reason', label: 'Reason', render: (r) => r.reason ?? '—' },
  ];

  return (
    <SectionCard
      title={title}
      description={description}
      count={loading ? undefined : records.length}
      flush
    >
      {!loading && records.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          {f.controls}
          <BulkApproveButton count={bulk.selected.length} onClick={() => setReviewOpen(true)} />
        </div>
      )}
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        highlightKey={highlightKey}
        emptyMessage={f.activeCount > 0 ? 'No requests match the filters.' : 'Nothing pending here.'}
        {...bulk.tableProps}
        renderRowActions={(row) => actioned[row.id] ? (
          <div className="flex items-center gap-2">
            <StatusBadge tone={histTone(actioned[row.id])}>{HIST_LABEL[actioned[row.id]] ?? actioned[row.id]}</StatusBadge>
            <RevokeButton
              status={actioned[row.id]}
              endpoint={`/api/workforce/permission/${row.id}/revoke`}
              what="permission"
              effect={PERMISSION_REVOKE_EFFECT}
              onDone={() => setActioned((prev) => ({ ...prev, [row.id]: 'revoked' }))}
            />
          </div>
        ) : (
          <ApprovalActions onApprove={() => handleApprove(row)} onReject={() => setRejectId(row.id)} approving={busyId === row.id} />
        )}
      />

      <BulkReviewDialog
        open={reviewOpen}
        items={reviewItems}
        busy={bulkBusy}
        onClose={() => !bulkBusy && setReviewOpen(false)}
        onConfirm={handleBulkApprove}
        title={scope === 'manager' ? 'Review before approving (goes to HR next)' : 'Review before approving'}
      />

      <FormModal
        title="Reject Permission"
        fields={rejectFields}
        initialValues={{}}
        isOpen={rejectId !== null}
        onClose={() => setRejectId(null)}
        onSubmit={async (values) => {
          const res = await fetch(`/api/workforce/permission/${rejectId}/reject`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rejectionReason: values.rejectionReason }),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error ?? 'Reject failed');
          }
          if (rejectId !== null) setActioned((prev) => ({ ...prev, [rejectId]: 'rejected' }));
        }}
        submitLabel="Reject"
      />
    </SectionCard>
  );
}

const HIST_STATUSES = ['pending_hr', 'approved', 'rejected', 'revoked'];
const HIST_TONES = { pending_hr: 'default' } as const;
const getPermissionStatus = (r: PermissionRow) => r.status;

/** A time with its trail: "10:30 AM" and "Was 10:00 AM · changed by …". */
function TimeWithTrail({ iso, edit }: { iso: string | null; edit?: RequestEdits[string] }) {
  return (
    <div>
      <span className="tabular-nums">{shownClock(clockOf(iso))}</span>
      {edit && edit.original !== edit.latest && <ChangedNote was={shownClock(trailClock(edit.original))} edit={edit} />}
    </div>
  );
}

/**
 * What this approver has already decided. A request leaves both pending
 * queues the moment it is actioned, so without this the approver has no
 * record of it — only the employee sees the outcome, on their own page.
 */
function PermissionHistorySection({ highlightKey }: { highlightKey?: number }) {
  // Admins can switch to every approved request in the company (to revoke one someone else approved).
  const [histScope, setHistScope] = useState<HistoryScope>('actioned');
  const { records, loading, visible, refetch } = usePermissionQueue(histScope, null);
  const allApproved = histScope === 'approved';
  const tabs = useStatusTabs(records, getPermissionStatus, { statuses: HIST_STATUSES, labels: HIST_LABEL, tones: HIST_TONES });
  const f = useApprovalFilters(tabs.filtered, permissionOrg, PERMISSION_FILTERS);
  // Admin Revoke on approved rows; no actions column at all for anyone else.
  const isAdmin = useIsAdmin();
  if (!visible) return null;

  const columns: Column<PermissionRow>[] = [
    { key: 'employee', label: 'Employee', render: (r) => r.employee.oldEmployeeCode ? `${r.employee.oldEmployeeCode} — ${r.employee.firstName} ${r.employee.lastName}` : `${r.employee.firstName} ${r.employee.lastName}` },
    { key: 'date', label: 'Date', render: (r) => new Date(r.date).toLocaleDateString('en-IN', { timeZone: 'UTC' }) },
    { key: 'from', label: 'From', render: (r) => <TimeWithTrail iso={r.fromTime} edit={r.edits?.fromTime} /> },
    { key: 'to', label: 'To', render: (r) => <TimeWithTrail iso={r.toTime} edit={r.edits?.toTime} /> },
    {
      key: 'hours',
      label: 'Hours',
      render: (r) => {
        const now = Math.round(Number(r.hours) * 60);
        const orig = origMinutes(r);
        return (
          <div>
            <span className="tabular-nums">{hm(now)}</span>
            {(r.edits?.fromTime || r.edits?.toTime) && orig !== now && <WasNote>Was {hm(orig)}</WasNote>}
          </div>
        );
      },
    },
    {
      key: 'status',
      label: 'Status',
      render: (r) => <StatusBadge tone={histTone(r.status)}>{HIST_LABEL[r.status ?? ''] ?? r.status}</StatusBadge>,
    },
  ];

  return (
    <SectionCard
      title={allApproved ? 'Approved Requests (company)' : 'My Approval History'}
      description={allApproved ? 'Every approved or revoked permission request in the company, newest first. Admin only.' : 'Permission requests you have already actioned. Read-only.'}
      count={loading ? undefined : records.length}
      flush
    >
      <div className="px-4 pt-3">
        <HistoryScopeSwitch value={histScope} onChange={setHistScope} />
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-3">
        <StatusFilterTabs tabs={tabs} className="" />
        {f.controls}
      </div>
      <DataTable
        variant="card"
        columns={columns}
        data={f.filtered}
        loading={loading}
        highlightKey={highlightKey}
        emptyMessage={f.activeCount > 0 ? 'No requests match the filters.' : tabs.value ? `No ${(HIST_LABEL[tabs.value] ?? tabs.value).toLowerCase()} permission requests.` : allApproved ? 'No approved permission requests in the company.' : 'You have not actioned any permission requests yet.'}
        renderRowActions={
          isAdmin
            ? (row) => (
                <RevokeButton
                  status={row.status ?? ''}
                  endpoint={`/api/workforce/permission/${row.id}/revoke`}
                  what="permission"
                  effect={PERMISSION_REVOKE_EFFECT}
                  onDone={refetch}
                />
              )
            : undefined
        }
      />
    </SectionCard>
  );
}

function PermissionApprovalInner() {
  const searchParams = useSearchParams();
  const employeeIdParam = Number(searchParams.get('employeeId')) || null;
  const openId = Number(searchParams.get('open')) || undefined;
  const [viewingEmployeeId, setViewingEmployeeId] = useState<number | null>(employeeIdParam);
  // Whichever queue actually has (or would have) this employee's row reports
  // its name up — the two queues are independent scopes, so only one is
  // expected to resolve a given request at a time.
  const [managerResolved, setManagerResolved] = useState<FilteredEmployee | null>(null);
  const [hrResolved, setHrResolved] = useState<FilteredEmployee | null>(null);
  const resolvedEmployee = managerResolved ?? hrResolved;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Approvals"
        title="Permission Approval"
        description="Permission requests move from Reporting Manager review to final HR sign-off. Change From / To in the row if needed, then ✓."
      />

      {viewingEmployeeId && (
        <Alert tone="info">
          <div className="flex flex-wrap items-center gap-2">
            {resolvedEmployee ? (
              <span style={{ color: 'var(--text-primary)' }}>
                Viewing: <strong>{empId(resolvedEmployee)} — {resolvedEmployee.firstName} {resolvedEmployee.lastName}</strong>
              </span>
            ) : (
              <span style={{ color: 'var(--text-muted)' }}>
                Not authorized to filter to that employee, or nothing of theirs is pending — showing the normal queues below.
              </span>
            )}
            <Button variant="ghost" size="xs" onClick={() => setViewingEmployeeId(null)}>Clear filter</Button>
          </div>
        </Alert>
      )}

      <PermissionQueueSection
        title="Pending My Approval (Reporting Manager)"
        scope="manager"
        description="Requests from your direct reports awaiting your review."
        employeeId={viewingEmployeeId}
        onResolvedEmployee={setManagerResolved}
        highlightKey={openId}
      />

      <WaitingManagerSection flow="PERMISSION" detailLabel="Time" employeeId={viewingEmployeeId} highlightKey={openId} />

      <PermissionQueueSection
        title="Pending HR Approval"
        scope="hr"
        description="Manager-approved requests awaiting final HR sign-off."
        employeeId={viewingEmployeeId}
        onResolvedEmployee={setHrResolved}
        highlightKey={openId}
      />

      <PermissionHistorySection highlightKey={openId} />
    </div>
  );
}

export default function PermissionApprovalPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return (
    <Suspense fallback={null}>
      <PermissionApprovalInner />
    </Suspense>
  );
}
